import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import type * as Scope from "effect/Scope";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Component from "effect/ui/Component";
import type * as Renderer from "effect/ui/Renderer";
import type * as View from "effect/ui/View";
import * as BrowserHost from "effect/ui/html/BrowserHost";
import type * as Html from "effect/ui/html/Html";
import * as HtmlHydrate from "effect/ui/html/HtmlHydrate";
import { createRawSnippet, untrack, type Snippet } from "svelte";
import type { Attachment } from "svelte/attachments";
import { ambientRuntime } from "./internal/context.js";
import type { RuntimeLike } from "./internal/run.js";
import { syncProps, startMount } from "./internal/ui.js";
import * as ResultState from "./internal/result.svelte.js";

/**
 * The services an `effect/ui` root needs from the Svelte runtime: what its
 * component tree requires (`R`) and its `fallback` (`RF`) require, less the
 * `Html.Host` the browser host provides itself.
 */
export type UiServices<R, RF = never> = Exclude<R | RF, Html.Host>;

/**
 * Options for {@link useEffectUi}: `effect/ui`'s `BrowserHost.MountOptions`
 * (`onEmit`, `fallback`, `query`, `head`, `key`), and the runtime to run on.
 *
 * `head` defaults to `false` here, not `true` as for `BrowserHost.mount`: the
 * Svelte page owns the document head, so the mounted tree computes its head
 * but never writes `document.title` or head tags. Pass `head: true` for a
 * root that should own it.
 */
export interface UseEffectUiOptions<
  V extends View.Elements,
  Events,
  RR,
  RF = never,
> extends BrowserHost.MountOptions<V, RF, Events> {
  /**
   * Run against this runtime instead of the ambient one from
   * `provideRuntime`. It must provide every service the tree requires, such
   * as an `HttpClient`; the component's own domain Layers go on the
   * component with `Component.provide`.
   */
  readonly runtime?: RuntimeLike<RR>;
}

/** Options for {@link useEffectUiHydrate}: those of {@link useEffectUi}, less `key`. */
export interface UseEffectUiHydrateOptions<
  V extends View.Elements,
  Events,
  RR,
  RF = never,
> extends Omit<UseEffectUiOptions<V, Events, RR, RF>, "key"> {}

/**
 * Options for {@link effectUi}: those of {@link useEffectUi}, and callbacks
 * in place of the hook's `current`.
 */
export interface EffectUiOptions<
  V extends View.Elements,
  Events,
  RR,
  Model,
  Msg,
  Props,
  RF = never,
> extends UseEffectUiOptions<V, Events, RR, RF> {
  /**
   * Called with the root each time one is live: keep it to `send` it
   * messages or read its `model()`. It is closed when the element is
   * detached.
   */
  readonly onRoot?: (root: Renderer.Root<Model, Msg, Props>) => void;
  /** Called if the mount fails (a defect: `effect/ui` mounts have no typed errors). */
  readonly onFailure?: (cause: Cause.Cause<never>) => void;
}

/** What the mount hooks share: the root, and a way to message it. */
export interface UiRootHandle<Model, Msg, Props> {
  /**
   * The mounted root: `Initial` before the element is attached (and again
   * once it is detached), waiting while it mounts, `Success` with the root once it is live, and a `Failure` if
   * the mount failed. Read `root.model()` for its Model.
   */
  readonly current: AsyncResult.AsyncResult<Renderer.Root<Model, Msg, Props>>;
  /**
   * Sends `message` to the root, as if from outside the tree. Does nothing
   * until the root is live.
   */
  readonly send: (message: Msg) => void;
}

/** What {@link useEffectUi} returns. */
export interface UseEffectUiReturn<Model, Msg, Props> extends UiRootHandle<Model, Msg, Props> {
  /**
   * The attachment that mounts the tree into an element:
   * `<div {@attach app.attach}></div>`. The tree owns the element's
   * children, so leave it empty in the template.
   */
  readonly attach: Attachment;
}

/** What {@link useEffectUiHydrate} returns. */
export interface UseEffectUiHydrateReturn<Model, Msg, Props> extends UiRootHandle<
  Model,
  Msg,
  Props
> {
  /**
   * Renders the server's HTML in a `<div data-effect-ui>` and hydrates the
   * tree over it: `{@render app.view()}`.
   */
  readonly view: Snippet;
}

/**
 * The part of `HtmlServer.renderToHtml`'s result that hydration needs: the
 * HTML it rendered and the state the client adopts. Both are plain JSON, so
 * a SvelteKit load can return them.
 */
export interface ServerRendered {
  readonly html: string;
  readonly state: Renderer.State;
}

type Root<Model, Msg, Props> = Renderer.Root<Model, Msg, Props>;

