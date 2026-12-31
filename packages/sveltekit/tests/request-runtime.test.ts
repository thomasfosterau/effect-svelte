import { assert, describe, expect, it } from "vite-plus/test";
import { error, isHttpError, isRedirect, redirect, type RequestEvent } from "@sveltejs/kit";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Predicate from "effect/Predicate";
import * as RequestRuntime from "../src/server/RequestRuntime.js";
import { makeRuntimeAdapter } from "../src/server/RequestRuntime.js";
import { defer } from "../src/server/StreamedLoad.js";
import { mockEvent } from "./fixtures/request-event.js";
import { ForeignError } from "./fixtures/foreign-error.js";

class Greeter extends Context.Service<Greeter, { greet: (name: string) => string }>()(
  "test/Greeter",
) {}

/** `locals` carrying a consumer-built runtime, as `hooks.server.ts` would set it. */
interface RuntimeLocals {
  runtime: ManagedRuntime.ManagedRuntime<Greeter, never>;
}

/** Whether `locals` carries a runtime (see {@link RuntimeLocals}). */
const hasRuntime = (locals: App.Locals): locals is RuntimeLocals =>
  Predicate.hasProperty(locals, "runtime") && ManagedRuntime.isManagedRuntime(locals.runtime);

const greeterLayer = Layer.succeed(Greeter, { greet: (name) => `hello ${name}` });

// A tiny tagged-error catalogue, like a consumer's domain errors.
class NotFound {
  readonly _tag = "NotFound";
}
class ValidationFailure {
  readonly _tag = "ValidationFailure";
  constructor(readonly field: string) {}
}

describe("RequestRuntime constructors", () => {
  it("fromManagedRuntime runs effects against the runtime's services", async () => {
    const rt = ManagedRuntime.make(greeterLayer);
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromManagedRuntime(rt));
    const load = serverLoad(() => Effect.map(Greeter, (group) => ({ message: group.greet("a") })));
    expect(await load(mockEvent())).toEqual({ message: "hello a" });
    await rt.dispose();
  });

  it("fromLayer builds the layer once and shares it across requests", async () => {
    let builds = 0;
    const counting = Layer.effect(
      Greeter,
      Effect.sync(() => {
        builds++;
        return { greet: (name: string) => name };
      }),
    );
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(counting));
    const load = serverLoad(() => Effect.map(Greeter, (group) => ({ message: group.greet("x") })));
    await load(mockEvent());
    await load(mockEvent());
    expect(builds).toBe(1);
  });

  it("fromLocals adopts a runtime from the event, resolved at call time", async () => {
    const rtA = ManagedRuntime.make(Layer.succeed(Greeter, { greet: () => "A" }));
    const rtB = ManagedRuntime.make(Layer.succeed(Greeter, { greet: () => "B" }));
    const { serverLoad } = makeRuntimeAdapter(
      RequestRuntime.fromLocals((event) => {
        assert(hasRuntime(event.locals), "expected a runtime on locals");
        return event.locals.runtime;
      }),
    );
    const load = serverLoad(() => Effect.map(Greeter, (group) => ({ who: group.greet("") })));

    const locals: RuntimeLocals = { runtime: rtA };
    const event = mockEvent({ locals });
    expect(await load(event)).toEqual({ who: "A" });

    // The runtime is rebuilt mid-request; the next call picks it up.
    locals.runtime = rtB;
    expect(await load(event)).toEqual({ who: "B" });

    await rtA.dispose();
    await rtB.dispose();
  });

  it("fromLocals accepts a built service Context", async () => {
    const context = Context.make(Greeter, { greet: (name) => `ctx ${name}` });
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLocals(() => context));
    const load = serverLoad(() => Effect.map(Greeter, (group) => ({ message: group.greet("z") })));
    expect(await load(mockEvent())).toEqual({ message: "ctx z" });
  });

  it("fromLayerPerRequest builds and disposes a runtime per handler invocation", async () => {
    const events: string[] = [];
    const layer = (_event: RequestEvent) =>
      Layer.effect(
        Greeter,
        Effect.acquireRelease(
          Effect.sync(() => {
            events.push("build");
            return { greet: (name: string) => name };
          }),
          () => Effect.sync(() => events.push("dispose")),
        ),
      );
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayerPerRequest(layer));
    const load = serverLoad(() => Effect.map(Greeter, (group) => ({ message: group.greet("x") })));
    await load(mockEvent());
    expect(events).toEqual(["build", "dispose"]);
  });

  it("fromLayerPerRequest defers disposal via afterResponse", async () => {
    const events: string[] = [];
    const deferred: Array<() => Promise<void>> = [];
    const layer = () =>
      Layer.effect(
        Greeter,
        Effect.acquireRelease(Effect.succeed({ greet: (name: string) => name }), () =>
          Effect.sync(() => events.push("dispose")),
        ),
      );
    const { serverLoad } = makeRuntimeAdapter(
      RequestRuntime.fromLayerPerRequest(layer, {
        afterResponse: (_event, dispose) => deferred.push(dispose),
      }),
    );
    const load = serverLoad(() => Effect.map(Greeter, (group) => ({ message: group.greet("x") })));
    await load(mockEvent());

    // Disposal has not run yet; it was deferred.
    expect(events).toEqual([]);
    expect(deferred).toHaveLength(1);
    await deferred[0]?.();
    expect(events).toEqual(["dispose"]);
  });
});

