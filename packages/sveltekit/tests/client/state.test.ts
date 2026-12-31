/**
 * `State` against a rune-backed `$app/state` stand-in: these run the real
 * `watch.svelte.ts` (compiled by the Svelte plugin, client build), so they
 * check that the streams and `CurrentPage` follow actual rune changes. Svelte
 * flushes effects on a microtask after each write; every assertion waits for
 * the value it expects, so nothing depends on wall-clock time.
 */

import type { Navigation } from "$app/navigation";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { flushSync } from "svelte";
import { it } from "@effect/vitest";
import { afterEach, assert, describe, expect } from "vite-plus/test";
import * as State from "../../src/client/State.js";
import {
  clearNavigation,
  navigatingReads,
  setCheck,
  setNavigation,
  setPage,
  setUpdated,
} from "./fixtures/app-state.svelte.js";
import { ForeignError } from "../fixtures/foreign-error.js";

/**
 * Runs `stream` in the background, forwarding each value to a queue the test
 * takes from — so a test can write, then wait for exactly the next emission.
 */
const subscribe = <A>(stream: Stream.Stream<A>) =>
  Effect.gen(function* () {
    const out = yield* Queue.unbounded<A>();
    const fiber = yield* stream.pipe(
      Stream.runForEach((value) => Queue.offer(out, value)),
      Effect.forkChild,
    );

    return { next: Queue.take(out), fiber };
  });

const navigation = (type: "link" | "goto", pathname: string): Navigation => {
  const base = {
    shallow: false,
    from: null,
    to: {
      params: {},
      route: { id: pathname },
      url: new URL(`https://example.com${pathname}`),
      scroll: null,
    },
    willUnload: false,
    complete: Promise.resolve(),
  };
  return type === "link" ? { ...base, type, event: new PointerEvent("click") } : { ...base, type };
};

afterEach(() => {
  clearNavigation();
  setUpdated(false);
  setPage({ url: new URL("https://example.com/"), status: -1 });
  setCheck(() => Promise.resolve(false));
});

describe("State.navigating", () => {
  it.effect("emits None when idle, Some while a navigation is in flight, then None again", () =>
    Effect.gen(function* () {
      const seen = yield* Effect.scoped(
        Effect.gen(function* () {
          const { next } = yield* subscribe(State.navigating());
          const idle = yield* next;

          setNavigation(navigation("link", "/about"));
          const active = yield* next;

          clearNavigation();
          const done = yield* next;

          return { idle, active, done };
        }),
      );
      expect(Option.isNone(seen.idle)).toBe(true);
      assert(Option.isSome(seen.active), "expected a navigation in flight");
      const active = seen.active.value;
      expect(active.type).toBe("link");
      expect(Option.isNone(active.from)).toBe(true);
      assert(Option.isSome(active.to), "expected a destination");
      expect(active.to.value.url.pathname).toBe("/about");
      expect(Option.isNone(active.delta)).toBe(true);
      expect(Option.isNone(seen.done)).toBe(true);
    }),
  );

  it.effect("carries the history delta and the origin of a popstate navigation", () =>
    Effect.gen(function* () {
      const from = {
        params: {},
        route: { id: "/about" },
        url: new URL("https://example.com/about"),
        scroll: null,
      };
      const active = yield* Effect.scoped(
        Effect.gen(function* () {
          const { next } = yield* subscribe(State.navigating());
          yield* next;
          setNavigation({
            type: "popstate",
            shallow: false,
            from,
            to: null,
            willUnload: false,
            delta: -2,
            event: new PopStateEvent("popstate"),
            complete: Promise.resolve(),
          });
          return yield* next;
        }),
      );
      assert(Option.isSome(active), "expected a navigation in flight");
      expect(active.value.type).toBe("popstate");
      expect(active.value.delta).toEqual(Option.some(-2));
      expect(active.value.from).toEqual(Option.some(from));
      expect(Option.isNone(active.value.to)).toBe(true);
    }),
  );

  it.effect("disposes its watcher once interrupted", () =>
    Effect.gen(function* () {
      const reads = yield* Effect.scoped(
        Effect.gen(function* () {
          const { next, fiber } = yield* subscribe(State.navigating());
          yield* next;
          yield* Fiber.interrupt(fiber);

          const before = navigatingReads();
          // With the root effect destroyed, a change re-runs nothing.
          setNavigation(navigation("goto", "/later"));
          flushSync();
          return { before, after: navigatingReads() };
        }),
      );
      expect(reads.after).toBe(reads.before);
    }),
  );
});