/** The `effect/ui` mount options, with this package's `head: false` default. */
const mountOptionsOf = <V extends View.Elements, RF, Events>(
  options: BrowserHost.MountOptions<V, RF, Events>,
): BrowserHost.MountOptions<V, RF, Events> => ({ ...options, head: options.head ?? false });

/**
 * The state the two hooks share: the root as an `AsyncResult`, the props
 * kept in step with it, and a `start` that mounts one root.
 */
function makeRootState<Model, Msg, Props, RR>(runtime: RuntimeLike<RR>, props: () => Props) {
  const result = ResultState.makeResult<Root<Model, Msg, Props>, never>();
  let live: Option.Option<Root<Model, Msg, Props>> = Option.none();
  const sync = syncProps<Props, Root<Model, Msg, Props>>(untrack(props), (root, next) =>
    root.setProps(next),
  );

  // Hands each change of the props to the live root, without remounting it.
  $effect(() => {
    const next = props();
    untrack(() => sync.set(next));
  });

  // Each mount is one generation: a stopped mount's fiber settles after the
  // next one has started, and must not touch the newer root's state.
  let generation = 0;

  const start = (
    mount: (
      props: Effect.Effect<Props>,
    ) => Effect.Effect<Root<Model, Msg, Props>, never, RR | Scope.Scope>,
  ): (() => void) =>
    untrack(() => {
      const mine = ++generation;
      const current = () => generation === mine;
      result.startWaiting();
      const mountedWith = sync.latest();
      const stop = startMount(runtime, mount(Effect.succeed(mountedWith)), {
        onRoot: (root) => {
          if (!current()) return;
          live = Option.some(root);
          sync.attach(root, mountedWith);
          result.succeed(root);
        },
        onFailure: (cause) => {
          if (!current()) return;
          live = Option.none();
          sync.detach();
          result.failCause(cause);
        },
      });
      return () => {
        if (current()) {
          generation += 1;
          live = Option.none();
          sync.detach();
          result.reset();
        }
        stop();
      };
    });

  return {
    start,
    get current() {
      return result.current;
    },
    send: (message: Msg) => {
      if (Option.isSome(live)) live.value.send(message);
    },
  };
}

/**
 * Mounts an [`effect/ui`](https://effect.website) component tree inside a
 * Svelte component, for the life of the element it is attached to.
 *
 * Attach `attach` to an empty element. The tree mounts when the element is
 * attached and is torn down when it is detached or the component is
 * destroyed: the mount's fiber is interrupted, which closes its scope and
 * with it the tree's Commands, Subscriptions and `Component.provide`d
 * Layers. A change to the props getter's reactive inputs reaches the root
 * through `setProps`, as a parent's would, without remounting it.
 *
 * The tree runs on the ambient runtime from `provideRuntime` (or the
 * `runtime` option), which must provide the services the tree requires.
 * Mounting is client-only: during SSR the element renders empty. For a
 * server-rendered tree, use {@link useEffectUiHydrate}.
 *
 * For a mount with no hook, see {@link effectUi}.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useEffectUi } from "@thomasfosterau/effect-svelte/EffectUi";
 *   import { provideRuntime } from "@thomasfosterau/effect-svelte/Runtime";
 *   import { Counter } from "./Counter.js";
 *
 *   provideRuntime();
 *   let start = $state(0);
 *   const counter = useEffectUi(Counter, () => ({ start }), {
 *     onEmit: (event) => console.log(event),
 *   });
 * </script>
 *
 * <div {@attach counter.attach}></div>
 * ```
 */
export function useEffectUi<
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RF = never,
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any> &
    BrowserHost.HtmlRoot<V>,
  props: () => Props,
  options: UseEffectUiOptions<V, Events, UiServices<R, RF>, RF> = {},
): UseEffectUiReturn<Model, Msg, Props> {
  const { runtime: runtimeOption, ...mountOptions } = options;
  const runtime = runtimeOption ?? ambientRuntime<UiServices<R, RF>>();
  const state = makeRootState<Model, Msg, Props, UiServices<R, RF>>(runtime, props);

  return {
    attach: (element) =>
      state.start((resolved) =>
        BrowserHost.mountEffect(component, resolved, element, mountOptionsOf(mountOptions)),
      ),
    get current() {
      return state.current;
    },
    send: state.send,
  };
}

