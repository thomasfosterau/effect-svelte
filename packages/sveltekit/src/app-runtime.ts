/**
 * App-wide Effect runtimes for SvelteKit.
 *
 * `makeServerRuntime` / `makeUniversalRuntime` let an application define its
 * Effect services (database clients, API wrappers, config, ...) as a single
 * `Layer`, built once per server process and shared by every request, instead
 * of being rebuilt for each `load` / `action` / endpoint invocation.
 *
 * Per-request services — the {@link SvelteKitRequestEvent} and an `HttpClient`
 * backed by the event's `fetch` — are provided on top of the shared runtime
 * for each call, so SvelteKit's fetch behaviours (cookie forwarding, request
 * deduplication, relative URLs) keep working as expected.
 */

import type { Action, ActionFailure, Actions, Load, RequestEvent, ServerLoad } from "@sveltejs/kit";
import type { CheckTransportable } from "./transportable.js";
import type { Handle, HandleFetch, HandleServerError, ServerInit } from "@sveltejs/kit/hooks";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as Fiber from "effect/Fiber";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as Scope from "effect/Scope";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import { SvelteKitRequestEvent } from "./runtime.js";
import { provideContext, provideLayer } from "./internal/provide.js";
import type {
  SvelteLoadInputData,
  SvelteRouteId,
  SvelteRouteParams,
} from "./internal/route-params.js";
import type { ErrorTranslator } from "./request-runtime.js";
import { SvelteKit, type ActionFailureOf, type KitErrorTranslator } from "./kit.js";
import {
  abortedAsKitError,
  openRequestLifetime,
  requestRunOptions,
} from "./internal/request-lifetime.js";
import {
  SvelteKitCookies,
  SvelteKitLocals,
  SvelteKitResponseHeaders,
  requestServicesFrom,
} from "./request-services.js";

/**
 * The services provided to every wrapped effect on the server, in addition to
 * the application's own layer.
 */
export type SvelteKitServices =
  | HttpClient.HttpClient
  | SvelteKitRequestEvent
  | SvelteKitCookies
  | SvelteKitResponseHeaders
  | SvelteKitLocals;

/**
 * A per-request Effect runtime: the application layer's services plus the
 * per-request {@link SvelteKitServices} (an `HttpClient` backed by the request's
 * `fetch`, and the {@link SvelteKitRequestEvent}), with the request services
 * built once for the request and shared.
 *
 * A {@link ServerRuntime}'s `handle` hook creates one per request and stores it
 * on `event.locals` (`App.Locals`). Every other wrapper for the same runtime
 * (`serverLoad`, `action`, `endpoint`, ...) then runs on it, so a request's
 * effects share one `HttpClient` and one request scope. Retrieve it from an
 * event with `ServerRuntime.requestRuntime` to run your own effects.
 */
export interface ScopedRequestRuntime<R = never> {
  /** Run an effect for this request, returning its `Exit`. */
  readonly runPromiseExit: <A>(
    effect: Effect.Effect<A, unknown, R | SvelteKitServices>,
    options?: Effect.RunOptions,
  ) => Promise<Exit.Exit<A, unknown>>;
  /** Run an effect for this request, throwing on failure (passing SvelteKit control flow through). */
  readonly runPromise: <A>(effect: Effect.Effect<A, unknown, R | SvelteKitServices>) => Promise<A>;
  /** Fork an effect for this request, returning the running fiber. */
  readonly runFork: <A>(
    effect: Effect.Effect<A, unknown, R | SvelteKitServices>,
    options?: Effect.RunOptions,
  ) => Fiber.Fiber<A, unknown>;
}

/**
 * Symbol under which a {@link ServerRuntime}'s `handle` stores the per-request
 * {@link ScopedRequestRuntime} on `event.locals`. `Symbol.for` so the key is stable
 * across module instances.
 */
const RequestRuntimeKey: unique symbol = Symbol.for(
  "@thomasfosterau/effect-sveltekit/requestRuntime",
);

