/**
 * Svelte 5 runes binding for Effect's reactivity atoms
 * (`effect/reactivity`).
 *
 * Effect ships first-party atom bindings for React, Solid and Vue but none for
 * Svelte. This module is that binding, kept small so an official one could
 * replace it: the registry, the caching, the request de-duplication
 * and the keyed invalidation all live in Effect; this module only wires a
 * registry subscription to Svelte's dependency tracker. Consumers reach the
 * registry through {@link makeAtomRegistry} / {@link provideAtomRegistry} /
 * {@link invalidateAtomKeys} rather than `AtomRegistry` directly, so the
 * implementation behind them can change without touching call sites.
 *
 * The seam is `createSubscriber` (`svelte/reactivity`) rather than a `$state`
 * mirror: it starts the registry subscription lazily when a rune effect first
 * reads the value and tears it down when the last reader goes away, which is
 * exactly the atom registry's own mount/dispose lifecycle.
 *
 * @module
 */

import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import {
  AsyncResult,
  Atom,
  AtomRef,
  AtomRegistry as Registry,
  Hydration,
  Reactivity,
} from "effect/reactivity";
import { getContext, hydratable, setContext } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import { resultToPromise } from "./internal/await.js";

/**
 * The store behind every atom a component reads: it evaluates each atom once,
 * keeps its value, tracks who depends on it and disposes nodes nothing is
 * mounted on.
 */
export type AtomRegistry = Registry.AtomRegistry;

/** Options for {@link makeAtomRegistry}. */
export interface MakeAtomRegistryOptions {
  /**
   * How long (in milliseconds) an atom nothing is subscribed to survives before
   * the registry disposes it. A short TTL lets a remount (navigating away and
   * straight back, a section re-created during hydration) re-read the cache
   * instead of re-fetching. Defaults to Effect's own default (dispose at once).
   */
  readonly defaultIdleTTL?: number;
  /** Initial atom values, e.g. dehydrated server state. */
  readonly initialValues?: Iterable<readonly [Atom.Atom<any>, any]>;
}

/**
 * Raised when an atom registry is reached where none can exist: the implicit
 * browser registry during SSR, or a registry whose `Reactivity` service has not
 * resolved.
 */
export class AtomRegistryUnavailable extends Schema.TaggedError<AtomRegistryUnavailable>()(
  "AtomRegistryUnavailable",
  { message: Schema.String },
) {}

/**
 * Build a new atom registry.
 *
 * @example
 * ```ts
 * import { makeAtomRegistry } from "@thomasfosterau/effect-svelte";
 *
 * // Keep a query's value for 30s after its last reader unmounts.
 * const registry = makeAtomRegistry({ defaultIdleTTL: 30_000 });
 * ```
 */
export const makeAtomRegistry = (options: MakeAtomRegistryOptions = {}): AtomRegistry =>
  Registry.make(options);

const isBrowser = (): boolean => !P.isUndefined(globalThis.window);

/** The implicit browser registry, once built. `None` is "not created yet". */
let browserRegistry: Option.Option<AtomRegistry> = Option.none();

/**
 * The implicit browser registry, created on first use with Effect's default
 * options. Throws {@link AtomRegistryUnavailable} on the server: a registry is
 * browser state, and silently building one per SSR request would issue fetches
 * whose values are discarded.
 */
const defaultAtomRegistry = (): AtomRegistry => {
  if (!isBrowser()) {
    throw new AtomRegistryUnavailable({
      message:
        "effect-svelte: the default atom registry is browser-only — atoms are not evaluated " +
        "during SSR. Pass a registry explicitly, or provideAtomRegistry() one.",
    });
  }
  const made = Option.getOrElse(browserRegistry, () => makeAtomRegistry());
  browserRegistry = Option.some(made);
  return made;
};

/** @internal The `mount` context key {@link provideAtomRegistry} sets. */
export const atomRegistryContextKey = Symbol("@thomasfosterau/effect-svelte/atom-registry");
const getContextRegistry = (): AtomRegistry => getContext(atomRegistryContextKey);
const setContextRegistry = (registry: AtomRegistry): void => {
  setContext(atomRegistryContextKey, registry);
};

/**
 * Make `registry` the one every atom hook below this component reads from.
 *
 * Optional: without it, the hooks share one implicit browser registry. Provide
 * one to configure it (e.g. `defaultIdleTTL`) — typically once, in the root
 * layout. In the browser the provided registry also becomes the implicit one,
 * so {@link invalidateAtomKeys} called from non-component code reaches it.
 * Must be called during component initialisation.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   // src/routes/+layout.svelte
 *   import { makeAtomRegistry, provideAtomRegistry } from "@thomasfosterau/effect-svelte";
 *
 *   provideAtomRegistry(makeAtomRegistry({ defaultIdleTTL: 30_000 }));
 * </script>
 * ```
 */
