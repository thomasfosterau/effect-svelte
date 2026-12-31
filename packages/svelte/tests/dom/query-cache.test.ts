/**
 * The shared, keyed cache behind a keyed `useQuery` / `useInfiniteQuery`
 * (issue #322): de-duplication across components, `staleTime`, idle
 * garbage collection, `refetchInterval` on the runtime clock, refetch on
 * focus/reconnect, invalidation, and the infinite-query variant. Unkeyed
 * `useQuery` keeps its per-component behaviour.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { TestClock } from "effect/testing";
import { it } from "@effect/vitest";
import { afterEach, assert, describe, expect } from "vite-plus/test";
import {
  invalidateQuery,
  useInfiniteQuery,
  useQuery,
  type UseQueryOptions,
} from "../../src/Query.svelte.js";
import { entries } from "../../src/internal/query-cache.svelte.js";
import { flush, makeMounter, text } from "./helpers.js";
import { ForeignError } from "../fixtures/foreign-error.js";
import QueryProbe from "./QueryProbe.svelte";

/** A counting service: each call bumps and returns the count. */
class Counter extends Context.Service<Counter, { readonly count: Effect.Effect<number> }>()(
  "Counter",
) {}

const makeCounterLayer = () =>
  Layer.sync(Counter, () => {
    let count = 0;
    return { count: Effect.sync(() => ++count) };
  });

/** The query effect under test: fetches the counter after a real macrotask (so de-dup has a window). */
// oxlint-disable-next-line effect/prefer-effect-fn -- a shared Effect value, not a callable helper
const counterQuery = Effect.gen(function* () {
  const counter = yield* Counter;
  yield* Effect.tryPromise({
    try: () => new Promise((resolve) => setTimeout(resolve, 10)),
    catch: (cause) => new ForeignError("sleep rejected", { cause }),
  });
  return yield* counter.count;
});

const mounter = makeMounter();
afterEach(mounter.cleanup);

let keySeq = 0;
const nextKey = () => `test-${++keySeq}`;

/** A per-test runtime: the ambient context (keeps TestClock) merged with a fresh counter layer. */
const makeRuntime = Effect.fn(function* () {
  return Context.merge(
    yield* Effect.context(),
    yield* Effect.scoped(Layer.build(makeCounterLayer())),
  );
});

const mountQuery = <A, E, R>(
  key: string | undefined, // oxlint-disable-line effect/prefer-option-over-null -- optional positional param

  effect: Effect.Effect<A, E, R>,
  options: Omit<UseQueryOptions<R>, "key">,
) => {
  let handle = Option.none<ReturnType<typeof useQuery<A, E, R>>>();
  const target = mounter.mount(QueryProbe, {
    use: () => useQuery(effect, key === undefined ? options : { ...options, key }),
    // oxlint-disable-next-line effect/no-unknown-parameters -- the probe exposes its handle as unknown
    expose: (h: unknown) => {
      // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion -- SAFETY: the probe's `use` returns exactly this handle type
      handle = Option.some(h as ReturnType<typeof useQuery<A, E, R>>);
    },
  });
  return { target, handle: () => handle };
};

const tagText = (target: HTMLElement) => text(target, "tag").pipe(Option.getOrElse(() => ""));
const valueText = (target: HTMLElement) => text(target, "value").pipe(Option.getOrElse(() => ""));

const untilSuccess = async (target: HTMLElement) => {
  await expect.poll(() => tagText(target)).toBe("Success");
  return valueText(target);
};

/** Run an async test helper as an Effect (rejections become a ForeignError). */
const runAsync = <A>(transform: () => Promise<A>): Effect.Effect<A, ForeignError> =>
  Effect.tryPromise({
    try: transform,
    catch: (cause) => new ForeignError("test await rejected", { cause }),
  });

/** Unwrap the probe's exposed handle. */
const getHandle = <T>(handle: Option.Option<T>): T => {
  assert(Option.isSome(handle), "expected the probe to expose its handle");
  return handle.value;
};

