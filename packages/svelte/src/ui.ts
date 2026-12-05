/**
 * Mount [`effect/ui`](https://effect.website) component trees inside Svelte
 * components: {@link useEffectUi} for a client-side mount, and
 * {@link useEffectUiHydrate} to hydrate a tree the server rendered.
 *
 * A separate entry (`@thomasfosterau/effect-svelte/ui`) because `effect/ui`
 * needs `effect` 4.2 or later; the root entry still works with any `effect` 4.
 */
export {
  useEffectUi,
  useEffectUiHydrate,
  type ServerRendered,
  type UiRootHandle,
  type UiServices,
  type UseEffectUiHydrateOptions,
  type UseEffectUiHydrateReturn,
  type UseEffectUiOptions,
  type UseEffectUiReturn,
} from "./ui.svelte.js";