export const provideAtomRegistry = (registry: AtomRegistry = makeAtomRegistry()): AtomRegistry => {
  setContextRegistry(registry);
  // In the browser it also becomes the implicit registry, so a mutation calling
  // `invalidateAtomKeys(keys)` outside any component reaches the readers of this
  // registry instead of silently invalidating an empty one. Never on the server,
  // where module state would leak between requests.
  if (isBrowser()) browserRegistry = Option.some(registry);
  return registry;
};

/**
 * The registry the atom hooks of this component read from: the nearest
 * {@link provideAtomRegistry}, else the implicit browser registry. Must be
 * called during component initialisation; throws on the server when no registry
 * was provided.
 */
export const getAtomRegistry = (): AtomRegistry =>
  // Outside component initialisation Svelte's `getContext` throws; fall back
  // to the implicit registry so non-component callers behave consistently.
  // `defaultAtomRegistry` throwing `AtomRegistryUnavailable` (on the server)
  // propagates.
  Result.getOrUndefined(Result.try(getContextRegistry)) ?? defaultAtomRegistry();

/** Options shared by the atom hooks. */
export interface UseAtomOptions {
  /** Read from this registry instead of the ambient one ({@link getAtomRegistry}). */
  readonly registry?: AtomRegistry;
  /**
   * What to do with the atom during SSR. Default `"serializable"`: with a
   * registry in scope ({@link provideAtomRegistry} or `registry`), atoms marked
   * with `Atom.serializable` are evaluated on the server (honouring
   * `Atom.withServerValue`) and carried to the browser by
   * {@link AtomHydration.boundary}; every other atom keeps the server fallback
   * (`AsyncResult.initial(true)` from `useAtomResult`, a one-shot evaluation
   * from `useAtom`). `"always"` evaluates any atom on the server (only
   * serializable ones are dehydrated); `"never"` keeps the fallbacks for all
   * atoms. Without a registry in scope the fallbacks apply regardless.
   */
  readonly ssr?: "never" | "serializable" | "always";
}

/** The reactive view {@link useAtom} returns for a read-only atom. */
export interface UseAtomReturn<A> {
  /** The atom's current value, re-read whenever the registry notifies. */
  readonly current: A;
}

/** The reactive view {@link useAtom} returns for a writable atom. */
export interface UseWritableAtomReturn<R, W> extends UseAtomReturn<R> {
  /** Write to the atom (`registry.set`). */
  readonly set: (value: W) => void;
}

/**
 * Subscribe to `atom` in `registry`, notifying Svelte on a microtask.
 *
 * The notification is deferred, never delivered inline: `subscribe` mounts the
 * atom and `get` evaluates it, and both can notify *synchronously* — while
 * Svelte is still computing the derived that called them. `update()` bumps a
 * signal, so delivering it there throws `state_unsafe_mutation`. Deferring costs
 * nothing: a notification that lands during the read is already reflected in the
 * value the read returns, and one that lands later re-runs the getter next tick.
 */
const subscription = <A>(registry: AtomRegistry, atom: Atom.Atom<A>) => ({
  atom,
  subscribe: createSubscriber((update) => registry.subscribe(atom, () => queueMicrotask(update))),
});

/**
 * Read (and, for a writable atom, write) any atom reactively.
 *
 * `atom` is a **thunk**: when the atom's identity depends on `$state` (a family
 * keyed on an id, a query keyed on its request), the hook tracks those reads and
 * re-subscribes to the new atom.
 *
 * On the server there is no shared registry: unless one was provided, the atom
 * is evaluated once in a throwaway registry, which suits plain value atoms. Read
 * effectful atoms with {@link useAtomResult}, which skips the server entirely.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { Atom } from "effect/reactivity";
 *   import { useAtom } from "@thomasfosterau/effect-svelte";
 *
 *   const countAtom = Atom.make(0);
 *   const count = useAtom(() => countAtom);
 * </script>
 *
 * <button onclick={() => count.set(count.current + 1)}>{count.current}</button>
 * ```
 */
