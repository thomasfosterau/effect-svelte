import type { RequestEvent } from "@sveltejs/kit";
import type * as Effect from "effect/Effect";
import type * as Exit from "effect/Exit";
import type { RequestRuntimeProvider } from "../server/RequestRuntime.js";
import { abortedAsKitError, requestRunOptions } from "./request-lifetime.js";

/**
 * Run a request's effect on the provider's runners with the request's
 * `AbortSignal`: a client that disconnects interrupts it, and that
 * interruption settles as SvelteKit's `error(499)` rather than a server error.
 */
export const runForRequest = <A, R>(
  provider: RequestRuntimeProvider<R, any>,
  event: RequestEvent,
  effect: Effect.Effect<A, unknown, R>,
): Promise<Exit.Exit<A, unknown>> =>
  provider
    .run(event)
    .runPromiseExit(effect, requestRunOptions(event))
    .then((exit) => abortedAsKitError(event.request.signal, exit));