/** Whether a universal load event is a server-side `RequestEvent` (it carries a `request`). */
const isRequestEvent = <Event>(event: Event): event is Event & RequestEvent =>
  P.hasProperty(event, "request") && Boolean(event.request);

/** Layer with the per-request services for a server-side request. */
const requestLayer = (event: RequestEvent): Layer.Layer<SvelteKitServices> => {
  const services = requestServicesFrom(event);
  return Layer.mergeAll(
    FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, event.fetch))),
    Layer.succeed(SvelteKitRequestEvent, event),
    Layer.succeed(SvelteKitCookies, services.cookies),
    Layer.succeed(SvelteKitResponseHeaders, services.responseHeaders),
    Layer.succeed(SvelteKitLocals, services.locals),
  );
};

/** Layer providing `HttpClient` backed by an arbitrary fetch implementation. */
const fetchLayer = (fetchFn: typeof globalThis.fetch): Layer.Layer<HttpClient.HttpClient> =>
  FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchFn)));

/**
 * Build a settle that returns a success value or throws via the translator
 * (or returns what a form action's translator returns, `Returned`).
 */
const makeSettle =
  <Returned = never>(translate: KitErrorTranslator<Returned>) =>
  <A>(exit: Exit.Exit<A, unknown>): A | Returned =>
    Exit.match(exit, {
      onFailure: (cause) => translate(cause),
      onSuccess: (value) => value,
    });

/** The default settle: Kit control-flow errors through, anything else a 500. */
const settle = makeSettle(SvelteKit.translate);

/**
 * Options for {@link makeServerRuntime}. `Returned` is the `ActionFailure` its
 * `translateActionError` may return (none by default).
 */
export interface ServerRuntimeOptions<Returned extends ActionFailure<unknown> = never> {
  /**
   * Translate a failed `Cause` into SvelteKit control flow at the boundary of
   * every wrapper (`serverLoad`, `action`, `actions`, `endpoint`, `handle`,
   * `handleFetch`, `handleError`, `init`). It may throw `redirect()` /
   * `error()` so a domain error catalogue surfaces as SvelteKit control flow
   * instead of a generic 500, and never returns. Defaults to the package
   * passthrough: SvelteKit's own `redirect()` / `error()` are rethrown,
   * anything else becomes an `EffectCauseError` (a 500).
   */
  readonly translateError?: ErrorTranslator;
  /**
   * Translate a failed `Cause` at the boundary of `action` / `actions`, in
   * place of `translateError`. Unlike it, this translator may return
   * `fail(status, data)`: the action returns that `ActionFailure` to
   * SvelteKit, and its type is part of the action's result (so the route's
   * `ActionData` includes `data`). A throw-only translator fits here too.
   * Defaults to `translateError`.
   */
  readonly translateActionError?: KitErrorTranslator<Returned>;
}

/**
 * A server-side Effect runtime bound to an application layer.
 *
 * Produced by {@link makeServerRuntime}. The wrapper methods mirror the
 * standalone helpers in `@thomasfosterau/effect-sveltekit/server`, but
 * effects additionally have access to the services `R` of the application
 * layer. `Returned` is the `ActionFailure` the runtime's
 * `translateActionError` may return, which `action` / `actions` carry in their
 * result.
 */
export interface ServerRuntime<
  R = never,
  E = never,
  Returned extends ActionFailure<unknown> = never,