/** Real-time wait (the GC timer is a wall-clock setTimeout, not on the TestClock). */
const realSleep = (millis: number) =>
  Effect.tryPromise({
    try: () => new Promise((resolve) => setTimeout(resolve, millis)),
    catch: (cause) => new ForeignError("sleep rejected", { cause }),
  });

describe("keyed useQuery cache", () => {
  it.effect("two components with the same key share one in-flight fetch", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const firstQuery = mountQuery(key, counterQuery, { runtime });
      const secondQuery = mountQuery(key, counterQuery, { runtime });

      const valueA = yield* runAsync(() => untilSuccess(firstQuery.target));
      const valueB = yield* runAsync(() => untilSuccess(secondQuery.target));
      expect(valueA).toBe("1");
      expect(valueB).toBe("1");
    }),
  );

  it.effect("a fresh entry (staleTime) is not refetched on mount; a stale one is", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const freshKey = nextKey();
      const firstQuery = mountQuery(freshKey, counterQuery, { runtime, staleTime: "1 hour" });
      expect(yield* runAsync(() => untilSuccess(firstQuery.target))).toBe("1");
      mounter.cleanup();

      // Still fresh: a new mount reuses the cached value, no refetch.
      const secondQuery = mountQuery(freshKey, counterQuery, { runtime, staleTime: "1 hour" });
      expect(yield* runAsync(() => untilSuccess(secondQuery.target))).toBe("1");

      // staleTime 0: every mount refetches.
      const staleKey = nextKey();
      const thirdQuery = mountQuery(staleKey, counterQuery, { runtime, staleTime: 0 });
      expect(yield* runAsync(() => untilSuccess(thirdQuery.target))).toBe("2");
      mounter.cleanup();
      const fourthQuery = mountQuery(staleKey, counterQuery, { runtime, staleTime: 0 });
      // The cached value shows immediately; the stale mount then refetches.
      yield* runAsync(() => expect.poll(() => valueText(fourthQuery.target)).toBe("3"));
    }),
  );

  it.effect("a failed fetch is not fresh: the next mount retries it", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      // Fails the first time only.
      const flaky = counterQuery.pipe(
        Effect.filterOrFail(
          (count) => count > 1,
          () => new ForeignError("first fetch"),
        ),
      );
      const firstQuery = mountQuery(key, flaky, { runtime, staleTime: "1 hour" });
      yield* runAsync(() => expect.poll(() => tagText(firstQuery.target)).toBe("Failure"));

      const secondQuery = mountQuery(key, flaky, { runtime, staleTime: "1 hour" });
      expect(yield* runAsync(() => untilSuccess(secondQuery.target))).toBe("2");
    }),
  );

  it.effect("an entry with no subscribers is garbage-collected after idleTimeToLive", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const firstQuery = mountQuery(key, counterQuery, { runtime, idleTimeToLive: 30 });
      expect(yield* runAsync(() => untilSuccess(firstQuery.target))).toBe("1");
      expect(entries.has(key)).toBe(true);
      mounter.cleanup();
      // After the idle TTL with no subscribers the entry is gone.
      yield* realSleep(80);
      expect(entries.has(key)).toBe(false);
      // A new mount fetches again.
      const secondQuery = mountQuery(key, counterQuery, { runtime, idleTimeToLive: "1 hour" });
      expect(yield* runAsync(() => untilSuccess(secondQuery.target))).toBe("2");
    }),
  );

  it.effect("refetchInterval refetches on the runtime clock (TestClock)", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const { target } = mountQuery(key, counterQuery, {
        runtime,
        refetchInterval: "1 second",
        staleTime: "1 hour",
      });
      expect(yield* runAsync(() => untilSuccess(target))).toBe("1");

      yield* TestClock.adjust("1 second");
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe("2"));

      yield* TestClock.adjust("1 second");
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe("3"));
    }),
  );

  it.effect("refetches on reconnect (online) and on visibility, when stale", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const { target } = mountQuery(key, counterQuery, { runtime, staleTime: 0 });
      expect(yield* runAsync(() => untilSuccess(target))).toBe("1");

      window.dispatchEvent(new Event("online"));
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe("2"));

      Object.defineProperty(document, "visibilityState", {
        value: "visible",
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe("3"));
    }),
  );

  it.effect("invalidate() and invalidateQuery(key) mark the entry stale and refetch", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const { target, handle } = mountQuery(key, counterQuery, {
        runtime,
        staleTime: "1 hour",
      });
      expect(yield* runAsync(() => untilSuccess(target))).toBe("1");

      getHandle(handle()).invalidate();
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe("2"));

      invalidateQuery(key);
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe("3"));
    }),
  );

  it.effect("setData writes through to every component sharing the key", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const firstQuery = mountQuery(key, counterQuery, { runtime, staleTime: "1 hour" });
      const secondQuery = mountQuery(key, counterQuery, { runtime, staleTime: "1 hour" });
      expect(yield* runAsync(() => untilSuccess(firstQuery.target))).toBe("1");
      yield* runAsync(() => untilSuccess(secondQuery.target));

      getHandle(firstQuery.handle()).setData(99);
      yield* runAsync(flush);
      expect(yield* runAsync(async () => valueText(firstQuery.target))).toBe("99");
      yield* runAsync(() => expect.poll(() => valueText(secondQuery.target)).toBe("99"));
    }),
  );
});

