import { describe, expect, it } from "vite-plus/test";
import type { Server, ServerInitOptions } from "@sveltejs/kit";
import * as Layer from "effect/Layer";
import { AssetSource, makeHandlerWith, toWebHandler } from "../src/adapter/handler.js";
import { ForeignError } from "./fixtures/foreign-error.js";

/** Fake SvelteKit Server: echoes SSR request details, marks them with x-ssr. */
class FakeServer implements Server {
  async init(_options: ServerInitOptions): Promise<void> {}
  async respond(request: Request): Promise<Response> {
    return Response.json(
      { url: request.url, method: request.method },
      {
        headers: { "content-type": "application/json", "x-ssr": "1" },
      },
    );
  }
}

/** A fake Cloudflare static-assets binding: serves /asset.txt, 404 otherwise. */
const fakeAssets = {
  fetch: async (request: Request): Promise<Response> => {
    if (new URL(request.url).pathname === "/asset.txt") {
      return new Response("static-asset", { status: 200 });
    }
    return new Response("not found", { status: 404 });
  },
};

const makeFetch = () =>
  toWebHandler(
    makeHandlerWith({
      server: new FakeServer(),
      env: { FROM_TEST: "yes" },
      assets: AssetSource.cloudflareAssets(fakeAssets),
      read: () => {
        throw new ForeignError("read() not supported in this test");
      },
    }),
    Layer.empty,
  );

/** The web handler for `server`, with assets from `fakeAssets` and no `read()`. */
const fetchOf = (server: Server) =>
  toWebHandler(
    makeHandlerWith({
      server,
      assets: AssetSource.cloudflareAssets(fakeAssets),
      read: () => {
        throw new ForeignError("read() not supported in this test");
      },
    }),
    Layer.empty,
  );

describe("toWebHandler", () => {
  /** Counts `init` calls and records what each was given. */
  class CountingServer extends FakeServer {
    readonly inits: Array<ServerInitOptions> = [];
    override async init(options: ServerInitOptions): Promise<void> {
      this.inits.push(options);
    }
  }

  it("does not build the app until the first request", () => {
    const server = new CountingServer();
    fetchOf(server);
    expect(server.inits).toHaveLength(0);
  });

  it("builds the app once, however many requests arrive", async () => {
    const server = new CountingServer();
    const fetchHandler = fetchOf(server);
    const responses = await Promise.all([
      fetchHandler(new Request("http://localhost/a")),
      fetchHandler(new Request("http://localhost/b")),
    ]);
    await fetchHandler(new Request("http://localhost/c"));
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(server.inits).toHaveLength(1);
  });

  it("initialises the server with an empty env when `env` is omitted", async () => {
    const server = new CountingServer();
    await fetchOf(server)(new Request("http://localhost/a"));
    expect(server.inits.map((options) => options.env)).toEqual([{}]);
  });
});

describe("toWebHandler with AssetSource.cloudflareAssets", () => {
  it("serves an asset from the Cloudflare assets binding", async () => {
    const fetchHandler = makeFetch();
    const response = await fetchHandler(new Request("http://localhost/asset.txt"));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("static-asset");
    // Not an SSR response.
    expect(response.headers.get("x-ssr")).toBeNull();
  });

  it("falls through to SSR when the asset binding returns 404", async () => {
    const fetchHandler = makeFetch();
    const response = await fetchHandler(new Request("http://localhost/dynamic/route?q=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-ssr")).toBe("1");
    expect((await response.json()).url).toMatch(/\/dynamic\/route\?q=1$/);
  });

  it("does not consult the asset binding for non-GET/HEAD requests", async () => {
    const fetchHandler = makeFetch();
    const response = await fetchHandler(
      new Request("http://localhost/asset.txt", { method: "POST" }),
    );
    // A POST to an asset path is SSR'd, not served as a static asset.
    expect(response.headers.get("x-ssr")).toBe("1");
    expect((await response.json()).method).toBe("POST");
  });

  it("only asks the binding for paths in the build's file sets", async () => {
    const calls: Array<string> = [];
    const fetchHandler = toWebHandler(
      makeHandlerWith({
        server: new FakeServer(),
        assets: AssetSource.cloudflareAssets(
          {
            fetch: async (request) => {
              calls.push(new URL(request.url).pathname);
              return new Response(null, { status: 404 });
            },
          },
          { files: ["/asset.txt"], prerendered: [] },
        ),
        read: () => {
          throw new ForeignError("read() not supported in this test");
        },
      }),
      Layer.empty,
    );
    const ssr = await fetchHandler(new Request("http://localhost/dynamic"));
    expect(ssr.headers.get("x-ssr")).toBe("1");
    expect(calls).toEqual([]);
    await fetchHandler(new Request("http://localhost/asset.txt"));
    expect(calls).toEqual(["/asset.txt"]);
  });

  it("supports a custom AssetSource", async () => {
    const fetchHandler = toWebHandler(
      makeHandlerWith({
        server: new FakeServer(),
        assets: AssetSource.cloudflareAssets({
          fetch: async (request) =>
            new URL(request.url).pathname === "/custom"
              ? new Response("from-custom", { status: 200 })
              : new Response(null, { status: 404 }),
        }),
        read: () => {
          throw new ForeignError("read() not supported");
        },
      }),
      Layer.empty,
    );
    const response = await fetchHandler(new Request("http://localhost/custom"));
    expect(await response.text()).toBe("from-custom");
  });
});

describe('webResponses: "passthrough" (web-handler response passthrough)', () => {
  it("returns SvelteKit's own Response object unchanged on the SSR path", async () => {
    const ssrResponse = new Response("ssr-body", { status: 200, headers: { "x-ssr": "1" } });
    class PassthroughServer implements Server {
      async init(): Promise<void> {}
      async respond(): Promise<Response> {
        return ssrResponse;
      }
    }
    const fetchHandler = toWebHandler(
      makeHandlerWith({
        server: new PassthroughServer(),
        assets: AssetSource.cloudflareAssets(fakeAssets),
        read: () => {
          throw new ForeignError("read() not supported in this test");
        },
        webResponses: "passthrough",
      }),
      Layer.empty,
    );
    const response = await fetchHandler(new Request("http://localhost/page"));
    expect(response).toBe(ssrResponse);
  });

  it("returns the assets binding's own Response object unchanged", async () => {
    const assetResponse = new Response("static-asset", { status: 200 });
    const fetchHandler = toWebHandler(
      makeHandlerWith({
        server: new FakeServer(),
        assets: AssetSource.cloudflareAssets(
          {
            fetch: async () => assetResponse,
          },
          { webResponses: "passthrough" },
        ),
        read: () => {
          throw new ForeignError("read() not supported in this test");
        },
        webResponses: "passthrough",
      }),
      Layer.empty,
    );
    const response = await fetchHandler(new Request("http://localhost/asset.txt"));
    expect(response).toBe(assetResponse);
  });

  it("converts with fromWeb when the option is not set", async () => {
    const fetchHandler = makeFetch();
    const response = await fetchHandler(new Request("http://localhost/dynamic"));
    expect(response.headers.get("x-ssr")).toBe("1");
    expect(await response.text()).toContain('"url"');
  });
});
