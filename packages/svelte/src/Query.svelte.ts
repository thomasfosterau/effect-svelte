import * as Array from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { untrack } from "svelte";
import { useEffect } from "./EffectHooks.svelte.js";
import { ambientRuntime } from "./internal/context.js";
import {
  cancelGc,
  entries,
  fetchEntry,
  getOrCreateEntry,
  invalidateEntry,
  isStale,
  scheduleGc,
  setEntryData,
} from "./internal/query-cache.svelte.js";
import { interruptFiber, runFork, type RuntimeLike } from "./internal/run.js";
import * as ResultState from "./internal/result.svelte.js";

/** Options for {@link useQuery}. */
export interface UseQueryOptions<R> {
  /**
   * Run against this runtime instead of the ambient context. When provided, the
   * effect's `R` is constrained to what the runtime provides.
   */
  readonly runtime?: RuntimeLike<R>;

  /**
   * A cache key. With a `key`, the query joins the shared cache: components
   * using the same key share one fetch (in-flight requests are de-duplicated),
   * one result, and invalidation. Without a `key` the query is per-component,
   * exactly as before.
   */
  readonly key?: string;

  /**
   * How long a fetched entry is considered fresh. Mounting a component whose
   * key is still fresh does not refetch. Defaults to `0` (always stale).
   */
  readonly staleTime?: Duration.Input;

  /**
   * How long an entry with no subscribers is kept before it is
   * garbage-collected. Defaults to 5 minutes.
   */
  readonly idleTimeToLive?: Duration.Input;

  /**
   * Refetch on this interval while the component is mounted. Driven by the
   * runtime's clock, so `TestClock` controls it in tests.
   */
  readonly refetchInterval?: Duration.Input;

  /**
   * Refetch when the window regains focus / visibility, if the entry is stale.
   * Defaults to `true` for keyed queries.
   */
  readonly refetchOnWindowFocus?: boolean;

  /**
   * Refetch when the browser comes back online, if the entry is stale.
   * Defaults to `true` for keyed queries.
   */
  readonly refetchOnReconnect?: boolean;
}

/** The handle {@link useQuery} returns. */
export interface UseQueryReturn<A, E> {
  /**
   * The current result state of the query. Refetching preserves the previous
   * value as a waiting `Success` (stale-while-revalidate).
   */
  readonly current: AsyncResult.AsyncResult<A, E>;

  /**
   * Re-fetch the data by re-running the effect
   */
  refetch: () => void;

  /**
   * Optimistically overwrite the query's data locally without refetching.
   * Accepts a value or an updater over the current value, passed as an
   * `Option`: `Some` with the value the result holds, `None` if there is none
   * yet (the query has not succeeded). The next `refetch` reconciles it with
   * the server. An updater that throws propagates to the caller and leaves the
   * result unchanged. For a keyed query the write is shared with every
   * component using the same key.
   */
  setData: (updater: A | ((previous: Option.Option<A>) => A)) => void;

  /**
   * `true` while showing a previous value during a refetch
   * (stale-while-revalidate).
   */
  readonly isStale: boolean;

  /**
   * Mark the query's cache entry stale and refetch it (keyed queries only;
   * on an unkeyed query this is the same as {@link UseQueryReturn.refetch}).
   */
  invalidate: () => void;
}

/**
 * Query pattern with refetch capability.
 * Runs the effect immediately on mount and provides a refetch function.
 * Built on top of useEffect with immediate: true.
 *
 * With `options.key` the query joins a shared, keyed cache: de-duplicated
 * fetches across components, `staleTime` freshness, `idleTimeToLive`
 * garbage collection, `refetchInterval`, refetch on window focus and
 * reconnect, and invalidation by key (`invalidateQuery`).
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { AsyncResult } from '@thomasfosterau/effect-svelte';
 *   import { useQuery } from '@thomasfosterau/effect-svelte/Query';
 *   import { Effect } from 'effect';
 *
 *   const query = useQuery(
 *     Effect.gen(function* () {
 *       const data = yield* fetchData();
 *       return data;
 *     })
 *   );
 * </script>
 *
 * <button onclick={query.refetch}>Refresh</button>
 *
 * {#if AsyncResult.isSuccess(query.current)}
 *   <p>Data: {JSON.stringify(query.current.value)}</p>
 * {/if}
 * ```
 */