export function useAtom<R, W>(
  atom: () => Atom.Writable<R, W>,
  options?: UseAtomOptions,
): UseWritableAtomReturn<R, W>;
/** Read a read-only atom reactively; the returned handle has `current` but no `set`. */
export function useAtom<A>(atom: () => Atom.Atom<A>, options?: UseAtomOptions): UseAtomReturn<A>;
export function useAtom<R, W>(
  atom: () => Atom.Atom<R> | Atom.Writable<R, W>,
  options: UseAtomOptions = {},
): UseWritableAtomReturn<R, W> {
  if (!isBrowser()) return serverUseAtom(atom, options);
  const resolved = resolveRegistry(options);
  if (Option.isNone(resolved)) {
    // Unreachable on the browser (the implicit registry always resolves), kept
    // so the throwaway path stays total.
    return serverUseAtom(atom, options);
  }
  return useAtomBrowser(atom, resolved.value);
}

const useAtomBrowser = <R, W>(
  atom: () => Atom.Atom<R> | Atom.Writable<R, W>,
  registry: AtomRegistry,
): UseWritableAtomReturn<R, W> => {
  const view = $derived(subscription(registry, atom()));
  return {
    get current() {
      view.subscribe();
      return registry.get(view.atom);
    },
    set: (value) => {
      const target = view.atom;
      if (!Atom.isWritable<R, W>(target)) {
        throw new TypeError("effect-svelte: useAtom(...).set called on a read-only atom");
      }
      registry.set(target, value);
    },
  };
};

/**
 * The server half of {@link useAtom}: with a request registry in scope and
 * `ssr` permitting the atom, read it there (via `Atom.getServerValue`, so
 * `Atom.withServerValue` overrides apply) so it can be dehydrated by
 * {@link AtomHydration.boundary}; otherwise evaluate once in a throwaway
 * registry, as before.
 */
const serverUseAtom = <R, W>(
  atom: () => Atom.Atom<R> | Atom.Writable<R, W>,
  options: UseAtomOptions,
): UseWritableAtomReturn<R, W> => {
  const ssr = options.ssr ?? "serializable";
  const resolved = resolveRegistry(options);
  const registry =
    Option.isSome(resolved) && ssr !== "never" ? resolved : Option.none<AtomRegistry>();
  return {
    get current() {
      const target = atom();
      if (Option.isSome(registry) && (ssr === "always" || Atom.isSerializable(target))) {
        return Atom.getServerValue(registry.value)(target);
      }
      const scratch = makeAtomRegistry();
      const value = Result.try(() => scratch.get(target));
      scratch.dispose();
      if (Result.isFailure(value)) throw value.failure;
      return value.success;
    },
    set: () => {
      throw new AtomRegistryUnavailable({
        message: "effect-svelte: useAtom(...).set has no registry to write to during SSR",
      });
    },
  };
};

/**
 * The server half of {@link useAtomResult}: with a request registry in scope
 * and `ssr` permitting the atom, read it there (via `Atom.getServerValue`, so
 * `Atom.withServerValue` overrides apply) so the value renders into the SSR
 * HTML and can be dehydrated by {@link AtomHydration.boundary}. Otherwise keep
 * the loading state without touching any registry.
 */
const serverUseAtomResult = <A, E>(
  atom: () => Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  options: UseAtomOptions,
): UseAtomReturn<AsyncResult.AsyncResult<A, E>> => {
  const ssr = options.ssr ?? "serializable";
  const resolved = resolveRegistry(options);
  const registry =
    Option.isSome(resolved) && ssr !== "never" ? resolved : Option.none<AtomRegistry>();
  return {
    get current() {
      if (Option.isNone(registry)) return AsyncResult.initial<A, E>(true);
      const target = atom();
      if (ssr === "serializable" && !Atom.isSerializable(target)) {
        return AsyncResult.initial<A, E>(true);
      }
      return Atom.getServerValue(registry.value)(target);
    },
  };
};

/**
 * Read an atom's `AsyncResult` reactively — the common case for query atoms
 * (`AtomHttpApi`'s `query`, `Atom.make(effect)`).
 *
 * `atom` is a **thunk**, not a value: a query atom is identified by its request
 * (`AtomHttpApi` memoises on the whole `{ group, endpoint, params, query, … }`
 * key, structurally), so a view whose window or filter is `$state` names a
 * *different* atom as that state changes. Taking a thunk lets the hook track
 * those reads and re-subscribe, while a structurally-identical request keeps
 * resolving to the same atom — and therefore the same cached value.
 *
 * The result carries Effect's stale-while-revalidate semantics: a re-fetch (an
 * {@link invalidateAtomKeys}, a refresh) leaves the previous `Success` in place
 * with `waiting: true` rather than dropping back to `Initial`, so a template can
 * keep the list on screen and merely dim it.
 *
 * Safe during SSR by default: on the server without a registry in scope it
 * returns `AsyncResult.initial(true)` without touching any registry, so a
 * template renders its loading state and no request whose value would be
 * discarded is issued. With a per-request registry ({@link provideAtomRegistry})
 * and the default `ssr: "serializable"`, an `Atom.serializable` atom is
 * evaluated on the server and its value renders into the HTML; pair with
 * {@link AtomHydration.boundary} to carry it to the browser.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { AsyncResult, useAtomResult } from "@thomasfosterau/effect-svelte";
 *   import { commentsAtom } from "#lib/api/atoms";
 *
 *   let { postId } = $props();
 *   const comments = useAtomResult(() => commentsAtom(postId));
 * </script>
 *
 * {#if AsyncResult.isSuccess(comments.current)}
 *   <ul class:dimmed={comments.current.waiting}>
 *     {#each comments.current.value as comment (comment.id)}<li>{comment.body}</li>{/each}
 *   </ul>
 * {:else if AsyncResult.isFailure(comments.current)}
 *   <p>Couldn't load comments.</p>
 * {:else}
 *   <p>Loading…</p>
 * {/if}
 * ```
 */
