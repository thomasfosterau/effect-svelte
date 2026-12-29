# Effect UI in Svelte and SvelteKit

[`effect/ui`](https://github.com/Effect-TS/effect/tree/main/packages/effect/ai-docs/src/90_ui) is Effect's frontend framework: a component is Schemas for its props, Model and messages, a pure `update` and `view`, and Commands that run as Effects. Two entries put an `effect/ui` tree inside a Svelte page:

| Export               | From                                      | Use it to                                                                    |
| -------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| `effectUi`           | `@thomasfosterau/effect-svelte`           | Mount a tree into an element with an attachment, no hook needed              |
| `useEffectUi`        | `@thomasfosterau/effect-svelte`           | The same as a hook, with a reactive `current` and `send`                     |
| `useEffectUiHydrate` | `@thomasfosterau/effect-svelte`           | Show a tree the server rendered, then hydrate it in the browser              |
| `renderUi`           | `@thomasfosterau/effect-sveltekit/server` | Render a tree to HTML in a SvelteKit server `load`, for `useEffectUiHydrate` |

`effect/ui` arrived in `effect` 4.2, which both packages require. It also needs `strict` and `exactOptionalPropertyTypes` in `tsconfig.json`.

- [Mounting a tree with an attachment](#mounting-a-tree-with-an-attachment)
- [Mounting a tree with a hook](#mounting-a-tree-with-a-hook)
- [Server rendering in SvelteKit](#server-rendering-in-sveltekit)
- [Lifecycle](#lifecycle)
- [Services and Layers](#services-and-layers)
- [The document head](#the-document-head)

## Mounting a tree with an attachment

```svelte
<script lang="ts">
  import { effectUi } from "@thomasfosterau/effect-svelte/EffectUi";
  import { provideRuntime } from "@thomasfosterau/effect-svelte/Runtime";
  import { Counter } from "$lib/Counter.js";

  provideRuntime();
  let { start } = $props();
</script>

<div {@attach effectUi(Counter, () => ({ start }))}></div>
```

`effectUi` needs no hook: it reads the runtime from `provideRuntime` itself (or takes a `runtime` option) and mounts when the element is attached.

- **Props as a getter** (`() => ({ start })`) keep the tree across changes: the new props reach the live root through `setProps`, and its Model survives.
- **Props as a value** (`{ start }`) are read where Svelte evaluates the attachment, so a change makes a new attachment: the old tree closes and a new one mounts with a fresh Model. Use it for props that identify the tree, the way a `{#key}` block would.
- **No handle.** `onRoot` receives the root once it is live (keep it to `send` messages or read `model()`), `onFailure` a failed mount, and `onEmit` the root's events. Reach for `useEffectUi` when the page needs a reactive `current` to render from.

## Mounting a tree with a hook

```svelte
<script lang="ts">
  import { useEffectUi } from "@thomasfosterau/effect-svelte/EffectUi";
  import { provideRuntime } from "@thomasfosterau/effect-svelte/Runtime";
  import { Counter, CounterMessage } from "$lib/Counter.js";

  provideRuntime();
  let { start } = $props();

  const counter = useEffectUi(Counter, () => ({ start }), {
    onEmit: (event) => console.log(event),
  });
</script>

<div {@attach counter.attach}></div>
<button onclick={() => counter.send(CounterMessage.Reset())}>Reset from Svelte</button>
```

`attach` is a Svelte [attachment](https://svelte.dev/docs/svelte/@attach): put it on an empty element, which the tree then owns. `current` is an `AsyncResult` of the mounted `Renderer.Root` (its `model()`, `send`, `setProps`), and `send` messages the root once it is live. The other options are `effect/ui`'s `BrowserHost.MountOptions`: `onEmit`, `fallback`, `query`, `key` and `head`.

Mounting is client-only, as attachments are: during SSR the element renders empty and the tree appears once the page hydrates. For HTML on the first paint, render on the server.

## Server rendering in SvelteKit

A SvelteKit page can render the tree on the server, ship its HTML and state in the load data, and hydrate it in the browser, so the tree is visible before any JavaScript runs and keeps its server Model and query results.

```ts
// src/routes/notes/[id]/+page.server.ts
import { renderUi } from "@thomasfosterau/effect-sveltekit/server/EffectUi";
import { serverLoad } from "@thomasfosterau/effect-sveltekit/server/Route";
import { Effect } from "effect";
import { NoteView } from "$lib/NoteView.js";

export const load = serverLoad((event) =>
  Effect.map(renderUi(NoteView, { id: event.params.id }), (ui) => ({ ui, id: event.params.id })),
);
```

```svelte
<!-- src/routes/notes/[id]/+page.svelte -->
<script lang="ts">
  import { useEffectUiHydrate } from "@thomasfosterau/effect-svelte/EffectUi";
  import { NoteView } from "$lib/NoteView.js";

  let { data } = $props();
  const note = useEffectUiHydrate(
    NoteView,
    () => data.ui,
    () => ({ id: data.id }),
  );
</script>

{@render note.view()}
```

`renderUi` runs `HtmlServer.renderToHtml` and keeps the parts that are plain data (`html`, `state`, `head`), so SvelteKit can serialise them. It never fails: a child that fails on the server renders its `fallback`, is logged as a warning, and is rebuilt in the browser. Its options are `renderToHtml`'s: `budget` (500 ms by default) bounds how long the render waits on Layers and fetches, and `includeProps` ships the props for `HtmlHydrate.decodeProps`.

`{@render note.view()}` writes the HTML into a `<div data-effect-ui>` in the server render, and in the browser `effect/ui` adopts those nodes instead of building them. Pass the props the server rendered with. On a client-side navigation the new load data arrives, the old tree is closed and the new HTML is hydrated in its place.

Keep `renderUi` in a server `load` (`+page.server.ts`): the state it returns is public, so render only what the page may show.

## Lifecycle

These hold for all three mounts.

- **Mount.** The tree mounts when the element is attached (or the snippet rendered), in a fiber on the Svelte runtime, with a `Scope` of its own.
- **Props.** The props getter is tracked: when its reactive inputs change, the new props reach the live root through `setProps`, as a parent's would. The Model survives; nothing remounts. A change made while the tree is still mounting is delivered once it is live.
- **Unmount.** When the element is detached or the component destroyed, the fiber is interrupted, which closes the scope and with it the tree's Commands, Subscriptions, mounts and `Component.provide`d Layers. The hooks' `current` returns to `Initial`.

## Services and Layers

The tree runs on the ambient runtime from `provideRuntime` (or the `runtime` option), which must provide what the tree requires, less the `Html.Host` the browser host provides itself. Follow `effect/ui`'s split: a component provides its own domain Layers with `Component.provide`, and the Svelte runtime provides platform services such as `FetchHttpClient.layer`:

```ts
const runtime = ManagedRuntime.make(FetchHttpClient.layer);
```

On the server, `renderUi` requires the same services from the load: `serverLoad` gives SvelteKit's, and an app runtime made with `makeServerRuntime` gives the app's.

## The document head

The Svelte page owns `<head>`, so every mount here uses `head: false`: the tree computes its head but never writes `document.title` or head tags. Pass `head: true` to let a tree own it. On the server, `renderUi` returns the tree's head tags as `head`; put them in `<svelte:head>{@html data.ui.head}</svelte:head>` when the tree should set the title.

Routing stays with SvelteKit: a tree mounted in a page doesn't need `effect/ui`'s `Router`.
