import { it } from "@effect/vitest";
import { describe, expect } from "vite-plus/test";
import type { Server, ServerInitOptions } from "@sveltejs/kit";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  makeHandler,
  makeHandlerWith,
  type SvelteKitHandlerOptions,
} from "../src/adapter/Handler.js";
import { ForeignError } from "./fixtures/foreign-error.js";

/**
 * Fake SvelteKit Server that records init options and echoes request details
 * back as JSON, marking SSR responses with an `x-ssr` header.
 */
let lastInitOptions: Option.Option<ServerInitOptions> = Option.none();

class FakeServer implements Server {
  async init(options: ServerInitOptions): Promise<void> {
    lastInitOptions = Option.some(options);
  }

  async respond(request: Request, options: { getClientAddress(): string }): Promise<Response> {
    const body = request.method === "POST" ? await request.text() : null;
    return Response.json(
      {
        url: request.url,
        method: request.method,
        body,
        clientAddress: options.getClientAddress(),
      },
      { headers: { "content-type": "application/json", "x-ssr": "1" } },
    );
  }
}

/** The request details {@link FakeServer} echoes back from SSR. */
const EchoedRequest = Schema.Struct({
  url: Schema.String,
  method: Schema.String,
  body: Schema.NullOr(Schema.String),
  clientAddress: Schema.String,
});

const decodeEchoedRequest = Schema.decodeUnknownEffect(EchoedRequest);

/** Create a fake build output directory with client assets and prerendered pages. */
const makeBuildDir = Effect.fn("makeBuildDir")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-handler-test-" });
  yield* fs.makeDirectory(path.join(dir, "client", "_app", "immutable", "chunks"), {
    recursive: true,
  });
  yield* fs.makeDirectory(path.join(dir, "prerendered", "blog"), { recursive: true });
  yield* fs.makeDirectory(path.join(dir, "server"), { recursive: true });

  yield* fs.writeFileString(path.join(dir, "client", "favicon.png"), "fake-favicon");
  yield* fs.writeFileString(
    path.join(dir, "client", "_app", "immutable", "chunks", "app.js"),
    "console.log(1)",
  );
  yield* fs.writeFileString(path.join(dir, "prerendered", "about.html"), "<html>about</html>");
  yield* fs.writeFileString(path.join(dir, "prerendered", "index.html"), "<html>home</html>");
  yield* fs.writeFileString(
    path.join(dir, "prerendered", "blog", "index.html"),
    "<html>blog</html>",
  );
  yield* fs.writeFileString(path.join(dir, "server", "asset.txt"), "server-asset");

  return dir;
});

/** Boot the handler on a test server and return the pre-configured HttpClient. */
const testClient = (options?: Partial<SvelteKitHandlerOptions>) =>
  Effect.gen(function* () {
    const app = yield* makeHandler({
      server: new FakeServer(),
      appPath: "_app",
      prerendered: ["/about", "/", "/blog/"],
      base: "",
      dir: yield* makeBuildDir(),
      env: { FROM_TEST: "yes" },
      ...options,
    });
    yield* HttpServer.serveEffect(app);
    return yield* HttpClient.HttpClient;
  });

const withTestServer = <A, E>(
  effect: Effect.Effect<A, E, HttpClient.HttpClient | HttpServer.HttpServer>,
  options?: Partial<SvelteKitHandlerOptions>,
) =>
  Effect.gen(function* () {
    const client = yield* testClient(options);
    return yield* Effect.provideService(effect, HttpClient.HttpClient, client);
  }).pipe(Effect.scoped, Effect.provide(NodeHttpServer.layerTest));

/** A body of `size` bytes streamed without a `Content-Length`. */
const chunked = (size: number) => HttpBody.stream(Stream.make(new Uint8Array(size).fill(97)));

/** POST `body` to a test server booted with `options`, reading `env` as its configuration. */
const postWith = (
  body: HttpBody.HttpBody,
  options?: Partial<SvelteKitHandlerOptions>,
  env: Record<string, string> = {},
) =>
  Effect.gen(function* () {
    const client = yield* testClient(options);
    const response = yield* client.post("/api/things", { body });

    return { status: response.status, text: yield* response.text };
  }).pipe(
    Effect.scoped,
    Effect.provide(NodeHttpServer.layerTest),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env })),
  );

