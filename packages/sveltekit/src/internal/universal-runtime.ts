/**
 * The universal (client + server) runtime, and the shared default one behind
 * the standalone `load` and `Hooks.reroute`.
 */

import type { Load, RequestEvent } from "@sveltejs/kit";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import type * as HttpClient from "effect/http/HttpClient";
import type { SvelteKitServices } from "../RequestServices.js";
import { lazy } from "./lazy.js";
import { provideLayer } from "./provide.js";
import { fetchLayer, isRequestEvent, requestLayer } from "./request-layer.js";
import type { SvelteLoadInputData, SvelteRouteId, SvelteRouteParams } from "./route-params.js";
import * as Settle from "./settle.js";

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
 * import { makeUniversalRuntime } from '@thomasfosterau/effect-sveltekit/UniversalRuntime';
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
    return runtime.runPromiseExit(provided).then(Settle.settle);
  };

  return {
    runtime,
    load: (fn) => (event) => {
      // Untracked, as in `serverLoad`: naming the span must not make the load
      // depend on the route.
      const effect = fn(event).pipe(
        Effect.withSpan(`load ${event.untrack(() => event.route.id) ?? "(unknown)"}`),
      );
      return run(event.fetch, effect, isRequestEvent(event) ? event : undefined);
    },
    runPromise: (fetchFn, effect) => run(fetchFn, effect),
    dispose: () => runtime.dispose(),
  };
};

/** The shared default universal runtime (no application layer), created on first use. */
export const defaultUniversalRuntime: () => UniversalRuntime = lazy(() => makeUniversalRuntime());