export function useQuery<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  options: UseQueryOptions<R> = {},
): UseQueryReturn<A, E> {
  if (options.key !== undefined) return useKeyedQuery(effect, options.key, options);

  const effectHook = useEffect(effect, { immediate: true, ...options });

  return {
    get current() {
      return effectHook.current;
    },
    refetch: effectHook.run,
    setData: effectHook.setData,
    get isStale() {
      return effectHook.isStale;
    },
    invalidate: effectHook.run,
  };
}

/** The keyed-cache path of {@link useQuery}. Must run during component initialisation. */
const useKeyedQuery = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  key: string,
  options: UseQueryOptions<R>,
): UseQueryReturn<A, E> => {
  const runtime = options.runtime ?? ambientRuntime<R>();
  const entry = getOrCreateEntry<A, E>(key);
  const state = ResultState.makeResult<A, E>();

  const staleTime = Duration.fromInputUnsafe(options.staleTime ?? 0);
  const idleTimeToLive = Duration.fromInputUnsafe(options.idleTimeToLive ?? "5 minutes");
  const refetchOnWindowFocus = options.refetchOnWindowFocus ?? true;
  const refetchOnReconnect = options.refetchOnReconnect ?? true;

  const refetch = () => fetchEntry(entry, runtime, effect);
  const refetchIfStale = () => {
    // Untracked: staleness reads the entry's `updatedAt`, which the fetch
    // itself writes — tracking it would re-run the subscribing effect on
    // every settle.
    if (isStale(entry, staleTime)) refetch();
  };

  // Mirror the shared entry into this component's result state.
  $effect(() => {
    const shared = entry.result;
    untrack(() => state.set(shared));
  });

  // Subscribe, fetch if stale, and schedule garbage collection on unmount.
  $effect(() => {
    entry.subscribers++;
    cancelGc(entry);
    entry.onInvalidate = Option.some(refetch);
    // Untracked: refetch writes the entry's `result`, which this effect must
    // not depend on (a settle would re-run it and refetch again).
    untrack(refetchIfStale);
    return () => {
      entry.subscribers--;
      if (Option.isSome(entry.onInvalidate) && entry.onInvalidate.value === refetch)
        entry.onInvalidate = Option.none();
      scheduleGc(entry, idleTimeToLive);
    };
  });

  // Periodic refetch on the runtime's clock (TestClock-adjustable in tests).
  $effect(() => {
    if (options.refetchInterval === undefined) return undefined;
    const interval = Duration.fromInputUnsafe(options.refetchInterval);
    const fiber = runFork(runtime)(
      Effect.forever(Effect.andThen(Effect.sleep(interval), Effect.sync(refetch))),
    );
    return () => interruptFiber(fiber);
  });

  // Refetch on window focus / visibility and on reconnect (browser only).
  $effect(() => {
    if (!("document" in globalThis) || !("window" in globalThis)) return undefined;
    if (!refetchOnWindowFocus && !refetchOnReconnect) return undefined;
    const onVisibility = () => {
      if (refetchOnWindowFocus && document.visibilityState === "visible") refetchIfStale();
    };
    const onOnline = () => {
      if (refetchOnReconnect) refetchIfStale();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  });

  return {
    get current() {
      return state.current;
    },
    refetch,
    setData: (updater) => setEntryData(entry, updater),
    get isStale() {
      return (
        AsyncResult.isWaiting(state.current) && Option.isSome(AsyncResult.value(state.current))
      );
    },
    invalidate: () => {
      invalidateEntry(entry);
      refetch();
    },
  };
};

/**
 * Mark the cache entry for `key` stale and drop it from the shared cache, so
 * the next subscriber refetches. In-flight fetches for the key are
 * interrupted. Entries with live subscribers are refetched through their last
 * runtime.
 */
export const invalidateQuery = (key: string): void => {
  const entry = entries.get(key);
  if (entry !== undefined) invalidateEntry(entry);
};

/** Options for {@link useInfiniteQuery}. */
export interface UseInfiniteQueryOptions<R> extends UseQueryOptions<R> {
  /** The page parameter of the first page. Defaults to `0`. */
  readonly initialPageParam?: number;
}

/** The handle {@link useInfiniteQuery} returns. */
export interface UseInfiniteQueryReturn<A, E> {
  /** The accumulated pages so far. */
  readonly current: AsyncResult.AsyncResult<Array<A>, E>;
  /** Fetch the next page and append it. */
  fetchNextPage: () => void;
  /** Whether a next page can be fetched (the last fetch succeeded). */
  readonly hasNextPage: boolean;
  /** Re-fetch from the first page. */
  refetch: () => void;
  /** Mark the entry stale and refetch from the first page. */
  invalidate: () => void;
  readonly isStale: boolean;
}

/**
 * Infinite-query variant of {@link useQuery}: `fetchPage` fetches one page
 * given its page parameter, and pages accumulate into `current` (an array).
 * Requires `options.key` (the accumulated pages live in the shared cache
 * entry under `"<key>:infinite"`).
 *
 * @example
 * ```ts
 * const feed = useInfiniteQuery((page: number) => fetchFeedPage(page), { key: "feed" });
 * // feed.current: AsyncResult<Array<Post>, FeedError>
 * feed.fetchNextPage();
 * ```
 */
export function useInfiniteQuery<A, E, R>(
  fetchPage: (pageParam: number) => Effect.Effect<A, E, R>,
  options: UseInfiniteQueryOptions<R> & { readonly key: string },
): UseInfiniteQueryReturn<A, E> {
  const runtime = options.runtime ?? ambientRuntime<R>();
  const key = `${options.key}:infinite`;
  const entry = getOrCreateEntry<Array<A>, E>(key);
  const state = ResultState.makeResult<Array<A>, E>();

  const staleTime = Duration.fromInputUnsafe(options.staleTime ?? 0);
  const idleTimeToLive = Duration.fromInputUnsafe(options.idleTimeToLive ?? "5 minutes");
  const initialPageParam = options.initialPageParam ?? 0;
  let nextPage = $state(initialPageParam);

  const loadThrough = (page: number): void => {
    fetchEntry(
      entry,
      runtime,
      Effect.map(
        Effect.forEach(Array.range(initialPageParam, page), (position) => fetchPage(position), {
          concurrency: 1,
        }),
        (pages) => [...pages],
      ),
    );
  };

  const refetch = () => {
    nextPage = initialPageParam;
    loadThrough(initialPageParam);
  };

  $effect(() => {
    const shared = entry.result;
    untrack(() => state.set(shared));
  });

  $effect(() => {
    entry.subscribers++;
    cancelGc(entry);
    untrack(() => {
      if (isStale(entry, staleTime)) loadThrough(nextPage);
    });
    return () => {
      entry.subscribers--;
      scheduleGc(entry, idleTimeToLive);
    };
  });

  return {
    get current() {
      return state.current;
    },
    fetchNextPage: () => {
      nextPage = nextPage + 1;
      loadThrough(nextPage);
    },
    get hasNextPage() {
      return AsyncResult.isSuccess(state.current);
    },
    refetch,
    invalidate: () => {
      invalidateEntry(entry);
      refetch();
    },
    get isStale() {
      return (
        AsyncResult.isWaiting(state.current) && Option.isSome(AsyncResult.value(state.current))
      );
    },
  };
}
