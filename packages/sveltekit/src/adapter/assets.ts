/**
 * Pluggable asset serving for the Effect SvelteKit adapter.
 *
 * The SSR core ({@link makeHandler}) is platform-neutral: it falls through to an
 * injected {@link AssetSource} for static client assets and prerendered pages,
 * rather than reading the file system directly. This lets the same SvelteKit
 * `HttpApp` run on a Node server (assets from disk) or on Cloudflare Workers
 * (assets from the `env.ASSETS` binding, or any custom source — R2, KV, a CDN
 * passthrough).
 *
 * Ship several sources as equals and let the adapter (or the caller) pick:
 *
 * - {@link fileSystem} — serve `client/` + `prerendered/` from disk (Node
 *   default). Requires `FileSystem` / `Path` / `HttpPlatform`.
 * - {@link cloudflareAssets} — serve from a Workers static-assets binding
 *   (`env.ASSETS`). Requires nothing.
 */

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

/**
 * A source of static assets. `serveAsset` returns the response for an asset
 * request, or `Option.none()` when the request is not an asset (so the SSR core
 * continues to server-side rendering). `R` is the set of services the source
 * needs (e.g. `FileSystem | Path | HttpPlatform` for {@link fileSystem}, or
 * `never` for {@link cloudflareAssets}).
 */
export interface AssetSource<R = never> {
  readonly serveAsset: (
    request: Request,
    pathname: string,
  ) => Effect.Effect<Option.Option<HttpServerResponse.HttpServerResponse>, never, R>;
}

/** The services a file-system {@link AssetSource} requires. */
export type FileSystemAssetServices = FileSystem.FileSystem | Path.Path | HttpPlatform.HttpPlatform;

const IMMUTABLE_HEADERS = { "cache-control": "public, max-age=31536000, immutable" };

/** Weak ETag comparison (RFC 9110 §13.1.2): `W/` prefixes are ignored. */
const weakEtag = (etag: string): string => (etag.startsWith("W/") ? etag.slice(2) : etag);

/** Whether an `If-None-Match` header value matches `etag` (weakly). */
const etagMatches = (ifNoneMatch: string, etag: string): boolean =>
  ifNoneMatch.split(",").some((candidate) => {
    const c = candidate.trim();
    return c === "*" || weakEtag(c) === weakEtag(etag);
  });

/**
 * Parses an `Accept-Encoding` header into the set of accepted tokens (`q=0`
 * excluded; `*` included as `"*"`). An absent header accepts nothing.
 */
const parseAcceptEncoding = (header: Option.Option<string>): HashSet.HashSet<string> =>
  Option.match(header, {
    onNone: () => HashSet.empty<string>(),
    onSome: (value) =>
      Arr.reduce(value.split(","), HashSet.empty<string>(), (accepted, part) => {
        const [token, ...params] = part.split(";");
        const name = (token ?? "").trim().toLowerCase();
        if (name === "") return accepted;
        const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
        if (q !== undefined && Number(q.slice(2)) === 0) return accepted;
        return HashSet.add(accepted, name);
      }),
  });

/**
 * Serve static client assets and prerendered pages from a build directory on
 * disk (the Node default). `dir` contains `client/` and `prerendered/`.
 */