> {
  /** The underlying managed runtime for the application layer. */
  readonly runtime: ManagedRuntime.ManagedRuntime<R, E>;

  /**
   * Wraps an Effect-based function as a SvelteKit server `load`.
   */
  readonly serverLoad: <
    Params extends SvelteRouteParams = SvelteRouteParams,
    ParentData extends Record<string, any> = any,
    OutputData extends Record<string, any> | void = any,
    RouteId extends SvelteRouteId = any,
  >(
    fn: (
      event: RequestEvent<Params, RouteId>,
    ) => Effect.Effect<OutputData & CheckTransportable<OutputData>, unknown, R | SvelteKitServices>,
  ) => ServerLoad<Params, ParentData, OutputData, RouteId>;

  /**
   * Wraps an Effect-based function as a SvelteKit form action. A
   * `SvelteKit.fail(status, data)` failure in the Effect's error type
   * `Failure`, or a `fail()` the runtime's `translateActionError` returns, is
   * the action's result (an `ActionFailure`); any other failure goes to the
   * translator, which throws.
   */
  readonly action: <
    Params extends SvelteRouteParams = SvelteRouteParams,
    OutputData extends Record<string, any> | void = any,
    RouteId extends SvelteRouteId = any,
    Failure = unknown,
  >(
    fn: (
      event: RequestEvent<Params, RouteId>,
    ) => Effect.Effect<OutputData & CheckTransportable<OutputData>, Failure, R | SvelteKitServices>,
  ) => Action<Params, OutputData | ActionFailureOf<Failure> | Returned, RouteId>;

  /**
   * Wraps an object of Effect-based form actions, each as `action` does.
   */
  readonly actions: <
    Params extends SvelteRouteParams = SvelteRouteParams,
    OutputData extends Record<string, any> | void = any,
    RouteId extends SvelteRouteId = any,
    Failure = unknown,
  >(
    actionsMap: Record<
      string,
      (
        event: RequestEvent<Params, RouteId>,
      ) => Effect.Effect<
        OutputData & CheckTransportable<OutputData>,
        Failure,
        R | SvelteKitServices
      >
    >,
  ) => Actions<Params, OutputData | ActionFailureOf<Failure> | Returned, RouteId>;

  /**
   * Wraps an Effect-based function as a SvelteKit `handle` hook.
   *
   * It also creates the per-request runtime: the application layer's services
   * plus the request's `HttpClient` and `SvelteKitRequestEvent`, built once,
   * sharing one request scope, and stored on `event.locals`. With this hook
   * wired, this runtime's other wrappers (`serverLoad`, `action`, `endpoint`,
   * ...) run on that runtime for the request; without it (or for another
   * runtime's wrappers) they build the request services per call. Read it
   * with {@link ServerRuntime.requestRuntime}. A failure of the effect goes
   * through `translateError`: by default SvelteKit's own `redirect()` /
   * `error()` are rethrown and anything else is a 500.
   */
  readonly handle: (
    fn: (args: Parameters<Handle>[0]) => Effect.Effect<Response, unknown, R | SvelteKitServices>,
  ) => Handle;

  /**
   * Wraps an Effect-based function as a SvelteKit server `handleFetch` hook,
   * which intercepts `event.fetch` calls made on the server. The effect runs
   * with the per-request services on top of the application layer and produces
   * the `Response` to use.
   */
  readonly handleFetch: (
    fn: (
      args: Parameters<HandleFetch>[0],
    ) => Effect.Effect<Response, unknown, R | SvelteKitServices>,
  ) => HandleFetch;

  /**
   * Wraps an Effect-based function as a SvelteKit server `handleError` hook.
   *
   * The effect receives the error and the request event, and produces the
   * shape that SvelteKit exposes to the client (your `App.Error`, or nothing).
   * It runs with the per-request services on top of the application layer.
   */
  readonly handleError: (
    fn: (
      args: Parameters<HandleServerError>[0],
    ) => Effect.Effect<Awaited<ReturnType<HandleServerError>>, unknown, R | SvelteKitServices>,
  ) => HandleServerError;

  /**
   * Wraps an Effect as a SvelteKit server `init` hook, run once before the
   * server responds to its first request. There is no request event, so the
   * effect only has access to the application layer's services.
   */
  readonly init: (effect: Effect.Effect<void, unknown, R>) => ServerInit;

  /**
   * The per-request {@link ScopedRequestRuntime} this runtime's `handle` stored on the
   * event, as an `Option`: `Some` inside a request that went through this
   * runtime's `handle`, `None` when `handle` was not used for the request (or
   * the event carries another runtime's). Use it to run your own effects on
   * the same per-request runtime (shared `HttpClient` and request scope) that
   * `serverLoad` / `action` / `endpoint` use.
   *
   * @example
   * ```ts
   * // anywhere with the request event, e.g. another `handle` in the sequence
   * const rt = runtime.requestRuntime(event);
   * if (Option.isSome(rt)) {
   *   await rt.value.runPromise(Effect.gen(function* () {
   *     const user = yield* Auth.currentUser;
   *     event.locals.user = user;
   *   }));
   * }
   * ```
   */
  readonly requestRuntime: (event: RequestEvent) => Option.Option<ScopedRequestRuntime<R>>;

  /**
   * Wraps an Effect-based function as a SvelteKit `+server.ts` endpoint
   * handler (`GET`, `POST`, ...).
   */
  readonly endpoint: <
    Params extends SvelteRouteParams = SvelteRouteParams,
    RouteId extends SvelteRouteId = any,
  >(
    fn: (
      event: RequestEvent<Params, RouteId>,
    ) => Effect.Effect<Response, unknown, R | SvelteKitServices>,
  ) => (event: RequestEvent<Params, RouteId>) => Promise<Response>;

  /**
   * Runs an effect for a specific request, providing both the application
   * layer and the per-request services. Failures (other than SvelteKit
   * control flow) are thrown as `EffectCauseError`.
   */
  readonly runPromise: <A>(
    event: RequestEvent,
    effect: Effect.Effect<A, unknown, R | SvelteKitServices>,
  ) => Promise<A>;

  /**
   * Runs an effect for a specific request and returns the Exit, without
   * translating failures into thrown errors.
   */
  readonly runPromiseExit: <A>(
    event: RequestEvent,
    effect: Effect.Effect<A, unknown, R | SvelteKitServices>,
  ) => Promise<Exit.Exit<A, unknown>>;

  /**
   * Disposes the underlying managed runtime, running the layer's finalizers.
   * Call this on server shutdown or in tests.
   */
  readonly dispose: () => Promise<void>;
}