/**
 * Renders an `effect/ui` component tree that the server rendered with
 * `HtmlServer.renderToHtml` (or `renderUi` from
 * `@thomasfosterau/effect-sveltekit/server`), and hydrates it in the browser.
 *
 * `{@render app.view()}` puts the server's HTML in a `<div data-effect-ui>`,
 * in the server render and in the browser alike, and the browser then adopts
 * those nodes, Models and query results instead of building them. Pass the
 * props the server rendered with; later changes reach the root as for
 * {@link useEffectUi}. When `rendered` changes (a new page's load data), the
 * old tree is torn down and the new HTML hydrated in its place.
 *
 * Lifecycle, runtime and options are as for {@link useEffectUi}, except
 * `key`, which hydration reads from the server's state.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useEffectUiHydrate } from "@thomasfosterau/effect-svelte/EffectUi";
 *   import { NoteView } from "$lib/NoteView.js";
 *
 *   let { data } = $props();
 *   const note = useEffectUiHydrate(NoteView, () => data.ui, () => ({ id: data.id }));
 * </script>
 *
 * {@render note.view()}
 * ```
 */
export function useEffectUiHydrate<
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RF = never,
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any> &
    BrowserHost.HtmlRoot<V>,
  rendered: () => ServerRendered,
  props: () => Props,
  options: UseEffectUiHydrateOptions<V, Events, UiServices<R, RF>, RF> = {},
): UseEffectUiHydrateReturn<Model, Msg, Props> {
  const { runtime: runtimeOption, ...mountOptions } = options;
  const runtime = runtimeOption ?? ambientRuntime<UiServices<R, RF>>();
  const state = makeRootState<Model, Msg, Props, UiServices<R, RF>>(runtime, props);

  const view = $derived.by(() => {
    const { html, state: serverState } = rendered();
    return createRawSnippet(() => ({
      render: () => `<div data-effect-ui>${html}</div>`,
      setup: (element) =>
        state.start((resolved) =>
          HtmlHydrate.hydrateEffect(
            component,
            resolved,
            element,
            serverState,
            mountOptionsOf(mountOptions),
          ),
        ),
    }));
  });

  return {
    get view() {
      return view;
    },
    get current() {
      return state.current;
    },
    send: state.send,
  };
}

/** Whether `props` is a getter rather than the props themselves. */
const isGetter = <Props>(props: Props | (() => Props)): props is () => Props =>
  Predicate.isFunction(props);

/**
 * An attachment that mounts an [`effect/ui`](https://effect.website)
 * component tree into the element it is attached to, with no hook first:
 * `<div {@attach effectUi(Counter, () => ({ start }))}></div>`.
 *
 * Lifecycle and runtime are as for {@link useEffectUi}: the tree mounts when
 * the element is attached and is closed when it is detached, on the runtime
 * from `provideRuntime` (or the `runtime` option).
 *
 * Pass the props as a getter to keep the tree across prop changes: a change
 * to the getter's reactive inputs reaches the root through `setProps`. Props
 * passed as a value are read where the attachment is created, so Svelte
 * makes a new attachment when they change, and the tree remounts with a
 * fresh Model.
 *
 * There is no handle to read: `onRoot` receives the root to message, and
 * `onFailure` a failed mount. Use {@link useEffectUi} for a reactive
 * `current`.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { effectUi } from "@thomasfosterau/effect-svelte/EffectUi";
 *   import { provideRuntime } from "@thomasfosterau/effect-svelte/Runtime";
 *   import { Counter } from "./Counter.js";
 *
 *   provideRuntime();
 *   let start = $state(0);
 * </script>
 *
 * <div {@attach effectUi(Counter, () => ({ start }))}></div>
 * ```
 */
export function effectUi<
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RF = never,
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any> &
    BrowserHost.HtmlRoot<V>,
  props: Props | (() => Props),
  options: EffectUiOptions<V, Events, UiServices<R, RF>, Model, Msg, Props, RF> = {},
): Attachment {
  const { runtime: runtimeOption, onRoot, onFailure, ...mountOptions } = options;
  const read = isGetter(props) ? props : () => props;
  return (element) =>
    untrack(() => {
      const runtime = runtimeOption ?? ambientRuntime<UiServices<R, RF>>();
      const sync = syncProps<Props, Root<Model, Msg, Props>>(read(), (root, next) =>
        root.setProps(next),
      );
      if (isGetter(props)) {
        // Hands each change of the props to the live root, without remounting it.
        $effect(() => {
          const next = props();
          untrack(() => sync.set(next));
        });
      }
      const mountedWith = sync.latest();
      const stop = startMount(
        runtime,
        BrowserHost.mountEffect(
          component,
          Effect.succeed(mountedWith),
          element,
          mountOptionsOf(mountOptions),
        ),
        {
          onRoot: (root) => {
            sync.attach(root, mountedWith);
            onRoot?.(root);
          },
          onFailure: (cause) => {
            sync.detach();
            if (!Cause.hasInterruptsOnly(cause)) onFailure?.(cause);
          },
        },
      );
      return () => {
        sync.detach();
        stop();
      };
    });
}