/** A mock event whose request is aborted by `controller`. */
const abortableEvent = (controller: AbortController) => ({
  ...mockEvent(),
  request: new Request("http://localhost/", { signal: controller.signal }),
});

/** A per-request layer that records when it is built and disposed. */
const recordingLayer = (events: string[]) => () =>
  Layer.effect(
    Greeter,
    Effect.acquireRelease(
      Effect.sync(() => {
        events.push("build");
        return { greet: (name: string) => name };
      }),
      () => Effect.sync(() => events.push("dispose")),
    ),
  );

describe("request lifetime", () => {
  it("fromLayerPerRequest disposes the runtime only after deferred work settles", async () => {
    const events: string[] = [];
    const { serverLoad } = makeRuntimeAdapter(
      RequestRuntime.fromLayerPerRequest(recordingLayer(events)),
    );
    const load = serverLoad(() =>
      Effect.gen(function* () {
        const later = Effect.sleep("10 millis").pipe(
          Effect.andThen(Greeter),
          Effect.map((group) => {
            events.push("deferred");
            return group.greet("late");
          }),
        );
        return { later: yield* defer(later) };
      }),
    );

    const data = await load(mockEvent());
    expect(events).toEqual(["build"]);
    expect(await data.later).toBe("late");
    await expect.poll(() => events).toEqual(["build", "deferred", "dispose"]);
  });

  it("an aborted request interrupts its handler and settles as error(499)", async () => {
    const events: string[] = [];
    const controller = new AbortController();
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(greeterLayer));
    const load = serverLoad(() =>
      Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => events.push("interrupted")))),
    );

    const running = load(abortableEvent(controller));
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();

    await expect(running).rejects.toSatisfy(
      (thrown) => isHttpError(thrown) && thrown.status === 499,
    );
    expect(events).toEqual(["interrupted"]);
  });

  it("an aborted request interrupts the work it deferred, then disposes", async () => {
    const events: string[] = [];
    const controller = new AbortController();
    const { serverLoad } = makeRuntimeAdapter(
      RequestRuntime.fromLayerPerRequest(recordingLayer(events)),
    );
    const load = serverLoad(() =>
      Effect.gen(function* () {
        const never = Effect.never.pipe(
          Effect.onInterrupt(() => Effect.sync(() => events.push("interrupted"))),
        );
        return { later: yield* defer(never) };
      }),
    );

    const data = await load(abortableEvent(controller));
    expect(events).toEqual(["build"]);
    // Let the deferred fiber start before the client goes away.
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    await expect(data.later).rejects.toBeDefined();
    await expect.poll(() => events).toEqual(["build", "interrupted", "dispose"]);
  });
});