/**
 * Creates a {@link ServerRuntime} from an application layer.
 *
 * The layer is built lazily on first use and shared by all requests for the
 * lifetime of the server process. Define it once in a server-only module and
 * import its wrappers from your routes:
 *
 * @example
 * ```ts
 * // src/lib/server/runtime.ts
 * import { makeServerRuntime } from '@thomasfosterau/effect-sveltekit/server';
 * import { Layer } from 'effect';
 * import { Database } from './database';
 *
 * export const runtime = makeServerRuntime(Database.layer);
 * ```
 *
 * ```ts
 * // src/routes/items/+page.server.ts
 * import { runtime } from '#lib/server/runtime.ts';
 * import { Effect } from 'effect';
 * import { Database } from '#lib/server/database.ts';
 *
 * export const load = runtime.serverLoad((event) =>
 *   Effect.gen(function* () {
 *     const db = yield* Database;
 *     return { items: yield* db.listItems() };
 *   })
 * );
 * ```
 *
 * Note that the application layer is built outside of any request, so its
 * services cannot depend on the per-request `SvelteKitRequestEvent` or
 * `HttpClient`. Request-specific data should be passed to service methods as
 * arguments instead.
 */
export function makeServerRuntime<R, E, Returned extends ActionFailure<unknown> = never>(
  layer: Layer.Layer<R, E>,
  options?: ServerRuntimeOptions<Returned>,
): ServerRuntime<R, E, Returned>;
/**
 * Creates a {@link ServerRuntime} with no application layer: its wrappers run
 * effects that need only the per-request {@link SvelteKitServices}.
 */
export function makeServerRuntime<Returned extends ActionFailure<unknown> = never>(
  layer?: undefined,
  options?: ServerRuntimeOptions<Returned>,
): ServerRuntime<never, never, Returned>;
export function makeServerRuntime<R, E, Returned extends ActionFailure<unknown>>(
  layer?: Layer.Layer<R, E>,
  options?: ServerRuntimeOptions<Returned>,
): ServerRuntime<R, E, Returned> | ServerRuntime<never, never, Returned> {
  return layer === undefined
    ? serverRuntimeOver(Layer.empty, options)
    : serverRuntimeOver(layer, options);
}