export function useAtomResult<A, E>(
  atom: () => Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  options: UseAtomOptions = {},
): UseAtomReturn<AsyncResult.AsyncResult<A, E>> {
  if (!isBrowser()) return serverUseAtomResult(atom, options);
  const registry = getOrThrow(resolveRegistry(options));
  // Re-derived when the thunk's own reactive dependencies change, so a new
  // request builds a new subscription against the new atom.
  const view = $derived(subscription(registry, atom()));

  return {
    get current() {
      // Subscribe *before* reading: `subscribe()` registers this read with
      // Svelte's tracker and mounts the atom in the registry, so the value
      // `get` returns is one the registry will keep up to date.
      view.subscribe();
      return registry.get(view.atom);
    },
  };
}

/** The explicit registry, else the ambient one, else `None` (server, nothing provided). */
const resolveRegistry = (options: UseAtomOptions): Option.Option<AtomRegistry> => {
  if (options.registry !== undefined) return Option.some(options.registry);
  const attempt = Result.try(getAtomRegistry);
  if (Result.isSuccess(attempt)) return Option.some(attempt.success);
  if (attempt.failure instanceof AtomRegistryUnavailable) return Option.none();
  throw attempt.failure;
};

const getOrThrow = (registry: Option.Option<AtomRegistry>): AtomRegistry =>
  Option.getOrElse(registry, () => defaultAtomRegistry());

/**
 * A registry's `Reactivity` service, as an atom.
 *
 * Built exactly as `Atom.runtime`'s own internal reactivity atom is —
 * `Reactivity.layer` through the runtime factory's memo map — so this resolves
 * to the *same* instance the query atoms register their invalidation handlers
 * against (`Atom.withReactivity`, which `AtomHttpApi`'s `query` applies when
 * given `reactivityKeys`). Building `Reactivity.layer` any other way would yield
 * a second, unrelated instance whose invalidations nothing is listening to.
 */
const reactivityAtom = Atom.keepAlive(
  Atom.make((get) =>
    Effect.contextWith((services: Context.Context<Scope.Scope>) =>
      Layer.buildWithMemoMap(
        Reactivity.layer,
        get(Atom.runtime.memoMap),
        Context.get(services, Scope.Scope),
      ),
    ).pipe(Effect.map(Context.get(Reactivity.Reactivity))),
  ),
);

/**
 * Invalidate reactivity keys, re-running every mounted atom registered against
 * them (`Atom.withReactivity(keys)`, or `AtomHttpApi` queries given
 * `reactivityKeys`).
 *
 * A mutation says *what changed* instead of each reader wiring its own re-fetch
 * trigger, and every reader of those keys — including ones in other components
 * — re-fetches. Invalidating keys nothing is mounted against is a no-op, so a
 * mutation may name its keys unconditionally. Callable from anywhere (event
 * handlers, mutation callbacks); pass `registry` when the readers use one given
 * to {@link provideAtomRegistry}.
 *
 * @example
 * ```ts
 * import { invalidateAtomKeys } from "@thomasfosterau/effect-svelte";
 *
 * await addComment(postId, body);
 * invalidateAtomKeys(["comments", postId]);
 * ```
 */
export const invalidateAtomKeys = (
  keys: ReadonlyArray<unknown> | Readonly<Record<string, ReadonlyArray<unknown>>>,
  registry: AtomRegistry = defaultAtomRegistry(),
): void => {
  // `reactivityAtom` builds a synchronous layer, so the registry always has it
  // resolved once read. Anything else is a bug in the wiring, not a case to
  // swallow.
  const result = registry.get(reactivityAtom);
  if (!AsyncResult.isSuccess(result)) {
    throw new AtomRegistryUnavailable({
      message: "effect-svelte: the registry's Reactivity atom has not resolved",
    });
  }
  result.value.invalidateUnsafe(keys);
};

