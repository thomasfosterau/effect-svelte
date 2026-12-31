/**
 * The shared, keyed cache behind a keyed {@link useQuery} / {@link useInfiniteQuery}
 * (issue #322). Entries live at module level — not per component — so two
 * components using the same `key` share one fetch (de-duplication: a second
 * subscriber joins the in-flight fiber instead of starting another), one
 * result state, and one invalidation.
 *
 * Options and semantics follow `effect/ui`'s `Query` where they translate:
 * `staleTime` (a fresh entry is not refetched on mount), `idleTimeToLive`
 * (an entry with no subscribers is garbage-collected after the idle TTL),
 * `refetchInterval`, and refetch on window focus / reconnect (wired in the
 * hooks, from `document.visibilityState` and `online` events).
 */

import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import { interruptFiber, runFork, type RuntimeLike } from "./run.js";

/** A cache entry: the shared result state plus fetch bookkeeping. */
export class QueryCacheEntry<A, E> {
  /** The shared result; a `$state` field, so every subscriber's mirror tracks it. */
  result = $state<AsyncResult.AsyncResult<A, E>>(AsyncResult.initial<A, E>());
  /** Wall-clock millis of the last successful fetch (`0` = never / stale). Plain field: read untracked (staleness is not reactive). */
  updatedAt = 0;
  subscribers = 0;
  inflight: Option.Option<Fiber.Fiber<unknown>> = Option.none();
  gcTimer: Option.Option<ReturnType<typeof setTimeout>> = Option.none();
  /** The runtime of the last fetch, reused by key-level invalidation. */
  runtime: Option.Option<RuntimeLike<unknown>> = Option.none();
  /** Set by a subscriber: refetches the entry when it is invalidated by key. */
  onInvalidate: Option.Option<() => void> = Option.none();

  get isStale(): boolean {
    return this.updatedAt === 0;
  }
}

/** The live cache entries, by key. Exported for `invalidateQuery`. */
// oxlint-disable-next-line effect/avoid-native-object-helpers, effect/avoid-any, svelte/prefer-svelte-reactivity -- plain Map: only the entries' own $state fields are reactive (module-level $state would break non-DOM imports); the map is keyed per query type
export const entries = new Map<string, QueryCacheEntry<any, any>>();

/** The entry for `key`, creating it on first use. */
export const getOrCreateEntry = <A, E>(key: string): QueryCacheEntry<A, E> => {
  const existing = entries.get(key);
  // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion -- SAFETY: a key is used with one query type; the entry was created by the first caller with its A/E
  if (existing !== undefined) return existing as QueryCacheEntry<A, E>;
  const entry = new QueryCacheEntry<A, E>();
  // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion, effect/avoid-any -- SAFETY: see above; the map is heterogeneous by design
  entries.set(key, entry as QueryCacheEntry<any, any>);
  return entry;
};

/** Whether `entry` is older than `staleTime` (or never fetched). */
export const isStale = (
  entry: QueryCacheEntry<any, any>,
  staleTime: Duration.Duration,
): boolean => {
  if (entry.updatedAt === 0) return true;
  // oxlint-disable-next-line effect/use-clock-service -- staleness is wall-clock bookkeeping of the last fetch, not an Effect read
  return Date.now() - entry.updatedAt >= Duration.toMillis(staleTime);
};

/**
 * Fetch `effect` into `entry`, de-duplicated: if a fetch is already in flight
 * the caller joins it (no second fiber). The fiber's exit settles the shared
 * result, carrying the previous value forward (stale-while-revalidate), and
 * a success records the fetch time. A failure leaves it, so the entry stays as
 * stale as it was and the next mount or focus retries.
 */
export const fetchEntry = <A, E, R>(
  entry: QueryCacheEntry<A, E>,
  runtime: RuntimeLike<R>,
  effect: Effect.Effect<A, E, R>,
): void => {
  if (Option.isSome(entry.inflight)) return;
  // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: RuntimeLike<R> is a Context<R> or ManagedRuntime<R>; stored as unknown to share the entry
  entry.runtime = Option.some(runtime as RuntimeLike<unknown>);
  entry.result = AsyncResult.waiting(entry.result);
  const fiber = runFork(runtime)(
    Effect.gen(function* () {
      const exit = yield* Effect.exit(effect);

      // oxlint-disable-next-line effect/use-clock-service -- see isStale
      const now = Date.now();
      return { exit, now };
    }),
  );
  entry.inflight = Option.some(fiber);
  runFork(runtime)(
    Effect.gen(function* () {
      const settled = yield* Fiber.await(fiber);
      if (Exit.isFailure(settled)) return;
      const { exit, now } = settled.value;
      if (Option.isSome(entry.inflight) && entry.inflight.value === fiber)
        entry.inflight = Option.none();
      if (Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)) return;
      if (Exit.isSuccess(exit)) entry.updatedAt = now;
      entry.result = AsyncResult.fromExitWithPrevious(exit, Option.some(entry.result));
    }),
  );
};

/** Interrupt any in-flight fetch of `entry` and mark it stale. */
export const invalidateEntry = <A, E>(entry: QueryCacheEntry<A, E>): void => {
  Option.match(entry.inflight, { onNone: () => {}, onSome: interruptFiber });
  entry.inflight = Option.none();
  entry.updatedAt = 0;
  if (entry.subscribers > 0)
    Option.match(entry.onInvalidate, { onNone: () => {}, onSome: (refetch) => refetch() });
};

/** Mark `key`'s entry stale and refetch it if it has subscribers. */
export const invalidateQuery = (key: string): void => {
  const entry = entries.get(key);
  if (entry === undefined) return;
  invalidateEntry(entry);
};

/** Optimistically set the entry's value (shared `setData`). */
export const setEntryData = <A, E>(
  entry: QueryCacheEntry<A, E>,
  updater: A | ((previous: Option.Option<A>) => A),
): void => {
  const previous = AsyncResult.value(entry.result);
  const next = Predicate.isFunction(updater) ? updater(previous) : updater;
  entry.result = AsyncResult.success<A, E>(next);
};

/**
 * Schedule garbage collection of `entry` once it has no subscribers: after
 * `idleTimeToLive` with still no subscribers, the entry is dropped. A new
 * subscriber cancels the timer.
 */
export const scheduleGc = (
  entry: QueryCacheEntry<any, any>,
  idleTimeToLive: Duration.Duration,
): void => {
  Option.match(entry.gcTimer, { onNone: () => {}, onSome: clearTimeout });
  const key = [...entries].find(([, queryCacheEntry]) => queryCacheEntry === entry)?.[0];
  if (key === undefined) return;
  entry.gcTimer = Option.some(
    setTimeout(() => {
      entry.gcTimer = Option.none();
      if (entry.subscribers === 0) entries.delete(key);
    }, Duration.toMillis(idleTimeToLive)),
  );
};

/** Cancel a pending GC timer (a new subscriber arrived). */
export const cancelGc = (entry: QueryCacheEntry<any, any>): void => {
  Option.match(entry.gcTimer, { onNone: () => {}, onSome: clearTimeout });
  entry.gcTimer = Option.none();
};
