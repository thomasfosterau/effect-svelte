/**
 * Exercises the `./testing` entry: `renderWithRuntime` mounts a component with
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
import DebouncedSearch from "./DebouncedSearch.svelte";
import { flushEffects, renderWithRuntime } from "../../src/testing.js";

const OPTIONS = [
  { id: "1", label: "Parent Issue alpha" },
  { id: "2", label: "Parent Issue beta" },
];

const filter = (query: string) =>
  OPTIONS.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()));

describe("@effect-svelte/testing renderWithRuntime", () => {
  it.effect("drives useDebouncedSearch on the TestClock — no real sleeps", () =>
    Effect.gen(function* () {
      let emit: (q: string) => void = () => {
        throw new Error("not mounted");
      };
      const view = yield* renderWithRuntime(DebouncedSearch, {
        props: {
          debounceMs: 100,
          onSearch: (q: string) => Effect.succeed(filter(q)),
          expose: (c: { emit: (q: string) => void }) => {
            emit = c.emit;
          },
        },
        layer: Layer.empty,
      });

      emit("issue");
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
    }).pipe(Effect.scoped),
  );

  it.effect("unmounts on scope close", () => {
    let target: HTMLElement | undefined;
    return Effect.gen(function* () {
      const view = yield* renderWithRuntime(DebouncedSearch, {
        props: {
          onSearch: (q: string) => Effect.succeed(filter(q)),
          expose: () => {},
        },
        layer: Layer.empty,
      });
      target = view.target;
      assert(document.body.contains(target));
    }).pipe(
      Effect.scoped,
      Effect.andThen(
        Effect.sync(() => {
          assert(target !== undefined);
          expect(document.body.contains(target)).toBe(false);
        }),
      ),
    );
  });
});
