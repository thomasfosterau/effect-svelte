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
import { afterEach, describe, expect } from "vite-plus/test";
import {
  invalidateQuery,
  useInfiniteQuery,
  useQuery,
  type UseQueryOptions,
} from "../../src/index.js";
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
    let n = 0;
    return { count: Effect.sync(() => ++n) };
  });

/** The query effect under test: fetches the counter after a real macrotask (so de-dup has a window). */
const counterQuery = Effect.gen(function* () {
  const counter = yield* Counter;
  yield* Effect.tryPromise({
    try: () => new Promise((r) => setTimeout(r, 10)),
    catch: (cause) => new ForeignError("sleep rejected", { cause }),
  });
  return yield* counter.count;
});

const mounter = makeMounter();
afterEach(mounter.cleanup);

let keySeq = 0;
const nextKey = () => `test-${++keySeq}`;

/** A per-test runtime: the ambient context (keeps TestClock) merged with a fresh counter layer. */
const makeRuntime = () =>
  Effect.gen(function* () {
    return Context.merge(
      yield* Effect.context<never>(),
      yield* Effect.scoped(Layer.build(makeCounterLayer())),
    );
  });

const mountQuery = <A, E, R>(
  key: string | undefined,
  effect: Effect.Effect<A, E, R>,
  options: Omit<UseQueryOptions<R>, "key">,
) => {
  let handle: ReturnType<typeof useQuery<A, E, R>> | undefined;
  const target = mounter.mount(QueryProbe, {
    use: () => useQuery(effect, key === undefined ? options : { ...options, key }),
    expose: (h: unknown) => {
      // SAFETY: the probe's `use` returns exactly this handle type
      handle = h as ReturnType<typeof useQuery<A, E, R>>;
    },
  });
  return { target, handle: () => handle as ReturnType<typeof useQuery<A, E, R>> };
};

const tagText = (target: HTMLElement) => text(target, "tag").pipe(Option.getOrElse(() => ""));
const valueText = (target: HTMLElement) => text(target, "value").pipe(Option.getOrElse(() => ""));

const untilSuccess = async (target: HTMLElement) => {
  await expect.poll(() => tagText(target)).toBe("Success");
  return valueText(target);
};

/** Real-time wait (the GC timer is a wall-clock setTimeout, not on the TestClock). */
const realSleep = (millis: number) =>
  Effect.promise(() => new Promise((r) => setTimeout(r, millis)));

