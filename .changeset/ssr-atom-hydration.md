---
"@thomasfosterau/effect-svelte": minor
---

SSR rendering and hydration of atoms. `useAtomResult` / `useAtom` gain an `ssr` option (`"never" | "serializable" | "always"`, default `"serializable"`): with a per-request registry in scope (`provideAtomRegistry(makeAtomRegistry())` in a root component), `Atom.serializable` atoms are evaluated on the server — honouring `Atom.withServerValue` — and render their values into the SSR HTML. The new `AtomHydration.boundary(registry, { encodeInitialAs })` dehydrates the registry after the render pass into Svelte's `hydratable("effect-svelte/atoms", …)` head entry; in the browser `Hydration.hydrate` preloads the values before the first atom read, so `skipInitialRun` atoms keep their server value instead of re-running their effect, and `encodeInitialAs: "promise"` streams still-pending atoms without a refetch. Non-serializable atoms keep `initial(true)` on the server, and concurrent SSR requests never share a registry.