describe("useInfiniteQuery", () => {
  it.effect("accumulates pages via fetchNextPage", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const fetchPage = (page: number) =>
        Effect.gen(function* () {
          const counter = yield* Counter;
          yield* Effect.tryPromise({
            try: () => new Promise((resolve) => setTimeout(resolve, 10)),
            catch: (cause) => new ForeignError("sleep rejected", { cause }),
          });
          yield* counter.count;

          return `page-${page}`;
        });
      let handle = Option.none<ReturnType<typeof useInfiniteQuery<string, never, Counter>>>();
      const target = mounter.mount(QueryProbe, {
        use: () => useInfiniteQuery(fetchPage, { key, runtime, staleTime: "1 hour" }),
        // oxlint-disable-next-line effect/no-unknown-parameters -- the probe exposes its handle as unknown
        expose: (h: unknown) => {
          // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion -- SAFETY: the probe's `use` returns exactly this handle type
          handle = Option.some(h as ReturnType<typeof useInfiniteQuery<string, never, Counter>>);
        },
      });
      yield* runAsync(() => expect.poll(() => tagText(target)).toBe("Success"));
      expect(yield* runAsync(async () => valueText(target))).toBe('["page-0"]');
      expect(getHandle(handle).hasNextPage).toBe(true);

      getHandle(handle).fetchNextPage();
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe('["page-0","page-1"]'));
    }),
  );
});

describe("unkeyed useQuery is unchanged", () => {
  it.effect("runs per component with refetch, no shared cache", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const keyed = mountQuery(nextKey(), counterQuery, { runtime });
      let handle = Option.none<ReturnType<typeof useQuery<number, never, Counter>>>();
      const target = mounter.mount(QueryProbe, {
        use: () => useQuery(counterQuery, { runtime }),
        // oxlint-disable-next-line effect/no-unknown-parameters -- the probe exposes its handle as unknown
        expose: (h: unknown) => {
          // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion -- SAFETY: the probe's `use` returns exactly this handle type
          handle = Option.some(h as ReturnType<typeof useQuery<number, never, Counter>>);
        },
      });
      // The unkeyed query is independent of the keyed one.
      expect(yield* runAsync(() => untilSuccess(target))).toBe("2");
      expect(yield* runAsync(() => untilSuccess(keyed.target))).toBe("1");
      getHandle(handle).refetch();
      yield* runAsync(flush);
      yield* runAsync(() => expect.poll(() => valueText(target)).toBe("3"));
    }),
  );
});
