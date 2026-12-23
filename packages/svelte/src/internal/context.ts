/** The Svelte contexts the hooks read their default runtime and atom registry from. */

import * as Schema from "effect/Schema";
import { getContext, hasContext } from "svelte";
import type { RuntimeLike } from "./run.js";

/**
 * The key of the shared runtime context, which `provideRuntime` sets (and
 * `renderWithRuntime` passes to `mount`). The context holds either a plain
 * services `Context.Context` (e.g. `Context.empty()`) or a `ManagedRuntime`
 * (e.g. `defaultSvelteRuntime` or `ManagedRuntime.make(layer)`).
 */
export const runtimeContextKey = Symbol("@thomasfosterau/effect-svelte/runtime");

/** The key of the atom registry context, which `provideAtomRegistry` sets. */
export const atomRegistryContextKey = Symbol("@thomasfosterau/effect-svelte/atom-registry");

/**
 * Thrown by `getRuntime` and `RuntimeContext.get` when no parent
 * component provided a runtime. It is thrown synchronously (these are Svelte
 * context lookups, not Effects), and its `message` says which context was
 * missing.
 */
export class RuntimeNotFoundError extends Schema.TaggedError<RuntimeNotFoundError>()(
  "RuntimeNotFoundError",
  { message: Schema.String },
) {}

/**
 * The runtime of the shared context, typed as providing the services `R` the
 * caller is about to run against it: what a hook reads when it is given no
 * `runtime` option.
 *
 * The shared context does not record which services its runtime provides, so
 * `R` is the caller's claim, exactly as the `T` of Svelte's `getContext<T>` is:
 * nothing checks it here. Users must ensure the runtime they pass to
 * `provideRuntime` provides every service the Effects they run need; an
 * Effect that asks for a missing one dies with Effect's "Service not found"
 * defect. A context made by `createRuntimeContext` is checked instead.
 *
 * Throws {@link RuntimeNotFoundError} when no parent component called
 * `provideRuntime`.
 */
export function ambientRuntime<R>(): RuntimeLike<R> {
  if (!hasContext(runtimeContextKey)) {
    throw new RuntimeNotFoundError({
      message:
        "effect-svelte: No Effect runtime found in context. " +
        "Make sure you have called provideRuntime() in a parent component.",
    });
  }
  return getContext<RuntimeLike<R>>(runtimeContextKey);
}