/** The {@link ServerRuntime} over an application layer (see {@link makeServerRuntime}). */
const serverRuntimeOver = <R, E, Returned extends ActionFailure<unknown>>(
  layer: Layer.Layer<R, E>,
  options?: ServerRuntimeOptions<Returned>,
): ServerRuntime<R, E, Returned> => {
  const runtime = ManagedRuntime.make(layer);

  // The boundary translator for this runtime's wrappers (defaults to the
  // package passthrough: SvelteKit control flow through, anything else a 500).
  const settleRequest = options?.translateError ? makeSettle(options.translateError) : settle;
  // The actions' own translator, which may return an `ActionFailure`
  // (defaults to the one above).
  const settleAction: <A>(exit: Exit.Exit<A, unknown>) => A | Returned =
    options?.translateActionError ? makeSettle(options.translateActionError) : settleRequest;

  /**
   * The `event.locals` entry: a per-request runtime this runtime's `handle`
   * created. The class is this runtime's own, so `instanceof` tells its
   * entries from another `ServerRuntime`'s, whose wrappers ignore them (and
   * build the request services themselves) rather than run on the wrong
   * application layer.
   */
  class RequestRuntimeEntry {
    readonly runtime: ScopedRequestRuntime<R>;
    constructor(requestRuntime: ScopedRequestRuntime<R>) {
      this.runtime = requestRuntime;
    }
  }
  const isOwnEntry = (value: unknown): value is RequestRuntimeEntry =>
    value instanceof RequestRuntimeEntry;

  /** A {@link ScopedRequestRuntime} that provides the prebuilt request services. */
  const makeRequestRuntime = (
    requestServices: Context.Context<SvelteKitServices>,
  ): ScopedRequestRuntime<R> => {
    const provide = <A>(
      effect: Effect.Effect<A, unknown, R | SvelteKitServices>,
    ): Effect.Effect<A, unknown, R> =>
      provideContext<A, unknown, R, SvelteKitServices>(effect, requestServices);
    return {
      runPromiseExit: (effect, runOptions) =>
        runtime.runPromiseExit(
          openRequestLifetime(runOptions).provide(provide(effect)),
          runOptions,
        ),
      runPromise: (effect) => runtime.runPromiseExit(provide(effect)).then(settleRequest),
      runFork: (effect, runOptions) =>
        runtime.runFork(openRequestLifetime(runOptions).provide(provide(effect)), runOptions),
    };
  };

  /**
   * The per-request runtime for this runtime carried by the event: `None` when
   * the event carries none (or has no `locals`), or one another
   * `ServerRuntime` created.
   */
  const requestRuntimeOf = (event: RequestEvent): Option.Option<ScopedRequestRuntime<R>> =>
    P.hasProperty(event.locals, RequestRuntimeKey)
      ? Option.map(
          Option.liftPredicate(event.locals[RequestRuntimeKey], isOwnEntry),
          (entry) => entry.runtime,
        )
      : Option.none();

  const runExit = <A>(
    event: RequestEvent,
    effect: Effect.Effect<A, unknown, R | SvelteKitServices>,
  ): Promise<Exit.Exit<A, unknown>> => {
    // Reuse the per-request runtime `handle` installed, if any; otherwise build
    // the per-request services for this single call. Either way the request's
    // `AbortSignal` interrupts the run.
    const runOptions = requestRunOptions(event);
    const requestRuntime = requestRuntimeOf(event);
    const exit = Option.isSome(requestRuntime)
      ? requestRuntime.value.runPromiseExit(effect, runOptions)
      : runtime.runPromiseExit(
          openRequestLifetime(runOptions).provide(
            provideLayer<A, unknown, R, SvelteKitServices, never>(effect, requestLayer(event)),
          ),
          runOptions,
        );
    return exit.then((settled) => abortedAsKitError(runOptions.signal, settled));
  };

  const run = <A>(
    event: RequestEvent,
    effect: Effect.Effect<A, unknown, R | SvelteKitServices>,
  ): Promise<A> => runExit(event, effect).then(settleRequest);

  // Unchecked: the `ServerRuntime` member type checks the output is transportable.
  const action =
    <
      Params extends SvelteRouteParams,
      A extends Record<string, any> | void,
      RouteId extends SvelteRouteId,
      Failure,
    >(
      fn: (
        event: RequestEvent<Params, RouteId>,
      ) => Effect.Effect<A, Failure, R | SvelteKitServices>,
    ): Action<Params, A | ActionFailureOf<Failure> | Returned, RouteId> =>
    (event) =>
      runExit(
        event,
        fn(event).pipe(
          Effect.withSpan(`action ${event.route.id ?? "(unknown)"}`, { kind: "server" }),
          SvelteKit.failuresReturned,
        ),
      ).then(settleAction);

  /**
   * The `handle` hook: build a per-request runtime, store it on `event.locals`
   * so every other wrapper (and the user's own code) runs on it, run the user's
   * effect, then close the request scope.
   */
  const handle: ServerRuntime<R, E, Returned>["handle"] = (fn) => async (input) => {
    const { event } = input;
    const scope = Scope.makeUnsafe();
    const requestServices: Context.Context<SvelteKitServices> = await runtime.runPromise(
      Layer.buildWithScope(requestLayer(event), scope),
    );

    const requestRuntime = makeRequestRuntime(requestServices);
    // `locals` is the request's plain, writable object, and the namespaced
    // symbol key cannot clash with the app's own `App.Locals` fields (which is
    // also why `App.Locals` has no such key to assign to).
    Reflect.set(event.locals, RequestRuntimeKey, new RequestRuntimeEntry(requestRuntime));

    // Close the request scope once the user's effect settles, also when
    // building it throws, then surface its outcome (or the close's failure).
    const closeScope = () => runtime.runPromise(Scope.close(scope, Exit.void));
    const running = Result.try(() =>
      requestRuntime.runPromise(
        fn(input).pipe(
          Effect.withSpan(`handle ${event.route.id ?? "(unknown)"}`, { kind: "server" }),
        ),
      ),
    );
    return Result.match(running, {
      onSuccess: (response) => response.finally(closeScope),
      onFailure: (thrown) =>
        closeScope().then(() => {
          throw thrown;
        }),
    });
  };

  return {
    runtime,
    serverLoad: (fn) => (event) =>
      run(
        event,
        fn(event).pipe(
          Effect.withSpan(`serverLoad ${event.route.id ?? "(unknown)"}`, { kind: "server" }),
        ),
      ),
    action,
    actions: (actionsMap) => R.map(actionsMap, (fn) => action(fn)),
    handle,
    handleFetch: (fn) => (args) =>
      run(
        args.event,
        fn(args).pipe(
          Effect.withSpan(`handleFetch ${args.event.route.id ?? "(unknown)"}`, { kind: "server" }),
        ),
      ),
    handleError: (fn) => (args) => run(args.event, fn(args)),
    init: (effect) => async () => {
      // `init` runs outside of any request, so it executes directly on the
      // application runtime without the per-request layer.
      settleRequest(await runtime.runPromiseExit(effect));
    },
    requestRuntime: requestRuntimeOf,
    endpoint: (fn) => (event) =>
      run(
        event,
        fn(event).pipe(
          Effect.withSpan(`${event.request.method} ${event.route.id ?? "(unknown)"}`, {
            kind: "server",
          }),
        ),
      ),
    runPromise: run,
    runPromiseExit: runExit,
    dispose: () => runtime.dispose(),
  };
};

