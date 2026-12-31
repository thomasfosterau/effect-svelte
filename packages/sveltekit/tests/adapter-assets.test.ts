import { it } from "@effect/vitest";
import { assert, describe, expect } from "vite-plus/test";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodeHttpPlatform from "@effect/platform-node/NodeHttpPlatform";
import * as NodePath from "@effect/platform-node/NodePath";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { AssetSource } from "../src/adapter/internal/assets.js";

const fsLayer = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, NodeHttpPlatform.layer);

const byteLength = (text: string) => String(new TextEncoder().encode(text).length);

/** A build output dir with a favicon and an immutable chunk, optionally precompressed. */
const makeBuildDir = Effect.fn("makeBuildDir")(function* (opts: {
  readonly base?: string;
  readonly compressed?: boolean;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-assets-test-" });
  const base = opts.base ?? "";
  // The build writes the client output to `client${base}`.
  const client = path.join(dir, `client${base}`);
  yield* fs.makeDirectory(path.join(client, "_app", "immutable", "chunks"), { recursive: true });
  yield* fs.writeFileString(path.join(client, "favicon.png"), "fake-favicon");
  yield* fs.writeFileString(
    path.join(client, "_app", "immutable", "chunks", "app.js"),
    "console.log(1)",
  );
  if (opts.compressed === true) {
    yield* fs.writeFileString(path.join(client, "favicon.png.br"), "br-favicon");
    yield* fs.writeFileString(path.join(client, "favicon.png.gz"), "gz-favicon");
  }

  return dir;
});

/** Serve `pathname` from a fresh build dir, returning the response or `None`. */
const serveAsset = (
  opts: { readonly base?: string; readonly compressed?: boolean },
  pathname: string,
  acceptEncoding?: string,
) =>
  Effect.gen(function* () {
    const dir = yield* makeBuildDir(opts);
    const source = AssetSource.fileSystem({
      dir,
      appPath: "_app",
      base: opts.base ?? "",
      prerendered: [],
    });
    const headers: Record<string, string> = {};
    if (acceptEncoding !== undefined) headers["accept-encoding"] = acceptEncoding;
    const request = new Request(`http://localhost${pathname}`, { headers });
    return yield* source.serveAsset(request, pathname);
  }).pipe(Effect.scoped, Effect.provide(fsLayer));

const serve = (
  opts: { readonly base?: string; readonly compressed?: boolean },
  pathname: string,
  acceptEncoding?: string,
) =>
  Effect.gen(function* () {
    const result = yield* serveAsset(opts, pathname, acceptEncoding);

    assert(Option.isSome(result), `expected ${pathname} to be served`);
    return result.value;
  });

describe("AssetSource.fileSystem", () => {
  it.effect("serves the brotli sibling with Content-Encoding when br is accepted", () =>
    Effect.gen(function* () {
      const response = yield* serve({ compressed: true }, "/favicon.png", "gzip, br");
      expect(response.headers["content-encoding"]).toBe("br");
      expect(response.headers["vary"]).toBe("accept-encoding");
      // The sibling's bytes, not the uncompressed file's.
      expect(response.headers["content-length"]).toBe(byteLength("br-favicon"));
    }),
  );

  it.effect("falls back to the gzip sibling when br is not accepted", () =>
    Effect.gen(function* () {
      const response = yield* serve({ compressed: true }, "/favicon.png", "gzip");
      expect(response.headers["content-encoding"]).toBe("gzip");
      expect(response.headers["vary"]).toBe("accept-encoding");
      expect(response.headers["content-length"]).toBe(byteLength("gz-favicon"));
    }),
  );

  it.effect("treats an encoding with q=0 as not accepted", () =>
    Effect.gen(function* () {
      const response = yield* serve({ compressed: true }, "/favicon.png", "br;q=0, gzip");
      expect(response.headers["content-encoding"]).toBe("gzip");
    }),
  );

  it.effect("serves the uncompressed file when no encoding is accepted", () =>
    Effect.gen(function* () {
      const response = yield* serve({ compressed: true }, "/favicon.png");
      expect(response.headers["content-encoding"]).toBeUndefined();
      expect(response.headers["vary"]).toBeUndefined();
      expect(response.headers["content-length"]).toBe(byteLength("fake-favicon"));
    }),
  );

  it.effect("serves the uncompressed file when the build was not precompressed", () =>
    Effect.gen(function* () {
      const response = yield* serve({ compressed: false }, "/favicon.png", "br, gzip");
      expect(response.headers["content-encoding"]).toBeUndefined();
    }),
  );

  it.effect("serves immutable assets with immutable caching under paths.base", () =>
    Effect.gen(function* () {
      const response = yield* serve({ base: "/my-app" }, "/my-app/_app/immutable/chunks/app.js");
      expect(response.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    }),
  );

  it.effect("does not serve the base-less immutable path under paths.base", () =>
    Effect.gen(function* () {
      const result = yield* serveAsset({ base: "/my-app" }, "/_app/immutable/chunks/app.js");
      expect(Option.isNone(result)).toBe(true);
    }),
  );

  it.effect("keeps immutable caching without a base", () =>
    Effect.gen(function* () {
      const response = yield* serve({}, "/_app/immutable/chunks/app.js");
      expect(response.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    }),
  );
});