describe("makeRuntimeAdapter wrappers", () => {
  it("supports action, actions, and endpoint", async () => {
    const provider = RequestRuntime.fromLayer(greeterLayer);
    const { action, actions, endpoint } = makeRuntimeAdapter(provider);

    const single = action(() => Effect.map(Greeter, (group) => ({ ok: group.greet("act") })));
    expect(await single(mockEvent())).toEqual({ ok: "hello act" });

    const map = actions({
      create: () => Effect.map(Greeter, (group) => ({ created: group.greet("c") })),
    });
    const create = map.create;
    assert(create !== undefined, "expected `create` to be wrapped");
    expect(await create(mockEvent())).toEqual({ created: "hello c" });

    const get = endpoint(() => Effect.map(Greeter, (group) => new Response(group.greet("e"))));
    expect(await (await get(mockEvent())).text()).toBe("hello e");
  });

  it("disposeAfterResponse runs once the handler settles", async () => {
    const disposed: string[] = [];
    const provider = {
      ...RequestRuntime.fromLayer(greeterLayer),
      disposeAfterResponse: () => disposed.push("x"),
    };
    const { serverLoad } = makeRuntimeAdapter(provider);
    const load = serverLoad(() => Effect.succeed({ ok: true }));
    await load(mockEvent());
    expect(disposed).toEqual(["x"]);
  });
});

/** Maps the domain errors of these tests to SvelteKit's `error()`; anything else is unexpected. */
const translateError = (cause: Cause.Cause<unknown>): never => {
  const failure = Cause.squash(cause);
  if (failure instanceof NotFound) error(404, "not found");
  if (failure instanceof ValidationFailure) error(400, `invalid:${failure.field}`);
  throw new ForeignError("unexpected");
};

describe("boundary error translation", () => {
  it("passes SvelteKit redirect()/error() through by default", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));
    const redirecting = serverLoad(() =>
      Effect.sync((): void => {
        redirect(302, "/elsewhere");
      }),
    );
    await expect(redirecting(mockEvent())).rejects.toSatisfy(isRedirect);

    const erroring = serverLoad(() =>
      Effect.sync((): void => {
        error(404, "nope");
      }),
    );
    await expect(erroring(mockEvent())).rejects.toSatisfy(isHttpError);
  });

  it("maps a domain error to SvelteKit control flow via translateError", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError,
    });

    const notFound = serverLoad(() => Effect.fail(new NotFound()));
    await expect(notFound(mockEvent())).rejects.toSatisfy(
      (entry) => isHttpError(entry) && entry.status === 404,
    );

    const invalid = serverLoad(() => Effect.fail(new ValidationFailure("email")));
    await expect(invalid(mockEvent())).rejects.toSatisfy(
      (entry) => isHttpError(entry) && entry.body.message === "invalid:email",
    );
  });

  it("endpoint returns a 500 JSON body by default and exposes details on request", async () => {
    const { endpoint } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));

    const quiet = endpoint(() => Effect.fail("boom"));
    const quietResponse = await quiet(mockEvent());
    expect(quietResponse.status).toBe(500);
    expect(await quietResponse.json()).toEqual({ error: "Internal server error" });

    const loud = endpoint(() => Effect.fail("boom"), { exposeErrors: true });
    const loudResponse = await loud(mockEvent());
    expect(loudResponse.status).toBe(500);
    expect((await loudResponse.json()).error).toContain("boom");
  });

  it("endpoint defers its whole failure path to a configured translator", async () => {
    const { endpoint } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError: () => error(403, "forbidden"),
    });
    const handler = endpoint(() => Effect.fail(new NotFound()));
    await expect(handler(mockEvent())).rejects.toSatisfy(
      (entry) => isHttpError(entry) && entry.status === 403,
    );
  });
});
