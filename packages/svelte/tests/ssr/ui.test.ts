/**
 * On the server, `useEffectUiHydrate` renders the server's HTML in its
 * `data-effect-ui` container, and `useEffectUi` leaves its element empty.
 */
import { it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HtmlServer from "effect/ui/html/HtmlServer";
import { render } from "svelte/server";
import { describe, expect } from "vite-plus/test";
import UiHydrate from "../dom/UiHydrate.svelte";
import UiMount from "../dom/UiMount.svelte";
import { Counter } from "../dom/ui-counter.js";
import { Multiplier } from "../dom/service.js";

const runtime = Context.make(Multiplier, { factor: 7 });

describe("effect/ui on the server", () => {
  it.effect("renders the server's HTML for hydration", () =>
    Effect.gen(function* () {
      const { html, state } = yield* HtmlServer.renderToHtml(Counter, {
        start: 3,
        label: "server",
      }).pipe(Effect.provideService(Multiplier, { factor: 0 }));

      const out = yield* Effect.tryPromise(async () =>
        render(UiHydrate, {
          props: { runtime, rendered: { html, state }, start: 3, label: "server" },
        }),
      );

      expect(out.body).toContain(`<div data-effect-ui>${html}</div>`);
      expect(html).toContain(">3</span>");
    }),
  );

  it.effect("leaves a client-only mount's element empty", () =>
    Effect.gen(function* () {
      const out = yield* Effect.tryPromise(async () =>
        render(UiMount, {
          props: { runtime, start: 1, label: "x", onEmit: () => {}, expose: () => {} },
        }),
      );

      expect(out.body).toContain('<div data-testid="host"></div>');
      expect(out.body).toContain("Initial");
    }),
  );
});