describe("makeHandler", () => {
  it.live("initialises the SvelteKit server with the provided env", () =>
    Effect.gen(function* () {
      yield* withTestServer(Effect.void);
      expect(Option.map(lastInitOptions, (options) => options.env)).toEqual(
        Option.some({ FROM_TEST: "yes" }),
      );
    }),
  );

  it.live("initialises the SvelteKit server with an empty env when `env` is omitted", () =>
    Effect.gen(function* () {
      yield* withTestServer(Effect.void, { env: {} });
      expect(Option.map(lastInitOptions, (options) => options.env)).toEqual(Option.some({}));
    }),
  );

  it.live("serves static client assets", () =>
    Effect.gen(function* () {
      const { status, text } = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/favicon.png");

          return { status: response.status, text: yield* response.text };
        }),
      );
      expect(status).toBe(200);
      expect(text).toBe("fake-favicon");
    }),
  );

  it.live("serves immutable assets with long-lived cache headers", () =>
    Effect.gen(function* () {
      const headers = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/_app/immutable/chunks/app.js");

          expect(response.status).toBe(200);
          return response.headers;
        }),
      );
      expect(headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    }),
  );

  it.live("does not set immutable cache headers on regular assets", () =>
    Effect.gen(function* () {
      const headers = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/favicon.png");

          return response.headers;
        }),
      );
      expect(headers["cache-control"]).toBeUndefined();
    }),
  );

  it.live("skips the disk for client paths not in clientFiles", () =>
    Effect.gen(function* () {
      const result = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          // Present in the build dir but not in `clientFiles`: falls through
          // to SSR instead of paying a `stat`.
          const unlisted = yield* client.get("/_app/immutable/chunks/app.js");
          const listed = yield* client.get("/favicon.png");

          return { unlistedSsr: unlisted.headers["x-ssr"], listedStatus: listed.status };
        }),
        { clientFiles: ["/favicon.png"] },
      );
      expect(result.unlistedSsr).toBe("1");
      expect(result.listedStatus).toBe(200);
    }),
  );

  it.live("serves prerendered pages", () =>
    Effect.gen(function* () {
      const text = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/about");
          expect(response.status).toBe(200);
          return yield* response.text;
        }),
      );
      expect(text).toBe("<html>about</html>");
    }),
  );

  it.live("answers 304 when If-None-Match matches the asset's ETag", () =>
    Effect.gen(function* () {
      const result = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const first = yield* client.get("/favicon.png");
          expect(first.status).toBe(200);
          const etag = first.headers["etag"];
          expect(etag).toBeDefined();
          const revalidated = yield* client.get("/favicon.png", {
            headers: { "if-none-match": etag },
          });

          return {
            status: revalidated.status,
            etag: revalidated.headers["etag"],
            body: yield* revalidated.text,
          };
        }),
      );
      expect(result.status).toBe(304);
      expect(result.etag).toBeDefined();
      expect(result.body).toBe("");
    }),
  );

  it.live("answers 200 when If-None-Match does not match", () =>
    Effect.gen(function* () {
      const status = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/favicon.png", {
            headers: { "if-none-match": '"stale-etag"' },
          });

          return response.status;
        }),
      );
      expect(status).toBe(200);
    }),
  );

  it.live("answers 304 on If-Modified-Since at or after Last-Modified", () =>
    Effect.gen(function* () {
      const result = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const first = yield* client.get("/about");
          expect(first.status).toBe(200);
          const lastModified = first.headers["last-modified"];
          expect(lastModified).toBeDefined();
          const revalidated = yield* client.get("/about", {
            headers: { "if-modified-since": lastModified },
          });

          return { status: revalidated.status, lastModified: revalidated.headers["last-modified"] };
        }),
      );
      expect(result.status).toBe(304);
      expect(result.lastModified).toBeDefined();
    }),
  );

  it.live("serves the prerendered root page", () =>
    Effect.gen(function* () {
      const text = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/");
          return yield* response.text;
        }),
      );
      expect(text).toBe("<html>home</html>");
    }),
  );

  it.live("serves prerendered directory-style pages", () =>
    Effect.gen(function* () {
      const text = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/blog/");
          return yield* response.text;
        }),
      );
      expect(text).toBe("<html>blog</html>");
    }),
  );

  it.live("falls back to SSR for non-prerendered routes", () =>
    Effect.gen(function* () {
      const body = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/dynamic/route?q=1");
          expect(response.status).toBe(200);
          expect(response.headers["x-ssr"]).toBe("1");
          return yield* decodeEchoedRequest(yield* response.json);
        }),
      );
      expect(body.url).toMatch(/\/dynamic\/route\?q=1$/);
      expect(body.method).toBe("GET");
    }),
  );

  it.live("forwards request bodies to SSR", () =>
    Effect.gen(function* () {
      const body = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.post("/api/things", {
            body: HttpBody.text("hello from the test"),
          });
          return yield* decodeEchoedRequest(yield* response.json);
        }),
      );
      expect(body.body).toBe("hello from the test");
      expect(body.method).toBe("POST");
    }),
  );

  it.live("provides the client address to SSR", () =>
    Effect.gen(function* () {
      const body = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          const response = yield* client.get("/whoami");
          return yield* decodeEchoedRequest(yield* response.json);
        }),
      );
      expect(body.clientAddress).toMatch(/127\.0\.0\.1|::1|::ffff/);
    }),
  );

  it.live("respects the ORIGIN configuration for SSR request URLs", () =>
    Effect.gen(function* () {
      const body = yield* Effect.gen(function* () {
        const client = yield* testClient();
        const response = yield* client.get("/some/page");
        return yield* decodeEchoedRequest(yield* response.json);
      }).pipe(
        Effect.scoped,
        Effect.provide(NodeHttpServer.layerTest),
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({ env: { ORIGIN: "https://example.com" } }),
        ),
      );
      expect(body.url).toBe("https://example.com/some/page");
    }),
  );

  it.effect("keeps the app's origin whatever the request target is", () =>
    Effect.gen(function* () {
      const app = yield* makeHandlerWith({
        server: new FakeServer(),
        assets: { serveAsset: () => Effect.succeedNone },
        read: () => new ReadableStream(),
      });
      const origin = "https://app.example";
      const urlFor = Effect.fn("urlFor")(function* (target: string) {
        const request = HttpServerRequest.fromWeb(new Request(origin)).modify({ url: target });
        const response = yield* app.pipe(
          Effect.provideService(HttpServerRequest.HttpServerRequest, request),
        );
        const echoed = yield* Effect.tryPromise({
          try: () => HttpServerResponse.toWeb(response).json(),
          catch: (cause) => new ForeignError(String(cause)),
        });
        const { url } = yield* decodeEchoedRequest(echoed);

        return url;
      });
      expect(yield* urlFor("//evil.example/a?/delete")).toBe(`${origin}//evil.example/a?/delete`);
      expect(yield* urlFor("/\\evil.example/a")).toBe(`${origin}//evil.example/a`);
      expect(yield* urlFor("http://evil.example/a?x=1")).toBe(`${origin}/a?x=1`);
      expect(yield* urlFor("http://evil.example")).toBe(`${origin}/`);
      expect(yield* urlFor("/a?to=http://b.example//c")).toBe(`${origin}/a?to=http://b.example//c`);
    }).pipe(
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromEnv({ env: { ORIGIN: "https://app.example" } }),
      ),
    ),
  );

  it.live("reads the configuration under `envPrefix`", () =>
    Effect.gen(function* () {
      const body = yield* Effect.gen(function* () {
        const client = yield* testClient({ envPrefix: "MY_" });
        const response = yield* client.get("/some/page");
        return yield* decodeEchoedRequest(yield* response.json);
      }).pipe(
        Effect.scoped,
        Effect.provide(NodeHttpServer.layerTest),
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({
            env: { MY_ORIGIN: "https://prefixed.example", ORIGIN: "https://bare.example" },
          }),
        ),
      );
      expect(body.url).toBe("https://prefixed.example/some/page");
    }),
  );

  describe("body size limit", () => {
    it.live("refuses a declared Content-Length over the default 512K with 413", () =>
      Effect.gen(function* () {
        const { status } = yield* postWith(HttpBody.text("a".repeat(512 * 1024 + 1)));
        expect(status).toBe(413);
      }),
    );

    it.live("accepts a body at the limit", () =>
      Effect.gen(function* () {
        const { status } = yield* postWith(HttpBody.text("a".repeat(512 * 1024)));
        expect(status).toBe(200);
      }),
    );

    it.live("answers 413 when a body without Content-Length streams past the limit", () =>
      Effect.gen(function* () {
        const { status } = yield* postWith(chunked(2048), { bodySizeLimit: 1024 });
        expect(status).toBe(413);
      }),
    );

    it.live("reads BODY_SIZE_LIMIT with adapter-node's unit suffixes, under envPrefix", () =>
      Effect.gen(function* () {
        const under = yield* postWith(
          chunked(1500),
          { envPrefix: "MY_" },
          { MY_BODY_SIZE_LIMIT: "2k" },
        );
        const over = yield* postWith(
          chunked(2049),
          { envPrefix: "MY_" },
          { MY_BODY_SIZE_LIMIT: "2k" },
        );
        expect([under.status, over.status]).toEqual([200, 413]);
      }),
    );

    it.live("turns the limit off with BODY_SIZE_LIMIT=Infinity", () =>
      Effect.gen(function* () {
        const { status } = yield* postWith(
          HttpBody.text("a".repeat(600 * 1024)),
          {},
          { BODY_SIZE_LIMIT: "Infinity" },
        );
        expect(status).toBe(200);
      }),
    );

    it.live("prefers the bodySizeLimit option to BODY_SIZE_LIMIT", () =>
      Effect.gen(function* () {
        const { status } = yield* postWith(
          HttpBody.text("a".repeat(100)),
          { bodySizeLimit: 10 },
          { BODY_SIZE_LIMIT: "1M" },
        );
        expect(status).toBe(413);
      }),
    );

    it.live("fails to start on an unparseable BODY_SIZE_LIMIT", () =>
      Effect.gen(function* () {
        const exit = yield* postWith(HttpBody.text("a"), {}, { BODY_SIZE_LIMIT: "lots" }).pipe(
          Effect.exit,
        );
        expect(Exit.isFailure(exit)).toBe(true);
      }),
    );
  });

  it.live("does not allow path traversal outside the client directory", () =>
    Effect.gen(function* () {
      const response = yield* withTestServer(
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          // URL-encoded `../../server/asset.txt`; a normalising client would
          // collapse the path, so encode the dots to hit the server raw.
          return yield* client.get("/%2e%2e/%2e%2e/server/asset.txt");
        }),
      );
      // Must not return the file contents: it falls through to SSR (which echoes
      // JSON) rather than serving the file outside of client/.
      expect(response.headers["x-ssr"]).toBe("1");
    }),
  );

  it.live("aborts the request SvelteKit sees when the client disconnects", () =>
    Effect.gen(function* () {
      let aborted = false;
      // A server that answers only once its request is aborted.
      const hanging: Server = {
        init: () => Promise.resolve(),
        respond: (request) =>
          new Promise((resolve) => {
            request.signal.addEventListener("abort", () => {
              aborted = true;
              resolve(new Response(null, { status: 204 }));
            });
          }),
      };
      const client = yield* testClient({ server: hanging });
      yield* client.get("/slow").pipe(Effect.timeout("50 millis"), Effect.ignore);
      yield* Effect.tryPromise(() => expect.poll(() => aborted).toBe(true));
    }).pipe(Effect.scoped, Effect.provide(NodeHttpServer.layerTest)),
  );
});
