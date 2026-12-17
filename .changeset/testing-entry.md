---
"@thomasfosterau/effect-svelte": minor
---

Add a `./testing` entry for hook and component tests (#326):

- `renderWithRuntime(component, { props, layer?, runtime?, atomRegistry? })` mounts into a fresh element under `document.body` and provides the runtime through Svelte context (`mount`'s `context` map) — `runtime` when given, else the test's ambient Effect context merged with `layer`, so under `it.effect` the ambient `TestClock` drives hook sleeps. The mount is scoped and unmounts on scope close.
- `flushEffects` drains the Effect scheduler + Svelte `tick()` in bounded macrotask rounds (no wall-clock waits); `text` / `query` are `data-testid` helpers.
- The context keys are now explicit symbols (`runtimeContextKey`, `atomRegistryContextKey`, internal) so tests can provide them without a wrapper component.
- `DebouncedSearch` test fixture's `runtime` prop is now optional (falls back to the ambient context); new `tests/dom/testing-entry.test.ts` drives `useDebouncedSearch` on the `TestClock` with no real sleeps. Migrating the remaining DOM suites onto the entry is a follow-up.
- Docs: "Testing hooks and components" section in `docs/effect-svelte.md`.
