/* oxlint-disable effect/avoid-ts-ignore -- this suite's negative type tests are `@ts-expect-error` assertions: a rejected remote-function output is the expected compile error. */
import { describe, expectTypeOf, it } from "vite-plus/test";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { effectTransport } from "../src/Hooks.js";
import type { ServerRuntime } from "../src/server/ServerRuntime.js";
import type { RuntimeAdapter } from "../src/server/RequestRuntime.js";
import type { SvelteRouteParams } from "../src/internal/route-params.js";

// This file registers a transport hook for the whole type-check program, as an
// app's `src/hooks.ts` does. Every other suite's loads and actions return
// transportable output, so they pass the check too.

class Note extends Schema.Class<Note>("Note")({ id: Schema.String }) {
  title(): string {
    return `note ${this.id}`;
  }
}

const transport = effectTransport({ Note });

declare module "../src/Transportable.js" {
  interface Register {
    transport: typeof transport;
  }
}

// Referenced by type only, so the suite never imports `$app/server`.
declare const serverLoad: typeof import("../src/server/Route.js").serverLoad;
declare const action: typeof import("../src/server/Route.js").action;
declare const actions: typeof import("../src/server/Route.js").actions;
declare const runtime: ServerRuntime;
declare const adapter: RuntimeAdapter<never>;
declare const query: typeof import("../src/server/RemoteFunction.js").query;
declare const form: typeof import("../src/server/RemoteFunction.js").form;
declare const command: typeof import("../src/server/RemoteFunction.js").command;
declare const prerender: typeof import("../src/server/RemoteFunction.js").prerender;
declare const withRuntime: typeof import("../src/server/RemoteFunction.js").withRuntime;
/** The remote-function factories a `withRuntime` call returns. */
declare const runtimeRemote: ReturnType<typeof withRuntime<never>>;

/** Whether `Wrap` takes a handler whose Effect succeeds with `A`. */
type Accepts<Wrap extends (fn: never) => any, A> = [Effect.Effect<A>] extends [
  ReturnType<Extract<Parameters<Wrap>[0], (...args: never) => any>>,
]
  ? true
  : false;

/** The handler parameter of each checked wrapper, instantiated at output `A`. */
type Wrappers<A extends Record<string, any>> = {
  serverLoad: typeof serverLoad<SvelteRouteParams, any, A, any>;
  action: typeof action<SvelteRouteParams, A, any, unknown>;
  runtimeLoad: typeof runtime.serverLoad<SvelteRouteParams, any, A, any>;
  runtimeAction: typeof runtime.action<SvelteRouteParams, A, any, unknown>;
  adapterLoad: typeof adapter.serverLoad<SvelteRouteParams, any, A, any>;
  adapterAction: typeof adapter.action<SvelteRouteParams, A, any, unknown>;
};

/** What every checked wrapper says about output `A`. */
type Verdicts<A extends Record<string, any>> = {
  [K in keyof Wrappers<A>]: Accepts<Wrappers<A>[K], A>;
};

const all = <V extends boolean>(verdict: V) => ({
  serverLoad: verdict,
  action: verdict,
  runtimeLoad: verdict,
  runtimeAction: verdict,
  adapterLoad: verdict,
  adapterAction: verdict,
});

describe("a registered transport hook", () => {
  it("accepts transportable output", () => {
    expectTypeOf<Verdicts<{ count: Option.Option<number>; ids: Array<string> }>>().toEqualTypeOf(
      all(true),
    );
  });

  it("rejects functions, live values and Redacted, also inside an Option", () => {
    expectTypeOf<Verdicts<{ f: () => number }>>().toEqualTypeOf(all(false));
    expectTypeOf<Verdicts<{ later: Effect.Effect<number> }>>().toEqualTypeOf(all(false));
    expectTypeOf<Verdicts<{ secret: Redacted.Redacted }>>().toEqualTypeOf(all(false));
    expectTypeOf<Verdicts<{ o: Option.Option<() => number> }>>().toEqualTypeOf(all(false));
  });
});

