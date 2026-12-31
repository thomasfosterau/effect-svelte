/**
 * Vite plugin that lets you write SvelteKit route exports as Effects (or
 * functions returning Effects) without manually wrapping them.
 *
 * ```ts
 * // vite.config.ts
 * import { sveltekit } from "@sveltejs/kit/vite";
 * import { effectKit } from "@thomasfosterau/effect-sveltekit/Vite";
 *
 * export default {
 *   plugins: [effectKit(), sveltekit()],
 * };
 * ```
 *
 * ```ts
 * // +page.server.ts
 * import { Effect } from "effect";
 * import * as HttpClient from "effect/http/HttpClient";
 *
 * export const load = (event) =>
 *   Effect.gen(function* () {
 *     const client = yield* HttpClient.HttpClient;
 *     return { hello: "world" };
 *   });
 * ```
 *
 * Under the hood the plugin rewrites the export to call the same wrappers
 * that the explicit API (`serverLoad`, `actions`, `handle`, `endpoint`, ...)
 * uses. Plain functions that return promises or values pass through
 * unchanged, so the plugin is safe to enable on existing projects.
 */

import * as Array from "effect/Array";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { MagicString } from "magic-string";
import type { Plugin } from "vite";

const INTERNAL_IMPORT = "@thomasfosterau/effect-sveltekit/internal/auto";
const ORIG_PREFIX = "__effect_kit_orig_";
const RUNTIME_IDENT = "__effect_kit_runtime";

/** The SvelteKit route and hook file kinds `effectKit()` can rewrite. */
export type EffectKitFileKind =
  | "pageServer"
  | "page"
  | "layoutServer"
  | "layout"
  | "server"
  | "hooks"
  | "hooksServer"
  | "hooksClient";

/** File kinds whose exports only ever run on the server. */
const serverKinds: ReadonlyArray<EffectKitFileKind> = [
  "pageServer",
  "layoutServer",
  "server",
  "hooksServer",
];

const wrapperByKind: Record<EffectKitFileKind, Record<string, string>> = {
  pageServer: { load: "wrapServerLoad", actions: "wrapActions" },
  page: { load: "wrapLoad" },
  layoutServer: { load: "wrapServerLoad" },
  layout: { load: "wrapLoad" },
  server: {
    GET: "wrapEndpoint",
    POST: "wrapEndpoint",
    PUT: "wrapEndpoint",
    PATCH: "wrapEndpoint",
    DELETE: "wrapEndpoint",
    OPTIONS: "wrapEndpoint",
    HEAD: "wrapEndpoint",
    fallback: "wrapEndpoint",
  },
  hooksServer: {
    handle: "wrapHandle",
    handleFetch: "wrapHandleFetch",
    handleError: "wrapHandleError",
    init: "wrapInit",
  },
  hooksClient: {
    handleError: "wrapHandleError",
    init: "wrapInit",
  },
  // Universal `src/hooks.ts`: only `reroute` is function-shaped (the `transport`
  // export is plain data and is intentionally left untouched).
  hooks: {
    reroute: "wrapReroute",
  },
};

/** A string as a double-quoted JavaScript string literal, for generated source. */
const jsLiteral = Schema.encodeSync(Schema.fromJsonString(Schema.String));

/** The file-name pattern of each kind, most specific first. */
const kindPatterns: ReadonlyArray<readonly [RegExp, EffectKitFileKind]> = [
  [/\/\+page\.server\.(?:ts|js|mts|mjs)$/, "pageServer"],
  [/\/\+page\.(?:ts|js|mts|mjs)$/, "page"],
  [/\/\+layout\.server\.(?:ts|js|mts|mjs)$/, "layoutServer"],
  [/\/\+layout\.(?:ts|js|mts|mjs)$/, "layout"],
  [/\/\+server\.(?:ts|js|mts|mjs)$/, "server"],
  [/\/hooks\.server\.(?:ts|js|mts|mjs)$/, "hooksServer"],
  [/\/hooks\.client\.(?:ts|js|mts|mjs)$/, "hooksClient"],
  // Plain `hooks.ts` is the universal hooks file; listed last so the
  // `.server.` / `.client.` variants above take precedence.
  [/\/hooks\.(?:ts|js|mts|mjs)$/, "hooks"],
];

/** The kind of route or hook file the module `id` names; `None` for any other file. */
const getFileKind = (id: string): Option.Option<EffectKitFileKind> => {
  // Drop the query (everything from the first `?`), then normalise separators.
  const path = id.replace(/\?[\s\S]*$/, "").replace(/\\/g, "/");
  return Option.map(
    Array.findFirst(kindPatterns, ([pattern]) => pattern.test(path)),
    ([, kind]) => kind,
  );
};

/** `text` with every character but a newline replaced by a space. */
const blank = (text: string): string => text.replace(/[^\n]/g, " ");

/**
 * A string or template literal's text, blanked: an escape (a backslash and the
 * character after it, even a newline) becomes two spaces, and every other
 * character but a newline one space.
 */
