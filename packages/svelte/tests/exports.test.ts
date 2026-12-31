/// <reference types="vite-plus/client" />

/**
 * The published layout: every PascalCase file in a public directory of `src/` is
 * a subpath in `package.json`, and a namespace of its directory's `index.ts`
 * unless it is an entry of its own.
 */
import * as Array from "effect/Array";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as String from "effect/String";
import { describe, expect, it } from "vite-plus/test";
import manifest from "../package.json" with { type: "json" };

/** The public modules, as raw text, keyed by their path relative to this file. */
const sources: Record<string, string> = import.meta.glob("../src/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

const files = Array.map(Record.keys(sources), String.slice("../src/".length));

/** The subpath a source file is published at: `Derived.svelte.ts` is `./Derived`. */
const subpath = (file: string): string => {
  const path = file.replace(/(\.svelte)?\.ts$/, "");
  return path === "index" ? "." : `./${path}`;
};

/** The built file a source file becomes, without its extension. */
const built = (file: string): string => `./dist/${file.replace(/\.ts$/, "")}`;

/** Entries the root leaves out: test helpers have no place in an app's bundle. */
const standalone: ReadonlyArray<string> = ["Testing.ts"];

describe("package layout", () => {
  it("publishes every public module at its own subpath", () => {
    const expected = Record.fromIterableWith(files, (file) => [
      subpath(file),
      { types: `${built(file)}.d.ts`, svelte: `${built(file)}.js`, import: `${built(file)}.js` },
    ]);
    expect(manifest.exports).toEqual(expected);
  });

  it("exports every module from the root as a namespace of the same name", () => {
    const index = Option.getOrElse(Record.get(sources, "../src/index.ts"), () => "");
    const missing = files.filter(
      (file) =>
        file !== "index.ts" &&
        !Array.contains(standalone, file) &&
        !index.includes(
          `export * as ${subpath(file).slice(2)} from "./${file.replace(/\.ts$/, ".js")}";`,
        ),
    );
    expect(missing).toEqual([]);
  });
});
