import { describe, expect, it } from "vite-plus/test";
import type { RequestEvent } from "@sveltejs/kit";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Tracer from "effect/Tracer";
import { makeServerRuntime } from "../src/server/ServerRuntime.js";
import { makeUniversalRuntime } from "../src/UniversalRuntime.js";
import * as RequestRuntime from "../src/server/RequestRuntime.js";
import { makeRuntimeAdapter } from "../src/server/RequestRuntime.js";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const makeMockEvent = (routeId: RequestEvent["route"]["id"] = "/test", method = "GET"): any => ({
  route: { id: routeId },
  request: new Request(`http://localhost/${routeId ?? ""}`, { method }),
  url: new URL("http://localhost/"),
  params: {},
  cookies: {
    get: () => undefined,
    getAll: () => [],
    set: () => {},
    delete: () => {},
    serialize: (name: string, value: string) => `${name}=${value}`,
  },
  locals: {},
  fetch: globalThis.fetch,
  setHeaders: () => {},
  isDataRequest: false,
  isSubRequest: false,
  platform: undefined,
  getClientAddress: () => "127.0.0.1",
  untrack: <A>(fn: () => A): A => fn(),
});

type CapturedSpan = { name: string; kind: string };

const makeTestTracerLayer = (spans: CapturedSpan[]): Layer.Layer<never> =>
  Layer.succeed(
    Tracer.Tracer,
    Tracer.make({
      span: (options) => {
        spans.push({ name: options.name, kind: options.kind });
        return new Tracer.NativeSpan(options);
      },
    }),
  );

// ─── makeServerRuntime spans ──────────────────────────────────────────────────

describe("makeServerRuntime span names", () => {
  it("serverLoad span name includes route id", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeServerRuntime(makeTestTracerLayer(spans));

    const event = makeMockEvent("/items/[id]");
    const result = await runtime.serverLoad(() => Effect.succeed({ ok: true }))(event);

    expect(result).toEqual({ ok: true });
    expect(spans.some((span) => span.name === "serverLoad /items/[id]")).toBe(true);
  });

  it("action span name includes route id", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeServerRuntime(makeTestTracerLayer(spans));

    const event = makeMockEvent("/items/[id]");
    await runtime.action(() => Effect.succeed({ created: true }))(event);

    expect(spans.some((span) => span.name === "action /items/[id]")).toBe(true);
  });

  it("endpoint span name uses HTTP method and route id", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeServerRuntime(makeTestTracerLayer(spans));

    const event = makeMockEvent("/api/items", "POST");
    await runtime.endpoint(() => Effect.succeed(new Response("ok")))(event);

    expect(spans.some((span) => span.name === "POST /api/items")).toBe(true);
  });

  it("spans use kind=server", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeServerRuntime(makeTestTracerLayer(spans));

    const event = makeMockEvent("/items");
    await runtime.serverLoad(() => Effect.succeed({ ok: true }))(event);

    const span = spans.find((capturedSpan) => capturedSpan.name.startsWith("serverLoad"));
    expect(span?.kind).toBe("server");
  });

  it("null route id falls back to (unknown)", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeServerRuntime(makeTestTracerLayer(spans));

    const event = makeMockEvent(null);
    await runtime.serverLoad(() => Effect.succeed({}))(event);

    expect(spans.some((span) => span.name === "serverLoad (unknown)")).toBe(true);
  });

  it("handler result is returned correctly with spans active", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeServerRuntime(makeTestTracerLayer(spans));

    const event = makeMockEvent("/data");
    const result = await runtime.serverLoad(() => Effect.succeed({ value: 42 }))(event);

    expect(result).toEqual({ value: 42 });
  });
});

// ─── Load dependency tracking ────────────────────────────────────────────────

/**
 * `event` as SvelteKit passes it to a load: reading `route` outside `untrack`
 * records a dependency on it, which `tracked` reports.
 */
const trackedRoute = (routeId: string) => {
  let tracking = true;
  let tracked = false;
  const event = {
    ...makeMockEvent(),
    route: {
      get id() {
        tracked ||= tracking;
        return routeId;
      },
    },
    untrack: <A>(fn: () => A): A => {
      tracking = false;
      const value = fn();
      tracking = true;
      return value;
    },
  };
  return { event, tracked: () => tracked };
};

describe("load spans", () => {
  it("name the route without making a server load depend on it", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeServerRuntime(makeTestTracerLayer(spans));
    const { event, tracked } = trackedRoute("/items/[id]");

    await runtime.serverLoad(() => Effect.succeed({}))(event);

    expect(spans.map((span) => span.name)).toContain("serverLoad /items/[id]");
    expect(tracked()).toBe(false);
  });

  it("name the route without making a universal load depend on it", async () => {
    const spans: CapturedSpan[] = [];
    const runtime = makeUniversalRuntime(makeTestTracerLayer(spans));
    const { event, tracked } = trackedRoute("/items/[id]");

    await runtime.load(() => Effect.succeed({}))(event);

    expect(spans.map((span) => span.name)).toContain("load /items/[id]");
    expect(tracked()).toBe(false);
  });
});

// ─── makeRuntimeAdapter spans ─────────────────────────────────────────────────

describe("makeRuntimeAdapter span names", () => {
  it("serverLoad span name includes route id", async () => {
    const spans: CapturedSpan[] = [];
    const adapter = makeRuntimeAdapter(RequestRuntime.fromLayer(makeTestTracerLayer(spans)));

    const event = makeMockEvent("/posts/[slug]");
    const result = await adapter.serverLoad(() => Effect.succeed({ posts: [] }))(event);

    expect(result).toEqual({ posts: [] });
    expect(spans.some((span) => span.name === "serverLoad /posts/[slug]")).toBe(true);
  });

  it("action span name includes route id", async () => {
    const spans: CapturedSpan[] = [];
    const adapter = makeRuntimeAdapter(RequestRuntime.fromLayer(makeTestTracerLayer(spans)));

    const event = makeMockEvent("/submit");
    await adapter.action(() => Effect.succeed({ ok: true }))(event);

    expect(spans.some((span) => span.name === "action /submit")).toBe(true);
  });

  it("endpoint span name uses HTTP method and route id", async () => {
    const spans: CapturedSpan[] = [];
    const adapter = makeRuntimeAdapter(RequestRuntime.fromLayer(makeTestTracerLayer(spans)));

    const event = makeMockEvent("/api/users", "DELETE");
    await adapter.endpoint(() => Effect.succeed(new Response("deleted")))(event);

    expect(spans.some((span) => span.name === "DELETE /api/users")).toBe(true);
  });
});
