/**
 * `useWritableRef` against a live `SubscriptionRef`: `update` is atomic on the
 * ref, and the value it exposes is the ref's own (not a deep `$state` proxy).
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { flushSync } from "svelte";
import { it } from "@effect/vitest";
import { afterEach, assert, describe, expect } from "vite-plus/test";
import { useWritableRef, type UseWritableRefReturn } from "../../src/WritableRef.svelte.js";
import ResultProbe from "./ResultProbe.svelte";
import { makeMounter } from "./helpers.js";

const mounter = makeMounter();
afterEach(mounter.cleanup);

const runtime = Context.empty();

/**
 * Mounts a component that holds `useWritableRef(ref)` and hands back its
 * handle. Its mount effects (the `changes` subscription) have not run yet.
 */
const mountHandle = <A>(ref: SubscriptionRef.SubscriptionRef<A>): UseWritableRefReturn<A> => {
  let handle = Option.none<UseWritableRefReturn<A>>();
  mounter.mount(ResultProbe, {
    use: () => {
      handle = Option.some(useWritableRef(ref, { runtime }));
      return { current: AsyncResult.initial() };
    },
  });
  assert(Option.isSome(handle), "the probe did not call the hook");
  return handle.value;
};

describe("useWritableRef", () => {
  it.live("update keeps a write to the ref that has not reached the component yet", () =>
    Effect.gen(function* () {
      const ref = yield* SubscriptionRef.make(0);
      const count = mountHandle(ref);

      // A write elsewhere before the change has reached `current` (the
      // subscription starts with the mount effects), then `update`.
      yield* SubscriptionRef.update(ref, (total) => total + 1);
      count.update((total) => total + 1);

      flushSync();
      yield* Effect.sleep("5 millis");
      expect(yield* SubscriptionRef.get(ref)).toBe(2);
      expect(count.current).toBe(2);
    }),
  );

  it.live("exposes the ref's own value, not a deep reactive copy", () =>
    Effect.gen(function* () {
      const initial = { name: "Ada", tags: ["a"] };
      const ref = yield* SubscriptionRef.make(initial);
      const settings = mountHandle(ref);
      flushSync();
      expect(settings.current).toBe(initial);

      const next = { ...initial, name: "Grace" };
      settings.current = next;
      expect(settings.current).toBe(next);
      yield* Effect.sleep("5 millis");
      expect(yield* SubscriptionRef.get(ref)).toBe(next);
    }),
  );
});
