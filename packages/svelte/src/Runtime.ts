/** The ambient Effect runtime: the default one, and the Svelte contexts that carry one. */

import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Result from "effect/Result";
import { createContext, setContext } from "svelte";
import { ambientRuntime, RuntimeNotFoundError, runtimeContextKey } from "./internal/context.js";
import type { RuntimeLike } from "./internal/run.js";

export { RuntimeNotFoundError };
export type { RuntimeLike };

/**
 * Default runtime instance for convenience.
 * This is the recommended runtime for most Svelte applications.
 *
 * To run Effects with your own services, build the runtime with
 * `ManagedRuntime.make(layer)` directly and pass it to `provideRuntime()`.
 */
export const defaultSvelteRuntime = ManagedRuntime.make(Layer.empty);

/**
 * Retrieves the Effect runtime from Svelte context.
 *
 * @returns The runtime provided via provideRuntime
 * @throws {RuntimeNotFoundError} if called outside of a component with a provided runtime
 */
export function getRuntime(): RuntimeLike<never> {
  return ambientRuntime<never>();
}

/**
 * Provides an Effect runtime to the Svelte context tree.
 * This should be called at the root of your component tree, typically in your root layout.
 *
 * The default runtime (`defaultSvelteRuntime`) is recommended for most applications.
 * For applications requiring custom services, build the runtime with `ManagedRuntime.make(layer)`.
 *
 * @param runtime - The Effect runtime to provide. Defaults to `defaultSvelteRuntime`
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { provideRuntime } from '@thomasfosterau/effect-svelte/Runtime';
 *   import { ManagedRuntime } from 'effect';
 *
 *   // Use default runtime
 *   provideRuntime();
 *
 *   // Or provide a custom runtime
 *   const customRuntime = ManagedRuntime.make(myCustomLayer);
 *   provideRuntime(customRuntime);
 * </script>
 * ```
 */
export function provideRuntime<R = never>(runtime?: RuntimeLike<R>): void {
  setContext<RuntimeLike<never>>(runtimeContextKey, runtime ?? defaultSvelteRuntime);
}

/**
 * A dedicated, type-safe runtime context.
 *
 * Unlike the shared default context ({@link provideRuntime} / {@link getRuntime},
 * which is untyped — `RuntimeLike<never>`), each call to `createRuntimeContext`
 * mints its *own* context instance carrying a fully-typed `RuntimeLike<R>`. A
 * library whose whole point is a service-typed runtime (e.g.
 * `ManagedRuntime<ClientView, never>`) can therefore expose its own context
 * without colliding with the default context or with other libraries, and
 * `get()` returns the precise `RuntimeLike<R>` rather than `RuntimeLike<never>`.
 */
export interface RuntimeContext<R> {
  /**
   * Provide the runtime to the component subtree. Like `setContext`, this must
   * be called during component initialisation.
   */
  readonly provide: (runtime: RuntimeLike<R>) => void;

  /**
   * Retrieve the runtime. Must be called during component initialisation.
   * Throws a {@link RuntimeNotFoundError}, whose message names this context,
   * when no ancestor called `provide`.
   */
  readonly get: () => RuntimeLike<R>;
}

/**
 * Create a typed runtime context, built on Svelte's
 * [`createContext`](https://svelte.dev/docs/svelte/svelte#createContext) (one
 * context instance per call).
 *
 * @param name - an optional label used in the "runtime not provided" error, to
 *   help downstream users find the missing `provide` call.
 *
 * @example
 * ```ts
 * // library.ts — a library exposing a service-typed runtime
 * import { createRuntimeContext } from '@thomasfosterau/effect-svelte/Runtime';
 * import type { ManagedRuntime } from 'effect';
 * import type { ClientView } from './client.js';
 *
 * export const ClientContext =
 *   createRuntimeContext<ClientView>('@legation/svelte client');
 * ```
 * ```svelte
 * <script lang="ts">
 *   // Root.svelte
 *   import { ClientContext } from './library.js';
 *   ClientContext.provide(myClientRuntime);
 * </script>
 * ```
 */
export function createRuntimeContext<R>(name?: string): RuntimeContext<R> {
  const [get, set] = createContext<RuntimeLike<R>>();
  const label = name === undefined ? "this runtime context" : `the "${name}" runtime context`;

  return {
    provide(runtime) {
      set(runtime);
    },
    get() {
      return Result.getOrThrowWith(
        Result.try(get),
        () =>
          new RuntimeNotFoundError({
            message:
              `effect-svelte: No Effect runtime found for ${label}. ` +
              "Call its `provide(runtime)` in a parent component during initialisation.",
          }),
      );
    },
  };
}
