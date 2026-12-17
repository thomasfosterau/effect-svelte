/**
 * Effect v4 bindings for Svelte 5 runes: runtime context, hooks that expose an
 * `AsyncResult` via `.current`, atom bindings, and Svelte store interop.
 */

// Layer 0: Runtime Context
export {
  provideRuntime,
  getRuntime,
  createRuntimeContext,
  RuntimeNotFoundError,
} from "./context.svelte.js";
export type { RuntimeLike, RuntimeContext } from "./context.svelte.js";
export { defaultSvelteRuntime } from "./runtime.js";

// Layer 1: Scope Primitive
export { useScope, useScopeCallback, type ScopeRef } from "./scope.svelte.js";

// Layer 2: Core Runners
export { useEffect, type UseEffectOptions, type UseEffectReturn } from "./effect.svelte.js";
export { useStream, type UseStreamOptions, type UseStreamReturn } from "./stream.svelte.js";
export {
  useLiveStream,
  type UseLiveStreamOptions,
  type UseLiveStreamReturn,
} from "./live-stream.svelte.js";

// Layer 3: Convenience Hooks
export { useDerived, type UseDerivedOptions, type UseDerivedReturn } from "./derived.svelte.js";
export {
  invalidateQuery,
  useInfiniteQuery,
  useQuery,
  type UseInfiniteQueryOptions,
  type UseInfiniteQueryReturn,
  type UseQueryOptions,
  type UseQueryReturn,
} from "./query.svelte.js";
export {
  useMutation,
  type UseMutationOptions,
  type UseMutationReturn,
  type MutationCallbacks,
} from "./mutation.svelte.js";
export {
  useQueryPromise,
  EffectCauseRejection,
  matchRejection,
  type UseQueryPromiseOptions,
  type UseQueryPromiseReturn,
} from "./await.svelte.js";
export {
  useSubscriptionRef,
  usePubSub,
  type UseSubscriptionRefOptions,
  type UsePubSubOptions,
  type UseSubscriptionRefReturn,
  type UsePubSubReturn,
} from "./subscription.svelte.js";
export {
  useWritableRef,
  type UseWritableRefOptions,
  type UseWritableRefReturn,
} from "./writable-ref.svelte.js";

// Layer 4: Effect Reactivity Integration (effect/reactivity)
export {
  useReactiveQuery,
  useReactiveStream,
  useReactiveMutation,
  useInvalidateKeys,
  type UseReactiveOptions,
  type UseReactiveQueryReturn,
  type UseReactiveStreamReturn,
  type UseReactiveMutationReturn,
} from "./reactivity.svelte.js";

// Layer 5: Atom binding (effect/reactivity atoms) and search
export {
  useAtom,
  useAtomResult,
  useAtomSet,
  useAtomRefresh,
  useAtomMount,
  useAtomSubscribe,
  useAtomInitialValues,
  useAtomRef,
  useAtomRefProp,
  useAtomRefPropValue,
  useAtomPromise,
  invalidateAtomKeys,
  makeAtomRegistry,
  provideAtomRegistry,
  getAtomRegistry,
  AtomRegistryUnavailable,
  AtomHydration,
  ScopedAtom,
  ScopedAtomUnavailable,
  type AtomRegistry,
  type MakeAtomRegistryOptions,
  type UseAtomOptions,
  type UseAtomReturn,
  type UseWritableAtomReturn,
  type UseAtomSetOptions,
  type UseAtomSubscribeOptions,
  type UseAtomRefReturn,
  type UseWritableAtomRefReturn,
  type UseAtomPromiseReturn,
  type AtomHydrationBoundaryOptions,
} from "./atom.svelte.js";
export {
  useDebouncedSearch,
  type DebouncedSearchState,
  type UseDebouncedSearchOptions,
  type UseDebouncedSearchReturn,
} from "./debounced-search.svelte.js";

// Layer 6: effect/ui component trees inside Svelte components
export {
  effectUi,
  useEffectUi,
  useEffectUiHydrate,
  type EffectUiOptions,
  type ServerRendered,
  type UiRootHandle,
  type UiServices,
  type UseEffectUiHydrateOptions,
  type UseEffectUiHydrateReturn,
  type UseEffectUiOptions,
  type UseEffectUiReturn,
} from "./ui.svelte.js";

// Svelte-to-Effect Direction
export { SignalEmitter, type SignalEmitterOptions } from "./emitter.js";

/**
 * Svelte [store](https://svelte.dev/docs/svelte/stores) interop, both
 * directions. `Store.toStream` turns a Svelte readable store into an Effect
 * `Stream`; the `Store.from*` helpers (`fromStream`, `fromSubscriptionRef`,
 * `fromPubSub`, `fromQueue`, `fromRef`) expose an Effect source as a Svelte
 * readable store.
 *
 * @example
 * ```ts
 * import { Store } from '@thomasfosterau/effect-svelte';
 *
 * const stream = Store.toStream(someStore);
 * const store = Store.fromSubscriptionRef(ref, runtime);
 * ```
 */
export * as Store from "./Store.js";

/**
 * The native Effect `AsyncResult` type and its combinators
 * (`AsyncResult.match`, `AsyncResult.isSuccess`, `AsyncResult.getOrElse`, ...).
 *
 * Every result-producing hook in this package exposes an
 * `AsyncResult.AsyncResult<A, E>` via its `current` property. Re-exported here
 * so it can be imported alongside the hooks, and so the package stays aligned
 * with the wider Effect ecosystem (the same type the official atom bindings
 * use).
 */
export * as AsyncResult from "effect/reactivity/AsyncResult";
