/**
 * Test helpers for hook and component tests of `@thomasfosterau/effect-svelte`.
 *
 * Ships under the `./Testing` subpath. {@link renderWithRuntime} mounts a
 * component with a runtime built from the test's own Effect context — so under
 * `@effect/vitest`'s `it.effect` the ambient `TestClock` drives `Effect.sleep`
 * and `Stream.debounce` — and unmounts it when the surrounding scope closes.
 * {@link flushEffects} drains the Effect scheduler and Svelte's update queue.
 *
 * Requires a DOM (happy-dom or a browser-like environment); it has no
 * dependency on `@testing-library/svelte` or any test runner.
 *
 * @example
 * ```ts
 * import { renderWithRuntime, flushEffects } from "@thomasfosterau/effect-svelte/Testing";
 * import { it } from "@effect/vitest";
 * import { Effect, TestClock } from "effect";
 *
 * it.effect("debounces", () =>
 *   Effect.gen(function* () {
 *     const view = yield* renderWithRuntime(Search, { props: {}, layer: SearchTest });
 *     view.emit("eff");
 *     yield* TestClock.adjust("300 millis");
 *     yield* flushEffects;
 *     expect(view.text("results")).toBe(...);
 *   }).pipe(Effect.scoped),
 * );
 * ```
 *
 * @module
 */

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import { mount, tick, unmount, type Component } from "svelte";
import type { AtomRegistry } from "./AtomHooks.svelte.js";
import { atomRegistryContextKey, runtimeContextKey } from "./internal/context.js";
import type { RuntimeLike } from "./internal/run.js";

/** Options for {@link renderWithRuntime}. */
export interface RenderWithRuntimeOptions<Props, R = never> {
  /** The component's props. */
  readonly props: Props;
  /**
   * A layer built on top of the test's ambient Effect context, so services
   * the test provides (e.g. `TestClock` under `it.effect`) reach the hooks.
   * Ignored when `runtime` is given.
   */
  readonly layer?: Layer.Layer<R>;
  /** An explicit runtime to provide instead of ambient-context-plus-`layer`. */
  readonly runtime?: RuntimeLike<R>;
  /** An atom registry to provide through `provideAtomRegistry`. */
  readonly atomRegistry?: AtomRegistry;
}

/** A mounted component under test, with DOM query helpers. */
export interface RenderedComponent {
  /** The element the component is mounted into (also appended to `document.body`). */
  readonly target: HTMLElement;
  /** The trimmed text of the element with this `data-testid`, or `None`. */
  readonly text: (testid: string) => Option.Option<string>;
  /** The element with this `data-testid`, or `None`. */
  readonly query: (testid: string) => Option.Option<Element>;
  /** Unmounts the component and removes `target`. Also runs on scope close. */
  readonly unmount: () => Promise<void>;
}

/**
 * Mounts `component` into a fresh element under `document.body`, providing a
 * runtime through Svelte context: `options.runtime` when given, else the
 * test's ambient Effect context merged with `options.layer` (so `TestClock`
 * and `@effect/vitest` services apply under `it.effect`).
 *
 * The mount is scoped: unmounting happens when the surrounding `Scope` closes
 * (e.g. `Effect.scoped` in the test), or on `view.unmount()`.
 */
export const renderWithRuntime = <Props extends Record<string, any>, R = never>(
  component: Component<Props>,
  options: RenderWithRuntimeOptions<Props, R>,
): Effect.Effect<RenderedComponent, never, Scope.Scope> =>
  Effect.gen(function* () {
    const ambient = yield* Effect.context();
    const layerContext = yield* Layer.build(options.layer ?? Layer.empty);
    const runtime: RuntimeLike<R> =
      options.runtime ??
      // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion -- SAFETY: Context is invariant in its services, so merging the ambient Context<never> with the built layer context (which contains the layer's R services at runtime) can only be typed via this assertion
      (Context.merge(ambient, layerContext) as Context.Context<R>);

    const target = document.createElement("div");
    document.body.appendChild(target);
    // oxlint-disable-next-line effect/avoid-native-object-helpers -- Svelte's mount() context option requires a native Map
    const context = new Map<any, any>([[runtimeContextKey, runtime]]);
    if (options.atomRegistry !== undefined)
      context.set(atomRegistryContextKey, options.atomRegistry);
    const instance = mount(component, { target, props: options.props, context });

    const unmountView = async (): Promise<void> => {
      await unmount(instance);
      target.remove();
    };
    yield* Effect.addFinalizer(() =>
      // oxlint-disable-next-line effect/effect-promise-vs-trypromise -- unmount rejections surface through the returned promise, not the Effect channel
      Effect.promise(unmountView),
    );

    return {
      target,
      text: (testid) => text(target, testid),
      query: (testid) => query(target, testid),
      unmount: unmountView,
    };
  });

/** The element with this `data-testid` under `target`, or `None`. */
export const query = (target: HTMLElement, testid: string): Option.Option<Element> =>
  Option.fromNullishOr(target.querySelector(`[data-testid="${testid}"]`));

/** The trimmed text content of the element with this `data-testid`, or `None`. */
export const text = (target: HTMLElement, testid: string): Option.Option<string> =>
  query(target, testid).pipe(
    Option.flatMap((element) => Option.fromNullishOr(element.textContent)),
    Option.map((content) => content.trim()),
  );

/**
 * Drives the async pipeline to quiescence: one macrotask per round lets forked
 * Effect fibers drain (emission → `$state` → `$derived`), then `tick()` flushes
 * Svelte's DOM updates. Bounded to three rounds — enough for the chain's
 * depth, with no wall-clock waits.
 */
const flushRound = (rounds: number): Effect.Effect<void> =>
  rounds === 0
    ? Effect.void
    : Effect.andThen(
        // oxlint-disable-next-line effect/effect-promise-vs-trypromise -- the macrotask yield never rejects
        Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 0))),
        Effect.andThen(
          // oxlint-disable-next-line effect/effect-promise-vs-trypromise -- tick() never rejects
          Effect.promise(() => tick()),
          flushRound(rounds - 1),
        ),
      );

export const flushEffects: Effect.Effect<void> = flushRound(3);
