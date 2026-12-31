import * as Scope from "effect/Scope";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import { untrack } from "svelte";
import { closeScopeInBackground } from "./internal/run.js";

/**
 * What {@link useScope} returns: the component's scope, read through
 * `current`, which is `None` until the component mounts and the scope exists,
 * then `Some` with the scope.
 */
export interface ScopeRef {
  /** The component's scope: `None` before mount (and during SSR), `Some` once it exists. */
  readonly current: Option.Option<Scope.Closeable>;
}

/**
 * Creates an Effect Scope that is tied to the component lifecycle.
 * The scope is created when the component mounts and closed when it unmounts.
 * The close starts on unmount and runs in the background, so asynchronous
 * finalizers (an async release, a fiber forked into the scope) are fine; they
 * may still be running when `unmount()` returns.
 *
 * Note: Due to Svelte's initialization order ($effect runs after mount),
 * `current` is `None` initially. Use the callback-based approach for
 * guaranteed availability.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useScope } from 'effect-svelte';
 *   import { Option } from 'effect';
 *
 *   const scope = useScope();
 *
 *   $effect(() => {
 *     if (Option.isSome(scope.current)) {
 *       // Use scope.current.value here
 *     }
 *   });
 * </script>
 * ```
 */
export function useScope(): ScopeRef {
  let scope = $state.raw<Option.Option<Scope.Closeable>>(Option.none());

  $effect(() => {
    // Create the scope when component mounts
    const made = Scope.makeUnsafe();
    scope = Option.some(made);

    // Close the scope when the component unmounts. Its finalizers may be
    // asynchronous, so the close runs in the background.
    return () => closeScopeInBackground(made);
  });

  return {
    get current() {
      return scope;
    },
  };
}

/**
 * Callback-based variant of useScope that guarantees scope availability.
 * The callback is executed once the scope is created and receives the scope as parameter.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useScopeCallback } from 'effect-svelte';
 *
 *   useScopeCallback((scope) => {
 *     // Scope is guaranteed to be available here
 *     // Set up any scope-dependent resources
 *   });
 * </script>
 * ```
 */
export function useScopeCallback(callback: (scope: Scope.Closeable) => void | (() => void)): void {
  $effect(() => {
    // Create the scope when component mounts
    const scope = Scope.makeUnsafe();

    // Execute the callback with the scope. The callback runs untracked so
    // that reactive state it touches does not become a dependency of this
    // effect — the callback is a once-per-mount setup, not a reactive one.
    const cleanup = untrack(() => callback(scope));

    // Clean up
    return () => {
      // Call user's cleanup if provided
      if (Predicate.isFunction(cleanup)) {
        cleanup();
      }

      // Close the scope in the background: its finalizers may be asynchronous.
      closeScopeInBackground(scope);
    };
  });
}
