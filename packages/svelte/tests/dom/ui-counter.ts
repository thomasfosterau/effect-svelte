/**
 * An `effect/ui` counter for the mount hooks' tests. Its `Watch` mount needs
 * the `Multiplier` service from the Svelte runtime and records when it starts
 * and when the tree closes it.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Component from "effect/ui/Component";
import * as Mount from "effect/ui/Mount";
import * as UiSchema from "effect/ui/UiSchema";
import * as Html from "effect/ui/html/Html";
import type * as Renderer from "effect/ui/Renderer";
import type { UseEffectUiReturn } from "../../src/EffectUi.svelte.js";
import { Multiplier } from "./service.js";

export const CounterMessage = UiSchema.TaggedEnum({ Clicked: {} });
export const CounterEvents = UiSchema.TaggedEnum({ Counted: { count: Schema.Number } });

/** What the `Watch` mount saw: the factor it read, and whether it was closed. */
export const watched = { factor: 0, closed: 0 };

const Watch = Mount.make("Watch", {}, (_node: HTMLElement) =>
  Effect.gen(function* () {
    const { factor } = yield* Multiplier;
    watched.factor = factor;
    return yield* Effect.never;
  }).pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => {
        watched.closed += 1;
      }),
    ),
    Effect.as(Component.noop),
  ),
);

export const Counter = Html.component({
  name: "Counter",
  props: Schema.Struct({ start: Schema.Number, label: Schema.String }),
  model: Schema.Struct({ count: Schema.Number }),
  message: CounterMessage,
  events: CounterEvents,
}).make({
  init: ($) => ({ count: $.props.start }),
  update: {
    Clicked: ($) => {
      const count = $.model.count + 1;
      return $.evolve({ count }).emit(CounterEvents.Counted({ count }));
    },
  },
  view: (h, model) =>
    h.div
      .onMount(Watch())
      .children(
        h.span.attr("data-testid", "label").children(h.props.label),
        h.span.attr("data-testid", "count").children(String(model.count)),
        h.button
          .attr("data-testid", "increment")
          .on("click", CounterMessage.Clicked())
          .children("+"),
      ),
});

/** What `useEffectUi` returns for {@link Counter}. */
export type CounterApp = UseEffectUiReturn<
  { readonly count: number },
  typeof CounterMessage.Type,
  { readonly start: number; readonly label: string }
>;

/** The root `effectUi` hands to `onRoot` for {@link Counter}. */
export type CounterRoot = Renderer.Root<
  { readonly count: number },
  typeof CounterMessage.Type,
  { readonly start: number; readonly label: string }
>;
