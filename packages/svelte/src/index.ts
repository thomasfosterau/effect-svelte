/**
 * Effect v4 bindings for Svelte 5 runes: a runtime context, hooks that expose an
 * `AsyncResult` via `.current`, atom bindings, and Svelte store interop.
 *
 * Each module is a namespace here and a subpath of its own, so
 * `Derived.useDerived` is also
 * `import { useDerived } from "@thomasfosterau/effect-svelte/Derived"`.
 */

/** The ambient runtime: provide one to a component tree, or make a typed context. */
export * as Runtime from "./Runtime.js";

/** An Effect `Scope` tied to a component's lifetime. */
export * as ScopeHooks from "./ScopeHooks.svelte.js";

/** Run an Effect for a component. */
export * as EffectHooks from "./EffectHooks.svelte.js";

/** Collect a `Stream` for a component. */
export * as StreamHooks from "./StreamHooks.svelte.js";

/** The latest value of a `Stream`, re-subscribed when the runes it reads change. */
export * as LiveStream from "./LiveStream.svelte.js";

/** An Effect that re-runs when the runes it reads change. */
export * as Derived from "./Derived.svelte.js";

/** Cached, refetchable queries, and paged ones. */
export * as Query from "./Query.svelte.js";

/** Effects run on demand, with lifecycle callbacks. */
export * as Mutation from "./Mutation.svelte.js";

/** A query as a promise, for `{#await}` and `<svelte:boundary>`. */
export * as QueryPromise from "./QueryPromise.svelte.js";

/** Read a `SubscriptionRef` or a `PubSub` as rune state. */
export * as Subscription from "./Subscription.svelte.js";

/** Bind a `SubscriptionRef` two ways. */
export * as WritableRef from "./WritableRef.svelte.js";

/** Queries, streams and mutations keyed through `effect/reactivity`'s `Reactivity`. */
export * as ReactivityHooks from "./ReactivityHooks.svelte.js";

/** Read and write `effect/reactivity` atoms, and the registry they live in. */
export * as AtomHooks from "./AtomHooks.svelte.js";

/** One atom instance per component subtree. */
export * as ScopedAtom from "./ScopedAtom.js";

/** Carry server-rendered atoms to the browser. */
export * as AtomHydration from "./AtomHydration.js";

/** A debounced search over an Effect. */
export * as DebouncedSearch from "./DebouncedSearch.svelte.js";

/** Mount `effect/ui` component trees inside Svelte components. */
export * as EffectUi from "./EffectUi.svelte.js";

/** Turn values pushed from Svelte into an Effect `Stream`. */
export * as SignalEmitter from "./SignalEmitter.js";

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