describe("keyed useQuery cache", () => {
  it.effect("two components with the same key share one in-flight fetch", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const a = mountQuery(key, counterQuery, { runtime });
      const b = mountQuery(key, counterQuery, { runtime });

      const valueA = yield* Effect.promise(() => untilSuccess(a.target));
      const valueB = yield* Effect.promise(() => untilSuccess(b.target));
      expect(valueA).toBe("1");
      expect(valueB).toBe("1");
    }),
  );

  it.effect("a fresh entry (staleTime) is not refetched on mount; a stale one is", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const freshKey = nextKey();
      const a = mountQuery(freshKey, counterQuery, { runtime, staleTime: "1 hour" });
      expect(yield* Effect.promise(() => untilSuccess(a.target))).toBe("1");
      mounter.cleanup();

      // Still fresh: a new mount reuses the cached value, no refetch.
      const b = mountQuery(freshKey, counterQuery, { runtime, staleTime: "1 hour" });
      expect(yield* Effect.promise(() => untilSuccess(b.target))).toBe("1");

      // staleTime 0: every mount refetches.
      const staleKey = nextKey();
      const c = mountQuery(staleKey, counterQuery, { runtime, staleTime: 0 });
      expect(yield* Effect.promise(() => untilSuccess(c.target))).toBe("2");
      mounter.cleanup();
      const d = mountQuery(staleKey, counterQuery, { runtime, staleTime: 0 });
      // The cached value shows immediately; the stale mount then refetches.
      yield* Effect.promise(() => expect.poll(() => valueText(d.target)).toBe("3"));
    }),
  );

  it.effect("an entry with no subscribers is garbage-collected after idleTimeToLive", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const a = mountQuery(key, counterQuery, { runtime, idleTimeToLive: 30 });
      expect(yield* Effect.promise(() => untilSuccess(a.target))).toBe("1");
      expect(entries.has(key)).toBe(true);
      mounter.cleanup();
      // After the idle TTL with no subscribers the entry is gone.
      yield* realSleep(80);
      expect(entries.has(key)).toBe(false);
      // A new mount fetches again.
      const b = mountQuery(key, counterQuery, { runtime, idleTimeToLive: "1 hour" });
      expect(yield* Effect.promise(() => untilSuccess(b.target))).toBe("2");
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
      expect(yield* Effect.promise(() => untilSuccess(target))).toBe("1");

      yield* TestClock.adjust("1 second");
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe("2"));

      yield* TestClock.adjust("1 second");
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe("3"));
    }),
  );

  it.effect("refetches on reconnect (online) and on visibility, when stale", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const { target } = mountQuery(key, counterQuery, { runtime, staleTime: 0 });
      expect(yield* Effect.promise(() => untilSuccess(target))).toBe("1");

      window.dispatchEvent(new Event("online"));
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe("2"));

      Object.defineProperty(document, "visibilityState", {
        value: "visible",
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe("3"));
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
      expect(yield* Effect.promise(() => untilSuccess(target))).toBe("1");

      handle().invalidate();
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe("2"));

      invalidateQuery(key);
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe("3"));
    }),
  );

  it.effect("setData writes through to every component sharing the key", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const key = nextKey();
      const a = mountQuery(key, counterQuery, { runtime, staleTime: "1 hour" });
      const b = mountQuery(key, counterQuery, { runtime, staleTime: "1 hour" });
      expect(yield* Effect.promise(() => untilSuccess(a.target))).toBe("1");
      yield* Effect.promise(() => untilSuccess(b.target));

      a.handle().setData(99);
      yield* Effect.promise(flush);
      expect(yield* Effect.promise(async () => valueText(a.target))).toBe("99");
      yield* Effect.promise(() => expect.poll(() => valueText(b.target)).toBe("99"));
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
            try: () => new Promise((r) => setTimeout(r, 10)),
            catch: (cause) => new ForeignError("sleep rejected", { cause }),
          });
          yield* counter.count;
          return `page-${page}`;
        });
      let handle: ReturnType<typeof useInfiniteQuery<string, never, Counter>> | undefined;
      const target = mounter.mount(QueryProbe, {
        use: () => useInfiniteQuery(fetchPage, { key, runtime, staleTime: "1 hour" }),
        expose: (h: unknown) => {
          // SAFETY: the probe's `use` returns exactly this handle type
          handle = h as ReturnType<typeof useInfiniteQuery<string, never, Counter>>;
        },
      });
      yield* Effect.promise(() => expect.poll(() => tagText(target)).toBe("Success"));
      expect(yield* Effect.promise(async () => valueText(target))).toBe('["page-0"]');
      expect(handle?.hasNextPage).toBe(true);

      handle?.fetchNextPage();
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe('["page-0","page-1"]'));
    }),
  );
});

describe("unkeyed useQuery is unchanged", () => {
  it.effect("runs per component with refetch, no shared cache", () =>
    Effect.gen(function* () {
      const runtime = yield* makeRuntime();
      const keyed = mountQuery(nextKey(), counterQuery, { runtime });
      let handle: ReturnType<typeof useQuery<number, never, Counter>> | undefined;
      const target = mounter.mount(QueryProbe, {
        use: () => useQuery(counterQuery, { runtime }),
        expose: (h: unknown) => {
          // SAFETY: the probe's `use` returns exactly this handle type
          handle = h as ReturnType<typeof useQuery<number, never, Counter>>;
        },
      });
      // The unkeyed query is independent of the keyed one.
      expect(yield* Effect.promise(() => untilSuccess(target))).toBe("2");
      expect(yield* Effect.promise(() => untilSuccess(keyed.target))).toBe("1");
      handle?.refetch();
      yield* Effect.promise(flush);
      yield* Effect.promise(() => expect.poll(() => valueText(target)).toBe("3"));
    }),
  );
});