/** Options for {@link useAtomSet}. */
export interface UseAtomSetOptions extends UseAtomOptions {
  /**
   * How the returned setter reports the outcome. `"value"` (default) writes and
   * returns nothing. `"promise"` / `"promiseExit"` are for `AsyncResult` atoms
   * (e.g. `Atom.fn`): the setter writes, then resolves with the atom's next
   * settled result — the `Success` value (rejecting on failure), or the full
   * `Exit`. Like upstream, the observed result is the atom's *next* settled one,
   * not one correlated with that write, so serialize overlapping writes when each
   * caller needs its own result.
   */
  readonly mode?: "value" | "promise" | "promiseExit";
}

/** Wait for an `AsyncResult` atom's next settled (non-initial, non-waiting) result. */
const nextSettledExit = <A, E>(
  registry: AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): Promise<Exit.Exit<AsyncResult.Success<A, E>, AsyncResult.Failure<A, E>>> =>
  new Promise((resolve) => {
    const observe = (result: AsyncResult.AsyncResult<A, E>): boolean => {
      if (AsyncResult.isSuccess(result)) {
        resolve(Exit.succeed(result));
        return true;
      }
      if (AsyncResult.isFailure(result)) {
        resolve(Exit.fail(result));
        return true;
      }
      return false;
    };
    if (observe(registry.get(atom))) return;
    const unsubscribe = registry.subscribe(atom, (next) => {
      if (observe(next)) unsubscribe();
    });
  });

/**
 * Mount a writable atom for the component's lifetime and return a setter for it,
 * without subscribing to its value — the parity counterpart of
 * `@effect/atom-react`'s `useAtomSet`.
 *
 * In `"value"` mode the setter accepts a write value or an updater function. In
 * `"promise"` / `"promiseExit"` modes (for `AsyncResult` atoms such as
 * `Atom.fn`) it returns a promise of the atom's next settled result.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useAtomSet } from "@thomasfosterau/effect-svelte";
 *
 *   const save = useAtomSet(savePostFn, { mode: "promiseExit" });
 * </script>
 *
 * <button onclick={async () => console.log(await save({ title }))}>Save</button>
 * ```
 */
