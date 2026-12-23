/**
 * This package's runtime edge: the only module that calls `Effect.run*`.
 *
 * SvelteKit calls loads, actions, endpoints, hooks, `use:enhance` callbacks and
 * navigation callbacks as Promise / callback APIs, so something has to run the
 * caller's Effect there. Where the caller supplied a `ManagedRuntime` the
 * wrappers run on it; for a built `Context`, or no runtime at all, they call
 * the runners below. Keeping every such call
 * here is what lets the `effect/effect-run-in-body` lint rule stay on for the
 * rest of the package (its one override in the root `vite.config.ts` names
 * this file).
 *
 * Universal: no `$app/*`, no `node:`.
 *
 * @internal
 */

import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as Exit from "effect/Exit";
import type * as Fiber from "effect/Fiber";

/**
 * Runs an Effect that needs no services, at the edge of a Promise API. The
 * promise resolves with the Effect's success and rejects with its failure
 * (a typed failure, a defect or an interruption alike).
 */
export const runPromise = <A, E>(effect: Effect.Effect<A, E>): Promise<A> =>
  Effect.runPromise(effect);

/**
 * Runs an Effect that needs no services, at the edge of a Promise API, keeping
 * its `Exit`. The promise never rejects: a failure, defect or interruption is
 * the `Exit`'s `Cause`.
 */
export const runPromiseExit = <A, E>(effect: Effect.Effect<A, E>): Promise<Exit.Exit<A, E>> =>
  Effect.runPromiseExit(effect);

/**
 * Runs an Effect that needs no services and cannot suspend, at the edge of a
 * synchronous callback API (a registrar SvelteKit requires during component
 * initialisation). Throws if the Effect fails or reaches an asynchronous
 * boundary, so it is only for pure allocation such as `Queue.unbounded`.
 */
export const runSync = <A, E>(effect: Effect.Effect<A, E>): A => Effect.runSync(effect);

/** {@link runPromise} for an Effect whose services `context` provides. */
export const runPromiseWith =
  <R>(context: Context.Context<R>) =>
  <A, E>(effect: Effect.Effect<A, E, R>): Promise<A> =>
    Effect.runPromiseWith(context)(effect);

/** {@link runPromiseExit} for an Effect whose services `context` provides. */
export const runPromiseExitWith =
  <R>(context: Context.Context<R>) =>
  <A, E>(effect: Effect.Effect<A, E, R>, options?: Effect.RunOptions): Promise<Exit.Exit<A, E>> =>
    Effect.runPromiseExitWith(context)(effect, options);

/** Forks an Effect whose services `context` provides, returning its fiber. */
export const runForkWith =
  <R>(context: Context.Context<R>) =>
  <A, E>(effect: Effect.Effect<A, E, R>, options?: Effect.RunOptions): Fiber.Fiber<A, E> =>
    Effect.runForkWith(context)(effect, options);
