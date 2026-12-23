import { it } from "@effect/vitest";
import { describe, expect } from "vite-plus/test";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import { layer, type ServeOptions } from "../src/adapter/Serve.js";

const bigBody = "x".repeat(2048);

const app = Effect.succeed(
  Effect.as(
    HttpServerRequest.HttpServerRequest,
    HttpServerResponse.text(bigBody, { contentType: "text/plain" }),
  ),
);

// Boot the real `layer()` on a loopback port (the sandbox's PORT env would
// otherwise collide), then run `run` against it with plain fetch.
const withServer = (
  port: number,
  options: ServeOptions,
  run: (url: string) => Effect.Effect<void, unknown>,
) =>
  Effect.gen(function* () {
    yield* Layer.build(layer(app, options));
    yield* run(`http://127.0.0.1:${port}`);
  }).pipe(
    Effect.scoped,
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { PORT: String(port), HOST: "127.0.0.1" } }),
    ),
  );

describe("serve layer compression", () => {
  it.live("compresses large responses when compression is enabled", () =>
    withServer(34611, { compression: true, disableLogger: true }, (url) =>
      Effect.gen(function* () {
        const response = yield* Effect.tryPromise(() =>
          // oxlint-disable-next-line effect/avoid-native-fetch -- deliberately exercises the real loopback server end-to-end
          fetch(`${url}/`, { headers: { "accept-encoding": "gzip" } }),
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("content-encoding")).toBe("gzip");
        expect(response.headers.get("vary")?.toLowerCase()).toBe("accept-encoding");
      }),
    ),
  );

  it.live("leaves responses uncompressed by default", () =>
    withServer(34612, { disableLogger: true }, (url) =>
      Effect.gen(function* () {
        const response = yield* Effect.tryPromise(() =>
          // oxlint-disable-next-line effect/avoid-native-fetch -- deliberately exercises the real loopback server end-to-end
          fetch(`${url}/`, { headers: { "accept-encoding": "gzip" } }),
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("content-encoding")).toBeNull();
        expect(yield* Effect.tryPromise(() => response.text())).toBe(bigBody);
      }),
    ),
  );
});