export const fileSystem = (config: {
  /** Absolute path of the build output directory (contains `client/`, `prerendered/`). */
  readonly dir: string;
  /** The configured `manifest.appPath` — its `immutable/` subtree gets immutable caching. */
  readonly appPath: string;
  /**
   * The configured `paths.base` (`""`, or e.g. `"/app"`): client assets are
   * written to `client${base}` and served under it, so the immutable prefix
   * includes it. Defaults to `""`.
   */
  readonly base?: string;
  /**
   * The prerendered paths exported by the build output (the build's
   * `prerendered` `Set`, or any iterable of paths).
   */
  readonly prerendered: Iterable<string>;
  /**
   * The client files the build wrote, as URL paths (the build's
   * `manifest.js` `clientFiles` set). When given, a pathname not in the set
   * is not an asset and never touches the disk; when omitted, the disk is
   * stat'ed as before (hand-written `makeHandler` callers).
   */
  readonly files?: Iterable<string>;
}): AssetSource<FileSystemAssetServices> => {
  const prerendered = HashSet.fromIterable(config.prerendered);
  const files = config.files === undefined ? undefined : HashSet.fromIterable(config.files);
  return {
    serveAsset: (request, pathname) =>
      Effect.gen(function* () {
        // Only GET/HEAD reach static assets.
        if (request.method !== "GET" && request.method !== "HEAD") return Option.none();

        const path = yield* Path.Path;
        const fs = yield* FileSystem.FileSystem;

        const clientDir = path.join(config.dir, "client");
        const prerenderedDir = path.join(config.dir, "prerendered");
        const base = config.base ?? "";
        const immutablePrefix = `${base}/${config.appPath}/immutable/`;

        /**
         * Serve a file from `root` if `pathname` resolves to an existing file
         * inside it (rejecting path traversal). `Option.none()` otherwise.
         *
         * When the build precompressed the file (`builder.compress` writes
         * `.br` / `.gz` siblings) and the request accepts that encoding,
         * the sibling is served with its `Content-Encoding` and
         * `Vary: Accept-Encoding`; brotli wins over gzip.
         */
        const serveFile = (
          root: string,
          candidate: string,
          baseHeaders?: Record<string, string>,
        ): Effect.Effect<
          Option.Option<HttpServerResponse.HttpServerResponse>,
          never,
          FileSystemAssetServices
        > =>
          Effect.gen(function* () {
            const filePath = path.join(root, candidate);
            const relative = path.relative(root, filePath);
            if (relative.startsWith("..") || path.isAbsolute(relative)) return Option.none();

            const stat = yield* fs.stat(filePath).pipe(Effect.option);
            if (Option.isNone(stat) || stat.value.type !== "File") return Option.none();

            const accepted = parseAcceptEncoding(
              Option.fromNullOr(request.headers.get("accept-encoding")),
            );
            const accepts = (encoding: string): boolean =>
              HashSet.has(accepted, encoding) || HashSet.has(accepted, "*");
            const sibling = accepts("br") ? ".br" : accepts("gzip") ? ".gz" : undefined;
            let servedPath = filePath;
            let responseHeaders = baseHeaders;
            if (sibling !== undefined) {
              const compressedPath = filePath + sibling;
              const compressedStat = yield* fs.stat(compressedPath).pipe(Effect.option);
              if (Option.isSome(compressedStat) && compressedStat.value.type === "File") {
                servedPath = compressedPath;
                responseHeaders = {
                  ...baseHeaders,
                  "content-encoding": sibling === ".br" ? "br" : "gzip",
                  vary: "accept-encoding",
                };
              }
            }

            const response = yield* HttpServerResponse.file(servedPath, {
              headers: responseHeaders,
            }).pipe(Effect.orDie);

            // Conditional request (RFC 9110 §13): when the client already
            // holds this exact representation, answer 304 with no body. The
            // ETag is the served file's own, so a precompressed sibling (see
            // `precompress`) is a distinct representation with its own ETag.
            const responseEtag = response.headers["etag"];
            const responseLastModified = response.headers["last-modified"];
            const ifNoneMatch = request.headers.get("if-none-match");
            const ifModifiedSince = request.headers.get("if-modified-since");
            const notModified =
              (ifNoneMatch !== null &&
                responseEtag !== undefined &&
                etagMatches(ifNoneMatch, responseEtag)) ||
              (ifNoneMatch === null &&
                ifModifiedSince !== null &&
                responseLastModified !== undefined &&
                // oxlint-disable-next-line effect/use-clock-service -- HTTP-date parsing is a legitimate Date.parse case, not a wall-clock read
                Date.parse(ifModifiedSince) >= Date.parse(responseLastModified));
            if (notModified) {
              const notModifiedHeaders = Arr.reduce<string, Record<string, string>>(
                ["cache-control", "etag", "last-modified", "vary"],
                {},
                (acc, key) => {
                  const value = response.headers[key];
                  return value !== undefined ? { ...acc, [key]: value } : acc;
                },
              );
              return Option.some(
                HttpServerResponse.empty({ status: 304, headers: notModifiedHeaders }),
              );
            }

            return Option.some(response);
          });

        // 1. Static client assets (hashed build assets get immutable caching).
        //    With a build file list, unlisted paths skip the disk entirely —
        //    for an SSR route that is one failed `stat` saved per request.
        if (files === undefined || HashSet.has(files, pathname)) {
          const isImmutable = pathname.startsWith(immutablePrefix);
          const asset = yield* serveFile(
            clientDir,
            pathname,
            isImmutable ? IMMUTABLE_HEADERS : undefined,
          );
          if (Option.isSome(asset)) return asset;
        }

        // 2. Prerendered pages.
        if (HashSet.has(prerendered, pathname) || HashSet.has(prerendered, pathname + "/")) {
          const candidates =
            pathname === "/"
              ? ["/index.html"]
              : pathname.endsWith("/")
                ? [`${pathname}index.html`, `${pathname.slice(0, -1)}.html`]
                : [pathname, `${pathname}.html`, `${pathname}/index.html`];
          // The first candidate that exists, tried in order.
          return yield* Effect.findFirstFilter(candidates, (candidate) =>
            serveFile(prerenderedDir, candidate).pipe(
              Effect.map(Result.fromOption(() => candidate)),
            ),
          );
        }

        return Option.none();
      }),
  };
};

