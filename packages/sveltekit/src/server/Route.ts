/** Effect wrappers for what a route exports: server loads, form actions and endpoints. */

import type { Action, Actions, RequestEvent, ServerLoad } from "@sveltejs/kit";
import type { CheckTransportable } from "../Transportable.js";
import * as Effect from "effect/Effect";
import type { SvelteKitServices } from "../RequestServices.js";
import type { ActionFailureOf } from "../SvelteKit.js";
import type { SvelteRouteId, SvelteRouteParams } from "../internal/route-params.js";
import { defaultServerRuntime as runtime } from "../internal/default-runtime.js";

/**
 * Wraps an Effect-based function to work as a SvelteKit server load function.
 * The effect has access to platform services (HttpClient, the RequestEvent, etc.)
 * via the SvelteKit runtime.
 *
 * SvelteKit control flow (`redirect()`, `error()`) raised inside the effect is
 * passed through to SvelteKit.
 *
 * To give effects access to your own application services, create an
 * app-wide runtime with {@link makeServerRuntime} and use its `serverLoad`
 * instead.
 *
 * @example
 * ```ts
 * import { serverLoad } from '@thomasfosterau/effect-sveltekit/server/Route';
 * import { Effect } from 'effect';
 * import * as HttpClient from 'effect/http/HttpClient';
 *
 * export const load = serverLoad((event) =>
 *   Effect.gen(function* () {
 *     const client = yield* HttpClient.HttpClient;
 *     const response = yield* client.get("https://api.example.com/data");
 *     return { data: yield* response.json };
 *   })
 * );
 * ```
 */
export function serverLoad<
  Params extends SvelteRouteParams = SvelteRouteParams,
  ParentData extends Record<string, any> = any,
  OutputData extends Record<string, any> | void = any,
  RouteId extends SvelteRouteId = any,
>(
  fn: (
    event: RequestEvent<Params, RouteId>,
  ) => Effect.Effect<OutputData & CheckTransportable<OutputData>, unknown, SvelteKitServices>,
): ServerLoad<Params, ParentData, OutputData, RouteId> {
  return runtime().serverLoad<Params, ParentData, OutputData, RouteId>(fn);
}

/**
 * Wraps an Effect-based function to work as a SvelteKit action handler.
 * The effect has access to platform services (HttpClient, the RequestEvent, etc.)
 * via the SvelteKit runtime.
 *
 * A `SvelteKit.fail(status, data)` failure in the Effect's error type is the
 * action's result, as the `ActionFailure` SvelteKit's `fail()` builds (so the
 * route's `ActionData` includes `data`). SvelteKit control flow (`redirect()`,
 * `error()`) is passed through to SvelteKit, and any other failure is thrown
 * as an `EffectCauseError` (a 500).
 *
 * @example
 * ```ts
 * import { action } from '@thomasfosterau/effect-sveltekit/server/Route';
 * import { Effect } from 'effect';
 *
 * export const actions = {
 *   default: action((event) =>
 *     Effect.gen(function* () {
 *       const formData = yield* Effect.promise(() => event.request.formData());
 *       // Process form data
 *       return { success: true };
 *     })
 *   )
 * };
 * ```
 */
export function action<
  Params extends SvelteRouteParams = SvelteRouteParams,
  OutputData extends Record<string, any> | void = any,
  RouteId extends SvelteRouteId = any,
  E = unknown,
>(
  fn: (
    event: RequestEvent<Params, RouteId>,
  ) => Effect.Effect<OutputData & CheckTransportable<OutputData>, E, SvelteKitServices>,
): Action<Params, OutputData | ActionFailureOf<E>, RouteId> {
  return runtime().action<Params, OutputData, RouteId, E>(fn);
}

/**
 * Creates SvelteKit actions from an object of Effect-based action handlers.
 * Each action will have access to platform services via the SvelteKit runtime,
 * and settles as {@link action} does: a `SvelteKit.fail()` failure is its
 * result, any other failure is thrown.
 *
 * @example
 * ```ts
 * import { actions } from '@thomasfosterau/effect-sveltekit/server/Route';
 * import { Effect } from 'effect';
 *
 * export const actions = actions({
 *   create: (event) => Effect.succeed({ created: true }),
 *   delete: (event) => Effect.succeed({ deleted: true })
 * });
 * ```
 */
export function actions<
  Params extends SvelteRouteParams = SvelteRouteParams,
  OutputData extends Record<string, any> | void = any,
  RouteId extends SvelteRouteId = any,
  E = unknown,
>(
  actionsMap: Record<
    string,
    (
      event: RequestEvent<Params, RouteId>,
    ) => Effect.Effect<OutputData & CheckTransportable<OutputData>, E, SvelteKitServices>
  >,
): Actions<Params, OutputData | ActionFailureOf<E>, RouteId> {
  return runtime().actions<Params, OutputData, RouteId, E>(actionsMap);
}

/**
 * Wraps an Effect-based function to work as a SvelteKit API endpoint handler.
 * The effect has access to platform services (HttpClient, the RequestEvent, etc.)
 * via the SvelteKit runtime.
 *
 * SvelteKit control flow (`redirect()`, `error()`) raised inside the effect is
 * passed through to SvelteKit. For any other failure, the error is logged
 * server-side and a generic error message is returned to clients. For
 * development/debugging, you can pass options to expose full error details.
 *
 * @example
 * ```ts
 * import { endpoint } from '@thomasfosterau/effect-sveltekit/server/Route';
 * import { Effect } from 'effect';
 * import { json } from '@sveltejs/kit';
 * import * as HttpClient from 'effect/http/HttpClient';
 *
 * export const GET = endpoint((event) =>
 *   Effect.gen(function* () {
 *     const client = yield* HttpClient.HttpClient;
 *     const response = yield* client.get("https://api.example.com/data");
 *     return json(yield* response.json);
 *   })
 * );
 * ```
 */
export function endpoint<
  Params extends SvelteRouteParams = SvelteRouteParams,
  RouteId extends SvelteRouteId = any,
>(
  fn: (event: RequestEvent<Params, RouteId>) => Effect.Effect<Response, unknown, SvelteKitServices>,
  options?: { exposeErrors?: boolean },
): (event: RequestEvent<Params, RouteId>) => Promise<Response> {
  return runtime().endpoint(fn, options);
}