/**
 * A universal (client + server) Effect runtime bound to an application layer.
 *
 * Produced by {@link makeUniversalRuntime}. Because universal `load`
 * functions also run in the browser, the layer must only use services that
 * work in both environments.
 */
export interface UniversalRuntime<R = never, E = never> {
  /** The underlying managed runtime for the application layer. */
  readonly runtime: ManagedRuntime.ManagedRuntime<R, E>;

  /**
   * Wraps an Effect-based function as a SvelteKit universal `load`.
   *
   * The effect gets `HttpClient` (backed by the load event's `fetch`) on both
   * client and server, plus the services of the application layer.
   */
  readonly load: <
    Params extends SvelteRouteParams = SvelteRouteParams,
    InputData extends SvelteLoadInputData = any,
    ParentData extends Record<string, unknown> = any,
    OutputData extends Record<string, unknown> | void = any,
    RouteId extends SvelteRouteId = any,
  >(
    fn: (
      event: Parameters<Load<Params, InputData, ParentData, OutputData, RouteId>>[0],
    ) => Effect.Effect<OutputData, unknown, R | HttpClient.HttpClient>,
  ) => Load<Params, InputData, ParentData, OutputData, RouteId>;

  /**
   * Runs an effect with `HttpClient` backed by the given fetch implementation
   * plus the application layer.
   */
  readonly runPromise: <A>(
    fetchFn: typeof globalThis.fetch,
    effect: Effect.Effect<A, unknown, R | HttpClient.HttpClient>,
  ) => Promise<A>;