export function useAtomSet<R, W>(
  atom: Atom.Writable<R, W>,
  options?: UseAtomSetOptions & { readonly mode?: "value" },
): (value: W | ((value: R) => W)) => void;
export function useAtomSet<A, E, W>(
  atom: Atom.Writable<AsyncResult.AsyncResult<A, E>, W>,
  options: UseAtomSetOptions & { readonly mode: "promise" },
): (value: W) => Promise<AsyncResult.Success<A, E>>;
export function useAtomSet<A, E, W>(
  atom: Atom.Writable<AsyncResult.AsyncResult<A, E>, W>,
  options: UseAtomSetOptions & { readonly mode: "promiseExit" },
): (value: W) => Promise<Exit.Exit<AsyncResult.Success<A, E>, AsyncResult.Failure<A, E>>>;
export function useAtomSet<R, W>(
  atom: Atom.Writable<R, W>,
  options: UseAtomSetOptions = {},
  // oxlint-disable-next-line effect/no-unknown-returns -- the overloads give callers the precise setter type; this implementation signature is the union of all three modes
): (value: W | ((value: R) => W)) => void | Promise<unknown> {
  const resolved = resolveRegistry(options);
  if (!isBrowser() || Option.isNone(resolved)) {
    return () => {
      throw new AtomRegistryUnavailable({
        message: "effect-svelte: useAtomSet(...) has no registry to write to during SSR",
      });
    };
  }
  const registry = resolved.value;
  $effect(() => registry.mount(atom));
  const mode = options.mode ?? "value";
  // oxlint-disable-next-line effect/no-unknown-returns -- same union as the implementation signature above; the overloads narrow it for callers
  return (value: W | ((value: R) => W)): void | Promise<unknown> => {
    if (mode === "value") {
      if (P.isFunction(value)) {
        registry.update(atom, value);
      } else {
        registry.set(atom, value);
      }
      return undefined;
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion, effect/casting-awareness, effect/require-safety-comment-for-type-assertion -- SAFETY: the promise/promiseExit overloads only accept `Writable<AsyncResult<A, E>, W>`, so a non-function write here is a plain `W`
    registry.set(atom, value as W);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion, effect/casting-awareness, effect/require-safety-comment-for-type-assertion -- SAFETY: the promise/promiseExit overloads only accept `Writable<AsyncResult<A, E>, W>`, so R is an AsyncResult on this path
    const resultAtom = atom as Atom.Atom<AsyncResult.AsyncResult<unknown, unknown>>;
    const settled = nextSettledExit(registry, resultAtom);
    return mode === "promise"
      ? settled.then((exit) =>
          Exit.isSuccess(exit)
            ? Promise.resolve(exit.value)
            : Promise.reject(Cause.squash(exit.cause)),
        )
      : settled;
  };
}

/**
 * Mount an atom for the component's lifetime and return a callback that
 * refreshes it in the registry — `@effect/atom-react`'s `useAtomRefresh`.
 */
export const useAtomRefresh = <A>(
  atom: Atom.Atom<A>,
  options: UseAtomOptions = {},
): (() => void) => {
  const resolved = resolveRegistry(options);
  if (!isBrowser() || Option.isNone(resolved)) {
    return () => {
      throw new AtomRegistryUnavailable({
        message: "effect-svelte: useAtomRefresh(...) has no registry during SSR",
      });
    };
  }
  const registry = resolved.value;
  $effect(() => registry.mount(atom));
  return () => registry.refresh(atom);
};

/**
 * Keep an atom mounted in the registry for the component's lifetime, without
 * reading, writing or refreshing it — `@effect/atom-react`'s `useAtomMount`.
 * The mount is released when the component unmounts.
 */
export const useAtomMount = <A>(atom: Atom.Atom<A>, options: UseAtomOptions = {}): void => {
  const resolved = resolveRegistry(options);
  if (!isBrowser() || Option.isNone(resolved)) return;
  const registry = resolved.value;
  $effect(() => registry.mount(atom));
};

/** Options for {@link useAtomSubscribe}. */
export interface UseAtomSubscribeOptions extends UseAtomOptions {
  /** Also call the subscriber with the atom's current value when subscribing. */
  readonly immediate?: boolean;
}

/**
 * Subscribe a callback to an atom for the component's lifetime, without reading
 * the value during render — `@effect/atom-react`'s `useAtomSubscribe`.
 */
export const useAtomSubscribe = <A>(
  atom: Atom.Atom<A>,
  f: (value: A) => void,
  options: UseAtomSubscribeOptions = {},
): void => {
  const resolved = resolveRegistry(options);
  if (!isBrowser() || Option.isNone(resolved)) return;
  const registry = resolved.value;
  $effect(() =>
    registry.subscribe(
      atom,
      f,
      options.immediate === undefined ? undefined : { immediate: options.immediate },
    ),
  );
};

/** Follow an atom's `initialValueTarget` chain to the node that stores initial values. */
const initialValueTarget = (atom: Atom.Atom<any>): Atom.Atom<any> =>
  atom.initialValueTarget === undefined ? atom : initialValueTarget(atom.initialValueTarget);

/**
 * Seed initial values into the registry — `@effect/atom-react`'s
 * `useAtomInitialValues`. Each atom is initialized at most once per registry:
 * an atom that already has a node keeps its current value.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useAtomInitialValues } from "@thomasfosterau/effect-svelte";
 *
 *   useAtomInitialValues([[sessionAtom, sessionFromLocals]]);
 * </script>
 * ```
 */
export const useAtomInitialValues = (
  initialValues: Iterable<readonly [Atom.Atom<any>, any]>,
  options: UseAtomOptions = {},
): void => {
  const registry = getOrThrow(resolveRegistry(options));
  Arr.forEach(Arr.fromIterable(initialValues), ([atom, value]) => {
    const target = initialValueTarget(atom);
    if (registry.getNodes().has(target)) return;
    registry.ensureNode(target).setInitialValue(value);
  });
};

/** The reactive view {@link useAtomRef} returns for a read-only ref. */
export interface UseAtomRefReturn<A> {
  /** The ref's current value, re-read whenever the ref notifies. `bind:value`-able. */
  readonly current: A;
}

/** The reactive view {@link useAtomRef} returns for a writable ref. */
export interface UseWritableAtomRefReturn<A> {
  /** The ref's current value; assignable, so `bind:value={handle.current}` writes through. */
  current: A;
  /** Replace the ref's value (`ref.set`). */
  readonly set: (value: A) => void;
}

/** Subscribe to an `AtomRef` through `createSubscriber`, like {@link subscription}. */
const refSubscription = <A>(ref: AtomRef.ReadonlyRef<A>) => ({
  subscribe: createSubscriber((update) => ref.subscribe(() => queueMicrotask(update))),
});

/**
 * Read an `AtomRef` reactively — `@effect/atom-react`'s `useAtomRef`, returning
 * a getter-based handle instead of a snapshot: `handle.current` re-reads on every
 * notification (and is `bind:value`-able for a writable ref), `handle.set`
 * replaces the value.
 *
 * @example
 * ```svelte
 * <input bind:value={doc.current.title} />
 * ```
 */
export function useAtomRef<A>(ref: AtomRef.AtomRef<A>): UseWritableAtomRefReturn<A>;
export function useAtomRef<A>(ref: AtomRef.ReadonlyRef<A>): UseAtomRefReturn<A>;
export function useAtomRef<A>(
  ref: AtomRef.ReadonlyRef<A>,
): UseAtomRefReturn<A> | UseWritableAtomRefReturn<A> {
  if (!isBrowser()) {
    return {
      get current() {
        return ref.value;
      },
    };
  }
  const view = $derived(refSubscription(ref));
  if ("set" in ref && P.isFunction(ref.set)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion, effect/casting-awareness, effect/require-safety-comment-for-type-assertion -- SAFETY: the presence of a callable `set` is exactly `AtomRef.AtomRef`'s shape; the writable overload passes one
    const writable = ref as AtomRef.AtomRef<A>;
    return {
      get current() {
        view.subscribe();
        return ref.value;
      },
      set current(value: A) {
        writable.set(value);
      },
      set: (value: A) => {
        writable.set(value);
      },
    };
  }
  return {
    get current() {
      view.subscribe();
      return ref.value;
    },
  };
}

/**
 * A reactive handle for one property of an object-shaped `AtomRef` —
 * `@effect/atom-react`'s `useAtomRefProp`. The prop ref is memoised on the
 * `[ref, prop]` pair.
 */
export const useAtomRefProp = <A, K extends keyof A>(
  ref: AtomRef.AtomRef<A>,
  prop: K,
): UseWritableAtomRefReturn<A[K]> => useAtomRef(ref.prop(prop));

/**
 * The reactive read of one property of an object-shaped `AtomRef` —
 * `@effect/atom-react`'s `useAtomRefPropValue`, as a getter-based handle.
 */
export const useAtomRefPropValue = <A, K extends keyof A>(
  ref: AtomRef.AtomRef<A>,
  prop: K,
): UseWritableAtomRefReturn<A[K]> => useAtomRefProp(ref, prop);

/** The handle {@link useAtomPromise} returns. */
export interface UseAtomPromiseReturn<A, E> {
  /** The underlying atom result (same as {@link useAtomResult}). */
  readonly current: AsyncResult.AsyncResult<A, E>;
  /**
   * A `Promise` reflecting `current`, for `{#await}` / `<svelte:boundary>`:
   * pending while initial, resolved with the (possibly stale) value once
   * settled, rejected on failure. Identity is stable until the result transitions.
   */
  readonly promise: Promise<A>;
}

/**
 * Read an `AsyncResult` atom as a `Promise`, for Svelte 5's native async — the
 * suspense-style read (`@effect/atom-react`'s `useAtomSuspense`) translated to
 * `{await}`: a settled value renders without a pending flash, a pending atom
 * suspends in the boundary's `pending` snippet, a failure lands in `{:catch}`.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useAtomPromise } from "@thomasfosterau/effect-svelte";
 *
 *   const post = useAtomPromise(() => postAtom(postId));
 * </script>
 *
 * <svelte:boundary>
 *   <p>{(await post.promise).title}</p>
 *   {#snippet pending()}<p>Loading…</p>{/snippet}
 * </svelte:boundary>
 * ```
 */
export const useAtomPromise = <A, E>(
  atom: () => Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  options: UseAtomOptions = {},
): UseAtomPromiseReturn<A, E> => {
  const result = useAtomResult(atom, options);
  const promise = $derived(resultToPromise(result.current));
  return {
    get current() {
      return result.current;
    },
    get promise() {
      return promise;
    },
  };
};

/**
 * Raised when a {@link ScopedAtom}'s `use()` runs outside its `provide()`.
 */
export class ScopedAtomUnavailable extends Schema.TaggedError<ScopedAtomUnavailable>()(
  "ScopedAtomUnavailable",
  { message: Schema.String },
) {}

/**
 * An atom instance owned by a component subtree, provided through Svelte context
 * — `@effect/atom-react`'s `ScopedAtom` translated to `provide` / `use` (there
 * is no Provider component in Svelte; call `provide` in the subtree's root
 * component and `use` in any descendant).
 */
export interface ScopedAtom<A extends Atom.Atom<any>, Input = never> {
  /** The atom instance of the nearest ancestor's `provide`. During component init. */
  readonly use: () => A;
  /** Create the atom and provide it to this component's subtree. During component init. */
  readonly provide: [Input] extends [never] ? () => A : (input: Input) => A;
}

/**
 * Create a scoped atom: one instance per providing component subtree.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { ScopedAtom } from "@thomasfosterau/effect-svelte";
 *   import { Atom } from "effect/reactivity";
 *
 *   const Counter = ScopedAtom.make(() => Atom.make(0));
 *   Counter.provide(); // in the subtree's root component
 * </script>
 * ```
 */
export const ScopedAtom = {
  make: <A extends Atom.Atom<any>, Input = never>(f: (input: Input) => A): ScopedAtom<A, Input> => {
    const key = Symbol("@thomasfosterau/effect-svelte/scoped-atom");
    const provide = (input?: Input): A => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, effect/casting-awareness, effect/require-safety-comment-for-type-assertion -- SAFETY: with `Input = never` the factory is a zero-arg lambda (assignable to `(input: never) => A`) and ignores the argument; otherwise `provide` requires the input
      const atom = P.isUndefined(input) ? (f as () => A)() : f(input);
      setContext(key, atom);
      return atom;
    };
    return {
      use: () => {
        const attempt = Result.try(() => getContext<A>(key));
        if (Result.isFailure(attempt)) throw attempt.failure;
        // `getContext` returns `undefined` for a key no ancestor set.
        if (P.isUndefined(attempt.success)) {
          throw new ScopedAtomUnavailable({
            message:
              "effect-svelte: ScopedAtom.use() called with no ancestor provide() — call provide() in the subtree's root component",
          });
        }
        return attempt.success;
      },
      provide,
    };
  },
};

