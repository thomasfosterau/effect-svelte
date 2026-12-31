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
const sources: Record<string, string> = import.meta.glob(
  ["../src/*.ts", "../src/{server,client,adapter}/*.ts"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

const files = Array.map(Record.keys(sources), String.slice("../src/".length));

/** The subpath a source file is published at: `server/Route.ts` is `./server/Route`. */
const subpath = (file: string): string => {
  const path = file.replace(/(\.svelte)?\.ts$/, "");
  return path === "index" ? "." : `./${path.replace(/\/index$/, "")}`;
};

/** The built file a source file becomes, without its extension. */
const built = (file: string): string => `./dist/${file.replace(/\.ts$/, "")}`;

/** Entries of their own, which no `index.ts` exports: each runs outside the app. */
const standalone: ReadonlyArray<string> = [
  "Adapter.ts",
  "Testing.ts",
  "Vite.ts",
  "adapter/Handler.ts",
  "adapter/Serve.ts",
];

describe("package layout", () => {
  it("publishes every public module at its own subpath", () => {
    const expected = Record.fromIterableWith([...files, "internal/auto.ts"], (file) => [
      subpath(file),
      { types: `${built(file)}.d.ts`, import: `${built(file)}.js` },
    ]);
    expect(manifest.exports).toEqual(expected);
  });

  it("exports every module from its directory's index as a namespace of the same name", () => {
    const missing = files.filter((file) => {
      const [, dir = "", name = ""] = /^(.*\/)?([^/]+)\.ts$/.exec(file) ?? [];
      if (name === "index" || Array.contains(standalone, file)) return false;
      const index = Option.getOrElse(Record.get(sources, `../src/${dir}index.ts`), () => "");
      return !index.includes(`export * as ${name.replace(".svelte", "")} from "./${name}.js";`);
    });
    expect(missing).toEqual([]);
  });
});