describe("State.updated", () => {
  it.effect("emits the current flag, then the new one when it flips", () =>
    Effect.gen(function* () {
      const seen = yield* Effect.scoped(
        Effect.gen(function* () {
          const { next } = yield* subscribe(State.updated());
          const before = yield* next;
          setUpdated(true);
          const after = yield* next;

          return [before, after];
        }),
      );
      expect(seen).toEqual([false, true]);
    }),
  );
});

describe("State.checkForUpdate", () => {
  it.effect("succeeds with updated.check()'s result", () =>
    Effect.gen(function* () {
      setCheck(() => Promise.resolve(true));
      expect(yield* State.checkForUpdate()).toBe(true);
    }),
  );

  it.effect("fails with UpdateCheckError when updated.check() rejects", () =>
    Effect.gen(function* () {
      const boom = new ForeignError("no window");
      setCheck(() => Promise.reject(boom));
      const exit = yield* Effect.exit(State.checkForUpdate());
      expect(exit).toEqual(Exit.fail(new State.UpdateCheckError({ cause: boom })));
    }),
  );
});

describe("State.CurrentPage", () => {
  it.effect("reads the current page through the layer", () =>
    Effect.gen(function* () {
      setPage({ url: new URL("https://example.com/first"), status: 200 });
      const read = Effect.gen(function* () {
        const current = yield* State.CurrentPage;
        return yield* current.get;
      }).pipe(Effect.provide(State.CurrentPage.layer));

      expect((yield* read).url.pathname).toBe("/first");
      setPage({ url: new URL("https://example.com/second") });
      const second = yield* read;
      expect(second.url.pathname).toBe("/second");
      expect(second.status).toBe(200);
    }),
  );

  it.effect("streams a fresh snapshot whenever the page changes", () =>
    Effect.gen(function* () {
      const seen = yield* Effect.scoped(
        Effect.gen(function* () {
          const current = yield* State.CurrentPage;
          const { next } = yield* subscribe(current.changes);
          const first = yield* next;

          // A navigation assigns several fields at once: one emission.
          setPage({
            url: new URL("https://example.com/next"),
            status: 404,
            error: { message: "nope", status: 404 },
            route: { id: null },
          });
          const navigated = yield* next;

          // Shallow routing changes `state` without a navigation.
          setPage({ state: { modal: true } });
          const shallow = yield* next;

          return { first, navigated, shallow };
        }),
      ).pipe(Effect.provide(State.CurrentPage.layer));
      expect(seen.first.url.pathname).toBe("/");
      expect(Option.isNone(seen.first.error)).toBe(true);
      expect(Option.isNone(seen.first.shallow)).toBe(true);
      expect(seen.navigated.status).toBe(404);
      expect(seen.navigated.error).toEqual(Option.some({ message: "nope", status: 404 }));
      expect(Option.isNone(seen.navigated.route.id)).toBe(true);
      expect(seen.navigated.url.pathname).toBe("/next");
      expect(seen.shallow.state).toEqual({ modal: true });
      expect(seen.shallow.url.pathname).toBe("/next");
    }),
  );

  it.effect("can be replaced with a test layer", () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.gen(function* () {
        const current = yield* State.CurrentPage;
        return yield* current.get;
      }).pipe(Effect.provide(State.CurrentPage.layer));
      const fake = Layer.succeed(State.CurrentPage, {
        get: Effect.succeed({ ...snapshot, url: new URL("https://example.com/fake") }),
        changes: Stream.empty,
      });
      const page = yield* Effect.gen(function* () {
        const current = yield* State.CurrentPage;
        return yield* current.get;
      }).pipe(Effect.provide(fake));
      expect(page.url.pathname).toBe("/fake");
    }),
  );
});