/**
 * A {@link cloudflareAssets} binding's `fetch` rejected. The asset source's
 * error channel is `never`, so this reaches the handler as a DEFECT (a 500),
 * carrying what `fetch` rejected with as `cause`.
 */
export class AssetFetchError extends Schema.TaggedError<AssetFetchError>()("AssetFetchError", {
  /** The request path the binding was asked for. */
  url: Schema.String,
  /** What the binding's `fetch` rejected with, or threw. */
  cause: Schema.Defect(),
}) {}

/**
 * Serve static assets from a Cloudflare Workers static-assets binding (commonly
 * `env.ASSETS`). The binding's `fetch` resolves client assets and prerendered
 * pages uploaded by the deployment; a 404 from it means "not an asset", so the
 * SSR core continues to server-side rendering.
 *
 * This is one provided convenience, not the assumption: pass any object with a
 * `fetch` (R2, KV, a CDN passthrough) or a custom {@link AssetSource}.
 */
export const cloudflareAssets = (
  assets: {
    fetch: (request: Request) => Promise<Response> | Response;
  },
  options?: {
    /**
     * The build's client file URL paths (`manifest.js`'s `clientFiles`). When
     * given together with `prerendered`, the binding is only asked for listed
     * paths — with Workers static assets serving every existing file before
     * the Worker runs, an SSR page would otherwise pay a binding round trip
     * that can only 404. Omit both to forward every GET/HEAD (custom R2/KV
     * sources, or deployments with `run_worker_first` serving extra files).
     */
    readonly files?: Iterable<string>;
    /** The build's prerendered paths (`manifest.js`'s `prerendered`). */
    readonly prerendered?: Iterable<string>;
    /**
     * `"passthrough"` returns the binding's `Response` unchanged
     * (`HttpServerResponse.raw`) instead of converting it with `fromWeb`, so a
     * web handler serves the native body. Only for web-handler output (the
     * generated Workers fetch entry sets it); the Node server cannot write a
     * raw `Response` body.
     */
    readonly webResponses?: "passthrough";
  },
): AssetSource => {
  const files = options?.files === undefined ? undefined : HashSet.fromIterable(options.files);
  const prerendered =
    options?.prerendered === undefined ? undefined : HashSet.fromIterable(options.prerendered);
  return {
    serveAsset: (request, pathname) =>
      Effect.gen(function* () {
        if (request.method !== "GET" && request.method !== "HEAD") return Option.none();
        if (
          files !== undefined &&
          prerendered !== undefined &&
          !HashSet.has(files, pathname) &&
          !HashSet.has(prerendered, pathname) &&
          !HashSet.has(prerendered, `${pathname}/`)
        ) {
          return Option.none();
        }
        const response = yield* Effect.tryPromise({
          try: async () => assets.fetch(request),
          catch: (cause) => new AssetFetchError({ url: request.url, cause }),
        }).pipe(Effect.orDie);
        if (response.status === 404) return Option.none();
        return Option.some(
          options?.webResponses === "passthrough"
            ? HttpServerResponse.raw(response)
            : HttpServerResponse.fromWeb(response),
        );
      }),
  };
};

/** The {@link AssetSource} constructors, grouped for the adapter API. */
export const AssetSource = {
  fileSystem,
  cloudflareAssets,
};