const blankLiteral = (text: string): string =>
  text.replace(/\\[\s\S]|[^\n]/g, (match) => " ".repeat(match.length));

/** A line comment, or a block comment (unterminated: to the end of the source). */
const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y;
/** A single- or double-quoted string (unterminated: to the end of the source). */
const QUOTED = /(["'])((?:\\[\s\S]?|(?!\1)[^\\])*)(\1?)/y;
/** A run of characters that start no comment or literal, or a lone `/`. */
const PLAIN = /[^/"'`]+|\//y;
/** Template literal text up to its closing backtick, a `${`, or the end of the source. */
const TEMPLATE_TEXT = /(?:\\[\s\S]?|\$(?!\{)|[^`\\$])*/y;

/** What the sticky `pattern` matches at `index`; `None` when it does not match there. */
const matchAt = (
  pattern: RegExp,
  source: string,
  index: number,
): Option.Option<RegExpExecArray> => {
  pattern.lastIndex = index;
  return Option.fromNullishOr(pattern.exec(source));
};

/** The text the sticky `pattern` matches at `index`; `None` when it does not match there. */
const textAt = (pattern: RegExp, source: string, index: number): Option.Option<string> =>
  Option.map(matchAt(pattern, source, index), (match) => match[0]);

/**
 * The index just past the `}` closing a template expression whose body starts
 * at `from` (braces counted naively, as raw text), or the end of the source.
 */
const expressionEnd = (source: string, from: number): number => {
  let depth = 1;
  const closing = Array.findFirst(source.slice(from).matchAll(/[{}]/g), (brace) => {
    depth += brace[0] === "{" ? 1 : -1;
    return depth === 0;
  });
  return Option.match(closing, {
    onNone: () => source.length,
    onSome: (brace) => from + brace.index + 1,
  });
};

/** Where {@link maskCommentsAndStrings} is: an offset, inside a template literal or not. */
interface MaskPosition {
  readonly index: number;
  readonly inTemplate: boolean;
}

/** The masked chunk at a position inside a template literal, and the position after it. */
const maskTemplateChunk = (source: string, index: number): readonly [string, MaskPosition] => {
  const text = Option.getOrElse(textAt(TEMPLATE_TEXT, source, index), () => "");
  const end = index + text.length;
  if (source.startsWith("${", end)) {
    // Keep a template expression verbatim, up to its closing brace.
    const close = expressionEnd(source, end + 2);
    return [blankLiteral(text) + source.slice(end, close), { index: close, inTemplate: true }];
  }
  // The closing backtick, or nothing at the end of the source.
  return [blankLiteral(text) + source.slice(end, end + 1), { index: end + 1, inTemplate: false }];
};

/** A masked chunk and the position after it, outside any template literal. */
const maskedChunk = (text: string, index: number): readonly [string, MaskPosition] => [
  text,
  { index, inTemplate: false },
];

/** The masked chunk at a position outside any template literal, and the position after it. */
const maskChunk = (source: string, index: number): readonly [string, MaskPosition] =>
  textAt(COMMENT, source, index).pipe(
    Option.map((comment) => maskedChunk(blank(comment), index + comment.length)),
    Option.orElse(() =>
      Option.map(matchAt(QUOTED, source, index), (quoted) => {
        const [whole, quote = "", body = "", closing = ""] = quoted;
        return maskedChunk(quote + blankLiteral(body) + closing, index + whole.length);
      }),
    ),
    Option.getOrElse((): readonly [string, MaskPosition] => {
      if (source.startsWith("`", index)) return ["`", { index: index + 1, inTemplate: true }];
      const plain = Option.getOrElse(textAt(PLAIN, source, index), () => source.charAt(index));
      return maskedChunk(plain, index + plain.length);
    }),
  );

/**
 * Returns a copy of `source` with line/block comments and string/template
 * contents replaced by spaces (newlines preserved). Byte offsets in the
 * returned string line up with the original, so regex scans don't trip on
 * tokens inside comments or strings.
 */
const maskCommentsAndStrings = (source: string): string =>
  Array.unfold<MaskPosition, string>({ index: 0, inTemplate: false }, (position) =>
    position.index >= source.length
      ? Option.none()
      : Option.some(
          position.inTemplate
            ? maskTemplateChunk(source, position.index)
            : maskChunk(source, position.index),
        ),
  ).join("");

interface ExportMatch {
  name: string;
  start: number;
  end: number;
  replacement: string;
}

/**
 * Find top-level `export const|let|var|function NAME` declarations whose
 * NAME is in `targetNames`. Returns the slice of the original source to
 * replace, along with a renamed declaration to put in its place.
 *
 * `export { NAME }`, `export default`, and destructuring forms are not
 * supported — users who need them should use the explicit wrappers.
 */
function findExports(masked: string, isTarget: (name: string) => boolean): Array<ExportMatch> {
  const pattern =
    /^[ \t]*(export)[ \t]+(?:async[ \t]+)?(?:const|let|var|function)[ \t]+([A-Za-z_$][\w$]*)/gm;

  return Array.filterMap(masked.matchAll(pattern), (match) => {
    const [full, , name] = match;
    if (name === undefined || !isTarget(name)) return Result.failVoid;

    const exportStart = match.index + full.indexOf("export");
    const nameEnd = match.index + full.length;
    const renamed = `${ORIG_PREFIX}${name}`;

    const slice = masked.slice(exportStart, nameEnd);
    const replacement = slice
      .replace(/^export[ \t]+/, "")
      .replace(new RegExp(`\\b${name}$`), renamed);

    return Result.succeed({ name, start: exportStart, end: nameEnd, replacement });
  });
}

/** Options for {@link effectKit}. */
export interface EffectKitPluginOptions {
  /**
   * Restrict transformation to a subset of SvelteKit file kinds.
   * Defaults to all standard route files.
   */
  include?: ReadonlyArray<EffectKitFileKind>;

  /**
   * Import specifier of a server-only module whose `runtime` (or default)
   * export is an app-wide runtime created with `makeServerRuntime`.
   *
   * When set, Effects returned from server route files (`+page.server.ts`,
   * `+layout.server.ts`, `+server.ts`, `hooks.server.ts`) have access to the
   * services of that runtime's layer.
   *
   * @example "#lib/server/runtime.ts"
   */
  serverRuntime?: string;

  /**
   * Import specifier of a universal module whose `runtime` (or default)
   * export is an app-wide runtime created with `makeUniversalRuntime`.
   *
   * When set, Effects returned from universal route files (`+page.ts`,
   * `+layout.ts`, `hooks.client.ts`) have access to the services of that
   * runtime's layer. The module must be safe to import in the browser.
   *
   * @example "#lib/runtime.ts"
   */
  clientRuntime?: string;
}

/**
 * The plugin's `transform` hook: the rewritten module `code` (with its source
 * map) for the SvelteKit file `id`, or `null` to leave the module alone.
 */
const transformModule = (options: EffectKitPluginOptions, code: string, id: string) => {
  const { include } = options;
  const fileKind = getFileKind(id);
  if (Option.isNone(fileKind)) return null;
  const kind = fileKind.value;
  if (include && !Array.contains(include, kind)) return null;

  const wrappers = wrapperByKind[kind];

  const masked = maskCommentsAndStrings(code);
  const found = findExports(masked, (name) => Record.has(wrappers, name));
  if (Array.isReadonlyArrayEmpty(found)) return null;

  const magicString = new MagicString(code);

  Array.forEach(found, (match) => {
    magicString.overwrite(match.start, match.end, match.replacement);
  });

  const wrapperImports = Array.dedupe(
    Array.filterMap(found, (exportMatch) =>
      Result.fromOption(Record.get(wrappers, exportMatch.name), () => exportMatch.name),
    ),
  );

  // Server-only files get the server runtime module; universal/client
  // files get the client runtime module (it must be browser-safe).
  const runtimeSpecifier = Array.contains(serverKinds, kind)
    ? options.serverRuntime
    : options.clientRuntime;

  const imports =
    `\nimport { ${wrapperImports.join(", ")} } from ${jsLiteral(INTERNAL_IMPORT)};\n` +
    (runtimeSpecifier ? `import * as ${RUNTIME_IDENT} from ${jsLiteral(runtimeSpecifier)};\n` : "");
  const runtimeArg = runtimeSpecifier ? `, ${RUNTIME_IDENT}` : "";
  const exports = found
    .map(
      (exportMatch) =>
        `export const ${exportMatch.name} = ${wrappers[exportMatch.name]}(${ORIG_PREFIX}${exportMatch.name}${runtimeArg});`,
    )
    .join("\n");

  magicString.append(`\n${imports}${exports}\n`);

  return {
    code: magicString.toString(),
    map: magicString.generateMap({ hires: "boundary", source: id }),
  };
};

/**
 * The plugin {@link effectKit} returns: a Vite `Plugin` whose `transform` hook
 * is a plain function of the module's code and id. It reads no plugin context
 * (`this`), so it can be called on its own.
 */
export interface EffectKitPlugin extends Plugin {
  /**
   * The rewritten module (`code` and its source `map`) for a SvelteKit file
   * with wrappable exports, or `null` to leave the module alone.
   */
  readonly transform: (code: string, id: string) => ReturnType<typeof transformModule>;
}

/**
 * Vite plugin that rewrites SvelteKit route exports so that Effects, or
 * functions returning Effects, are accepted wherever SvelteKit expects a
 * function-shaped export.
 */
export function effectKit(options: EffectKitPluginOptions = {}): EffectKitPlugin {
  return {
    name: "effect-kit",
    enforce: "pre",
    transform: (code, id) => transformModule(options, code, id),
  };
}

export default effectKit;
