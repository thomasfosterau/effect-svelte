---
"@thomasfosterau/effect-svelte": minor
"@thomasfosterau/effect-sveltekit": minor
---

Mount `effect/ui` component trees in Svelte. `@thomasfosterau/effect-svelte/ui` adds `useEffectUi`, an attachment that mounts a tree into an element on the Svelte runtime, hands prop changes to the live root and closes the tree on unmount, and `useEffectUiHydrate`, which renders server HTML and hydrates it. `@thomasfosterau/effect-sveltekit/ui` adds `renderUi`, which renders a tree in a server `load` for `useEffectUiHydrate`. Both entries need `effect` 4.2 or later; the other entries still accept any `effect` 4.
