---
"@thomasfosterau/effect-svelte": minor
"@thomasfosterau/effect-sveltekit": minor
---

Mount `effect/ui` component trees in Svelte, and require `effect` 4.2 (the `effect` and `@effect/platform-node` peers are now `^4.2.0`), the release that added `effect/ui`.

`@thomasfosterau/effect-svelte` adds `effectUi`, a standalone attachment (`<div {@attach effectUi(Counter, () => props)}>`) that mounts a tree on the ambient runtime, hands prop changes to the live root and closes the tree when the element goes; `useEffectUi`, the same as a hook with a reactive `current`, `send` and `onEmit`; and `useEffectUiHydrate`, which renders server HTML and hydrates it. `@thomasfosterau/effect-sveltekit/server` adds `renderUi`, which renders a tree in a server `load` for `useEffectUiHydrate`.
