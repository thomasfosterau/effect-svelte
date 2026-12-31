/**
 * How long a request's work lives: the request's `AbortSignal` interrupts its
 * handler fiber and the work it `defer`red, and a per-request runtime is torn
 * down only once that deferred work has settled.
 *
 * Universal: no `$app/*`, no `node:`.
 *
 * @internal
 */

import { error as kitError, type RequestEvent } from "@sveltejs/kit";
import * as Array from "effect/Array";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as MutableHashSet from "effect/MutableHashSet";
import * as Result from "effect/Result";

/** Where deferred work forked during a request is registered. */
interface RequestLifetime {
  /**
   * Ties `fiber` to the request: it is interrupted if the request is aborted,
   * and a per-request runtime waits for it before it is disposed.
   */
  readonly track: (fiber: Fiber.Fiber<unknown, unknown>) => void;
}

/**
 * The current request's {@link RequestLifetime}. Outside a wrapper (an effect
 * run on the caller's own runtime) it tracks nothing, so deferred work is
 * neither interrupted nor awaited.
 */
export const RequestLifetime = Context.Reference<RequestLifetime>(
  "@thomasfosterau/effect-sveltekit/RequestLifetime",
  { defaultValue: () => ({ track: () => {} }) },
);

/** One request's lifetime, made by {@link makeRequestLifetime}. */
export interface RequestLifetimeHandle {
  /** Provide this lifetime to the request's effect. */
  readonly provide: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  /** Whether any tracked work is still running. */
  readonly pending: () => boolean;
  /** Waits until every tracked fiber (including work they defer) has exited. */
  readonly settled: Effect.Effect<void>;
}

/**
 * A lifetime for one request run with `options`, interrupting what it tracks
 * once `options.signal` aborts.
 */
export const openRequestLifetime = (options?: Effect.RunOptions): RequestLifetimeHandle => {
  const signal = options?.signal;
  const fibers = MutableHashSet.empty<Fiber.Fiber<unknown, unknown>>();
  const interruptAll = (): void => {
    Array.forEach(globalThis.Array.from(fibers), (fiber) => fiber.interruptUnsafe());
  };
  signal?.addEventListener("abort", interruptAll, { once: true });

  const lifetime: RequestLifetime = {
    track: (fiber) => {
      if (signal?.aborted) {
        fiber.interruptUnsafe();
        return;
      }
      MutableHashSet.add(fibers, fiber);
      fiber.addObserver(() => {
        MutableHashSet.remove(fibers, fiber);
      });
    },
  };

  const settled: Effect.Effect<void> = Effect.suspend(() =>
    MutableHashSet.size(fibers) === 0
      ? Effect.sync(() => signal?.removeEventListener("abort", interruptAll))
      : Effect.andThen(Fiber.awaitAll(globalThis.Array.from(fibers)), settled),
  );

  return {
    provide: (effect) => Effect.provideService(effect, RequestLifetime, lifetime),
    pending: () => MutableHashSet.size(fibers) > 0,
    settled,
  };
};

/** Run options that carry a request's `AbortSignal`. */
export interface RequestRunOptions extends Effect.RunOptions {
  readonly signal: AbortSignal;
}

/**
 * The run options for a request's handler: its `AbortSignal`, so a client
 * that disconnects interrupts the handler.
 */
export const requestRunOptions = (event: RequestEvent): RequestRunOptions => ({
  signal: event.request.signal,
});

/**
 * A handler `Exit` with the interruption of an aborted request replaced by a
 * SvelteKit `error(499)`: the client is gone, so the failure is expected
 * control flow rather than a server error to report through `handleError`.
 */
export const abortedAsKitError = <A>(
  signal: AbortSignal,
  exit: Exit.Exit<A, unknown>,
): Exit.Exit<A, unknown> =>
  signal.aborted && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)
    ? Exit.fail(
        Result.merge(
          Result.try({
            try: () => kitError(499, "Client closed request"),
            catch: (thrown) => thrown,
          }),
        ),
      )
    : exit;
