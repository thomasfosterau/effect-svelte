/**
 * `useEffectUiHydrate` renders the HTML `HtmlServer.renderToHtml` produced and
 * adopts it: the server's nodes and Model stay, and become interactive.
 */
import { it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as HtmlServer from "effect/ui/html/HtmlServer";
import { flushSync, mount, unmount } from "svelte";
import { beforeEach, describe, expect, vi } from "vite-plus/test";
import type { ServerRendered } from "../../src/EffectUi.svelte.js";
import UiHydrate from "./UiHydrate.svelte";
import { text } from "./helpers.js";
import { Counter, watched } from "./ui-counter.js";
import { Multiplier } from "./service.js";

const services = Context.make(Multiplier, { factor: 7 });

const render = (start: number, label: string) =>
  HtmlServer.renderToHtml(Counter, { start, label }).pipe(
    Effect.provideService(Multiplier, { factor: 0 }),
    Effect.map(({ html, state }): ServerRendered => ({ html, state })),
  );

const waitFor = (assertion: () => void) => Effect.tryPromise(() => vi.waitFor(assertion));

beforeEach(() => {
  watched.factor = 0;
  watched.closed = 0;
});

describe("useEffectUiHydrate", () => {
  it.live("adopts the server's nodes and Model, then runs the tree", () =>
    Effect.gen(function* () {
      const rendered = yield* render(5, "server");
      const target = document.createElement("div");
      document.body.appendChild(target);
      const props = $state({ runtime: services, rendered, start: 5, label: "server" });
      const component = mount(UiHydrate, { target, props });
      flushSync();

      const root = target.querySelector("[data-effect-ui]");
      const count = root?.querySelector('[data-testid="count"]');
      expect(count?.textContent).toBe("5");

      yield* waitFor(() => expect(text(target, "tag")).toEqual(Option.some("Success")));
      yield* waitFor(() => expect(watched.factor).toBe(7));
      expect(target.querySelector('[data-testid="count"]')).toBe(count);

      target.querySelector<HTMLButtonElement>('[data-testid="increment"]')?.click();
      yield* waitFor(() => expect(text(target, "count")).toEqual(Option.some("6")));

      yield* Effect.tryPromise(() => unmount(component));
      yield* waitFor(() => expect(watched.closed).toBe(1));
      target.remove();
    }),
  );

  it.live("replaces the tree when the server render changes", () =>
    Effect.gen(function* () {
      const target = document.createElement("div");
      document.body.appendChild(target);
      const props = $state({
        runtime: services,
        rendered: yield* render(1, "one"),
        start: 1,
        label: "one",
      });
      const component = mount(UiHydrate, { target, props });
      flushSync();
      yield* waitFor(() => expect(text(target, "tag")).toEqual(Option.some("Success")));
      yield* waitFor(() => expect(watched.factor).toBe(7));

      const next = yield* render(9, "nine");
      props.rendered = next;
      props.start = 9;
      props.label = "nine";
      flushSync();

      expect(target.querySelectorAll("[data-effect-ui]")).toHaveLength(1);
      expect(text(target, "count")).toEqual(Option.some("9"));
      yield* waitFor(() => expect(watched.closed).toBe(1));
      yield* waitFor(() => expect(text(target, "tag")).toEqual(Option.some("Success")));
      expect(text(target, "label")).toEqual(Option.some("nine"));

      yield* Effect.tryPromise(() => unmount(component));
      target.remove();
    }),
  );
});