  /**
   * Disposes the underlying managed runtime, running the layer's finalizers.
   */
  readonly dispose: () => Promise<void>;
}

/**
 * Creates a {@link UniversalRuntime} from an application layer.
 *
 * @example
 * ```ts
 * // src/lib/runtime.ts
 * import { makeUniversalRuntime } from '@thomasfosterau/effect-sveltekit';
 * import { ApiClient } from '#lib/api.ts';
 *
 * export const runtime = makeUniversalRuntime(ApiClient.layer);
 * ```
 *
 * ```ts
 * // src/routes/+page.ts
 * import { runtime } from '#lib/runtime.ts';
 * import { Effect } from 'effect';
 * import { ApiClient } from '#lib/api.ts';
 *
 * export const load = runtime.load((event) =>
 *   Effect.gen(function* () {
 *     const api = yield* ApiClient;
 *     return { stories: yield* api.topStories() };
 *   })
 * );
 * ```
 */
export function makeUniversalRuntime<R, E>(layer: Layer.Layer<R, E>): UniversalRuntime<R, E>;
/**
 * Creates a {@link UniversalRuntime} with no application layer: its wrappers
 * run effects that need only the `HttpClient`.
 */
export function makeUniversalRuntime(layer?: undefined): UniversalRuntime;
export function makeUniversalRuntime<R, E>(
  layer?: Layer.Layer<R, E>,
): UniversalRuntime<R, E> | UniversalRuntime {
  return layer === undefined ? universalRuntimeOver(Layer.empty) : universalRuntimeOver(layer);
}

/** The {@link UniversalRuntime} over an application layer (see {@link makeUniversalRuntime}). */
const universalRuntimeOver = <R, E>(layer: Layer.Layer<R, E>): UniversalRuntime<R, E> => {
  const runtime = ManagedRuntime.make(layer);

  const run = <A>(
    fetchFn: typeof globalThis.fetch,
    effect: Effect.Effect<A, unknown, R | HttpClient.HttpClient>,
    event?: RequestEvent,
  ): Promise<A> => {
    // On the server the full request layer (HttpClient + SvelteKitRequestEvent)
    // is available; on the client only HttpClient backed by the event's fetch.
    const provided = event
      ? provideLayer<A, unknown, R, SvelteKitServices, never>(effect, requestLayer(event))
      : provideLayer<A, unknown, R, HttpClient.HttpClient, never>(effect, fetchLayer(fetchFn));
    return runtime.runPromiseExit(provided).then(settle);
  };

  return {
    runtime,
    load: (fn) => (event) => {
      return run(event.fetch, fn(event), isRequestEvent(event) ? event : undefined);
    },
    runPromise: (fetchFn, effect) => run(fetchFn, effect),
    dispose: () => runtime.dispose(),
  };
};
