/**
 * Exercises the `./Testing` module: `renderWithRuntime` mounts a component with
 * a runtime built from the test's ambient Effect context, so under `it.effect`
 * the `TestClock` drives `useDebouncedSearch`'s debounce and search — no real
 * sleeps, no fake timers.
 */
import { it } from "@effect/vitest";
import { assert, describe, expect } from "vite-plus/test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { TestClock } from "effect/testing";
import { ForeignError } from "../fixtures/foreign-error.js";
import DebouncedSearch from "./DebouncedSearch.svelte";
import { flushEffects, renderWithRuntime } from "../../src/Testing.js";

const OPTIONS = [
  { id: "1", label: "Parent Issue alpha" },
  { id: "2", label: "Parent Issue beta" },
];

const filter = (query: string) =>
  OPTIONS.filter((options) => options.label.toLowerCase().includes(query.toLowerCase()));

describe("@effect-svelte/testing renderWithRuntime", () => {
  it.effect("drives useDebouncedSearch on the TestClock — no real sleeps", () =>
    Effect.gen(function* () {
      let emit = Option.none<(q: string) => void>();
      const view = yield* renderWithRuntime(DebouncedSearch, {
        props: {
          debounceMs: 100,
          onSearch: (query: string) => Effect.succeed(filter(query)),
          expose: (current: { emit: (q: string) => void }) => {
            emit = Option.some(current.emit);
          },
        },
        layer: Layer.empty,
      });

      if (Option.isNone(emit))
        return yield* Effect.die(new ForeignError("component did not expose emit"));
      emit.value("issue");
      // Debounce (100 ms) has not elapsed: still idle, no results.
      yield* flushEffects;
      expect(view.text("pending")).toEqual(Option.some("idle"));
      expect(view.target.querySelectorAll('[data-testid="results"] li').length).toBe(0);

      // Past the debounce: the search runs and its results render.
      yield* TestClock.adjust("150 millis");
      yield* flushEffects;

      expect(view.text("pending")).toEqual(Option.some("idle"));
      const labels = [...view.target.querySelectorAll('[data-testid="results"] li')].map((li) =>
        li.textContent?.trim(),
      );
      expect(labels).toEqual(["Parent Issue alpha", "Parent Issue beta"]);
      return undefined;
    }).pipe(Effect.scoped),
  );

  it.effect("unmounts on scope close", () => {
    let target = Option.none<HTMLElement>();
    return Effect.gen(function* () {
      const view = yield* renderWithRuntime(DebouncedSearch, {
        props: {
          onSearch: (query: string) => Effect.succeed(filter(query)),
          expose: () => {},
        },
        layer: Layer.empty,
      });
      target = Option.some(view.target);
      assert(Option.isSome(target) && document.body.contains(target.value));
    }).pipe(
      Effect.scoped,
      Effect.andThen(
        Effect.sync(() => {
          assert(Option.isSome(target));
          expect(document.body.contains(target.value)).toBe(false);
        }),
      ),
    );
  });
});
