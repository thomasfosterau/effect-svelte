/**
 * Server rendering for [`effect/ui`](https://effect.website) component trees
 * in SvelteKit: {@link renderUi} renders a tree in a server `load`, and the
 * page hydrates it with `useEffectUiHydrate` from
 * `@thomasfosterau/effect-svelte/ui`.
 *
 * A separate entry because `effect/ui` needs `effect` 4.2 or later; the other
 * entries still work with any `effect` 4. Universal code, but meant for the
 * server: run it from a `serverLoad`.
 */

import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as Component from "effect/ui/Component";
import type * as Renderer from "effect/ui/Renderer";
import type * as View from "effect/ui/View";
import type * as BrowserHost from "effect/ui/html/BrowserHost";
import type * as Html from "effect/ui/html/Html";
import * as HtmlServer from "effect/ui/html/HtmlServer";

/**
 * A server-rendered `effect/ui` tree, as a load returns it: the HTML, the
 * state the browser adopts, and the tags of the tree's head. All three are
 * plain data, so SvelteKit serialises them into the page.
 *
 * Read data is public: `state` carries every settled query result, and the
 * root's props when rendered with `includeProps`.
 */
export interface RenderedUi {
  readonly html: string;
  readonly state: Renderer.State;
  /**
   * The `<title>`, meta and link tags the tree's head folded to. Put them in
   * `<svelte:head>{@html data.ui.head}</svelte:head>` when the tree owns the
   * page's head; leave them out when the Svelte page does.
   */
  readonly head: string;
}

/** Options for {@link renderUi}: those of `HtmlServer.renderToHtml`. */
export interface RenderUiOptions {
  /**
   * One deadline for the whole render (default 500 ms). Layers and fetches
   * that miss it render their `fallback` and finish in the browser.
   */
  readonly budget?: Duration.Input;
  /** The root's key, for more than one render of the same root on a page. */
  readonly key?: string;
  /** Mark the state static, for HTML prerendered or held in a CDN. */
  readonly static?: boolean;
  /** Ship the root's props in `state`, for `HtmlHydrate.decodeProps`. */
  readonly includeProps?: boolean;
}

/**
 * Renders an `effect/ui` component tree to HTML on the server, for a
 * SvelteKit page to hydrate with `useEffectUiHydrate`. Never fails: a child
 * that fails renders its `fallback` and is rebuilt in the browser, and each
 * such failure is logged as a warning with its instance's path.
 *
 * It requires what the tree requires, less the `Html.Host` it provides, so
 * run it where those services are: in `serverLoad` for SvelteKit's own, or
 * the `serverLoad` of an app runtime made with `makeServerRuntime` for the
 * app's. Requires `effect` 4.2 or later.
 *
 * @example
 * ```ts
 * // src/routes/notes/[id]/+page.server.ts
 * import { serverLoad } from "@thomasfosterau/effect-sveltekit/server";
 * import { renderUi } from "@thomasfosterau/effect-sveltekit/ui";
 * import { Effect } from "effect";
 * import { NoteView } from "$lib/NoteView.js";
 *
 * export const load = serverLoad((event) =>
 *   Effect.map(renderUi(NoteView, { id: event.params.id }), (ui) => ({ ui, id: event.params.id })),
 * );
 * ```
 */
export const renderUi = <
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RP = never,
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any> &
    BrowserHost.HtmlRoot<V>,
  props: Component.PropsInput<Props, never, RP>,
  options: RenderUiOptions = {},
): Effect.Effect<RenderedUi, never, Exclude<R | RP, Html.Host>> =>
  HtmlServer.renderToHtml(component, props, options).pipe(
    Effect.tap(({ failures }) =>
      Effect.forEach(
        failures,
        (failure) =>
          Effect.logWarning(
            `effect/ui: ${failure.path} failed on the server and will be rebuilt in the browser`,
            failure.cause,
          ),
        { concurrency: 1, discard: true },
      ),
    ),
    Effect.map(({ html, state, head }) => ({ html, state, head })),
  );