/**
 * The `hydratable` key the atom dehydration payload is stored under. Prefixed
 * per Svelte's library-author convention.
 */
const atomHydrationKey = "effect-svelte/atoms";

/**
 * What crosses the wire: the dehydrated registry state. On the server it is a
 * promise (resolved after the render pass, so pending atoms stream through it
 * with `encodeInitialAs: "promise"`); during hydration the browser receives the
 * same promise revived from the page, outside hydration the fallback is an
 * empty array.
 */
type AtomHydrationPayload =
  | ReadonlyArray<Hydration.DehydratedAtomValue>
  | Promise<ReadonlyArray<Hydration.DehydratedAtomValue>>;

/** Options for {@link AtomHydration.boundary}. */
export interface AtomHydrationBoundaryOptions {
  /**
   * How `Hydration.dehydrate` encodes atoms still in `AsyncResult.Initial` at
   * the end of the server render. `"promise"` (recommended) streams them: the
   * browser receives a promise that resolves when the atom settles, without a
   * refetch. Default `"ignore"`.
   */
  readonly encodeInitialAs?: "ignore" | "promise" | "value-only";
}

/**
 * Carries a server-rendered registry's serializable atoms to the browser.
 *
 * Call `boundary` once in a root component, right after
 * {@link provideAtomRegistry}, with the same (per-request, on the server)
 * registry the hooks read from:
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   // +layout.svelte — on the server this runs per request, so the registry
 *   // is request-scoped; in the browser it is the app-wide implicit registry.
 *   import { AtomHydration, makeAtomRegistry, provideAtomRegistry } from "@thomasfosterau/effect-svelte";
 *
 *   const registry = provideAtomRegistry(makeAtomRegistry());
 *   AtomHydration.boundary(registry, { encodeInitialAs: "promise" });
 * </script>
 * ```
 *
 * Server: after the render pass, `Hydration.dehydrate(registry, options)` is
 * serialised into the SSR `head` through Svelte's `hydratable("effect-svelte/atoms", …)`.
 * Browser: the same key is read during hydration and `Hydration.hydrate`
 * preloads the values into `registry` before the first atom read, so an
 * `Atom.serializable` atom with `skipInitialRun` keeps its server value
 * instead of re-running its effect.
 */
export const AtomHydration = {
  boundary: (registry: AtomRegistry, options: AtomHydrationBoundaryOptions = {}): void => {
    if (isBrowser()) {
      const payload = hydratable(atomHydrationKey, (): AtomHydrationPayload => []);
      if (payload instanceof Promise) {
        void payload.then((values) => Hydration.hydrate(registry, values));
      } else {
        Hydration.hydrate(registry, payload);
      }
      return;
    }
    void hydratable(
      atomHydrationKey,
      (): AtomHydrationPayload =>
        new Promise((resolve) => {
          // Dehydrate after the render pass: every atom read during SSR has
          // mounted in the request registry by the time this microtask runs, and
          // atoms still pending stream through the promise placeholder.
          queueMicrotask(() => {
            resolve(Hydration.toValues(Hydration.dehydrate(registry, options)));
          });
        }),
    );
  },
};