// Type-checked by `vp check`, never called: the wrappers are only declared.
export function inferredData() {
  const load = serverLoad(() =>
    Effect.succeed({ note: Option.some(new Note({ id: "n1" })), at: DateTime.makeUnsafe(0) }),
  );
  expectTypeOf<Awaited<ReturnType<typeof load>>>().toEqualTypeOf<{
    note: Option.Option<Note>;
    at: DateTime.Utc;
  }>();
  return actions({ save: () => Effect.succeed({ saved: Option.none<number>() }) });
}

/** A class instance with a method, and no registered transporter for it. */
class Widget {
  constructor(readonly id: string) {}
  label(): string {
    return `widget ${this.id}`;
  }
}

// Type-checked by `vp check`, never called: the factories are only declared.
export function remoteFunctionOutputs() {
  // Accepted: transportable output, across the factories and their overloads.
  query(() => Effect.succeed({ count: Option.some(1), note: new Note({ id: "n1" }) }));
  query("unchecked", (id: string) => Effect.succeed({ id }));
  query(Schema.String, (id) => Effect.succeed({ id, at: DateTime.makeUnsafe(0) }));
  query.batch("unchecked", (_ids: Array<string>) =>
    Effect.succeed((id: string, idx: number) => ({ id, idx })),
  );
  query.batch(Schema.String, (_ids) => Effect.succeed((id, idx) => ({ id, idx })));
  form(() => Effect.succeed({ saved: true }));
  form("unchecked", (data: { name: string }) => Effect.succeed({ greeting: `hi ${data.name}` }));
  form(Schema.Struct({ name: Schema.String }), (data) => Effect.succeed({ name: data.name }));
  command(() => Effect.succeed({ done: Option.none<number>() }));
  command("unchecked", (id: string) => Effect.succeed({ id }));
  command(Schema.String, (id) => Effect.succeed({ id }));
  prerender(() => Effect.succeed({ pages: ["/"] }));
  prerender("unchecked", (path: string) => Effect.succeed({ path }));
  runtimeRemote.query(() => Effect.succeed({ n: 1 }));
  runtimeRemote.form(() => Effect.succeed({ ok: true }));
  runtimeRemote.command(() => Effect.succeed({ ok: true }));
  runtimeRemote.prerender(() => Effect.succeed({ ok: true }));

  // Rejected: output the registered transport cannot carry.
  // @ts-expect-error: an Effect is a live computation, not a transportable value
  query(() => Effect.succeed({ later: Effect.succeed(1) }));
  // @ts-expect-error: Redacted never crosses to the browser
  query(() => Effect.succeed(Redacted.make("secret")));
  // @ts-expect-error: a class instance with methods needs a registered transporter
  query(() => Effect.succeed(new Widget("w1")));
  // @ts-expect-error: functions cannot cross to the browser
  command("unchecked", (id: string) => Effect.succeed({ run: () => id }));
  // @ts-expect-error: the batch result function's output is checked too
  query.batch("unchecked", (_ids: Array<string>) =>
    Effect.succeed((id: string) => Effect.succeed(id)),
  );
  // @ts-expect-error: the form result is checked
  form(() => Effect.succeed({ secret: Redacted.make("secret") }));
  // @ts-expect-error: the form result is checked with a validator, too
  form(Schema.Struct({ name: Schema.String }), (data) => Effect.succeed({ f: () => data.name }));
  // @ts-expect-error: a prerender output is checked
  prerender(() => Effect.succeed({ live: Effect.succeed(1) }));
  // @ts-expect-error: the runtime-bound factories check, too
  runtimeRemote.query(() => Effect.succeed({ widget: new Widget("w2") }));
  // @ts-expect-error: the runtime-bound command checks, too
  runtimeRemote.command(() => Effect.succeed({ later: Effect.succeed(1) }));
}
