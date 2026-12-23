import { it } from "@effect/vitest";
import * as devalue from "devalue";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as R from "effect/Record";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";
import * as Html from "effect/ui/html/Html";
import { describe, expect } from "vite-plus/test";
import { renderUi } from "../src/server/EffectUi.js";

const Greeting = Html.component({
  name: "Greeting",
  props: Schema.Struct({ name: Schema.String }),
  model: Schema.Struct({ clicks: Schema.Number }),
  message: UiSchema.TaggedEnum({ Clicked: {} }),
}).make({
  init: () => ({ clicks: 0 }),
  update: { Clicked: ($) => $.evolve({ clicks: $.model.clicks + 1 }) },
  view: (h) => h.h1(`Hello, ${h.props.name}`),
});

class ViewDefect extends Schema.TaggedError<ViewDefect>()("ViewDefect", {}) {}

/** A child whose view throws, under a page that renders around it. */
const Broken = Html.component({
  name: "Broken",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: () => {
    throw new ViewDefect();
  },
});
const Page = Html.component({
  name: "Page",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.main(h.p("before"), Broken(h, { props: {}, fallback: () => h.p("fallback") })),
});
describe("renderUi", () => {
  it.effect("renders the tree's HTML and state as data a load can return", () =>
    Effect.gen(function* () {
      const rendered = yield* renderUi(Greeting, { name: "Ada" }, { includeProps: true });

      expect(rendered.html).toContain("Hello, Ada");
      expect(R.keys(rendered)).toEqual(["html", "state", "head"]);
      // SvelteKit serialises load data with devalue: the render survives it.
      expect(devalue.parse(devalue.stringify(rendered))).toEqual(rendered);
      expect(rendered.state["~props"]).toEqual({ name: "Ada" });
    }),
  );

  it.effect("logs a child that failed on the server, and still renders", () =>
    Effect.gen(function* () {
      const logged: Array<unknown> = [];
      const rendered = yield* renderUi(Page, {}).pipe(
        Effect.provide(Logger.layer([Logger.make(({ message }) => logged.push(message))])),
      );

      expect(rendered.html).toContain("before");
      expect(rendered.html).toContain("fallback");
      expect(String(logged[0])).toContain("/Page/Broken");
    }),
  );
});
