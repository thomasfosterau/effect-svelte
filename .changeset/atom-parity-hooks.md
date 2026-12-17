---
"@thomasfosterau/effect-svelte": minor
---

Atom-binding parity with `@effect/atom-react`. New hooks on the existing registry plumbing: `useAtomSet` (value/updater writes, plus `"promise"` / `"promiseExit"` modes for `AsyncResult` atoms like `Atom.fn`), `useAtomRefresh`, `useAtomMount`, `useAtomSubscribe` (with `immediate`), `useAtomInitialValues`, the `AtomRef` hooks `useAtomRef` / `useAtomRefProp` / `useAtomRefPropValue` (getter-based handles; `current` is `bind:value`-able on writable refs), `useAtomPromise` (a `{#await}` / `<svelte:boundary>` promise of an `AsyncResult` atom), and `ScopedAtom.make` (one atom instance per component subtree via Svelte context, `provide` / `use`). Same names and semantics as the React package, with getters instead of return values.
