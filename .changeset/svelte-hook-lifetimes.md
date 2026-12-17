---
"@thomasfosterau/effect-svelte": minor
---

Hook fixes for scopes, refs and debounced search.

- `useScope` and `useScopeCallback` close the component's scope in the background on unmount instead of with `runSync`, so an asynchronous finalizer or a fiber forked into the scope no longer throws `AsyncFiberError` from the teardown. Finalizers may still be running when `unmount()` returns; a failing one is logged.
- `useWritableRef(...).update(f)` runs `SubscriptionRef.update` on the ref, so a write made elsewhere that has not reached `current` yet is no longer overwritten. `f` also runs on `current` for the immediate local value, so it may run twice and should be pure.
- `useWritableRef` keeps the ref's value as is (`$state.raw`) instead of a deep reactive copy, so `current` is the ref's own value. Mutating it in place (`current.items.push(x)`, `bind:value={settings.current.name}`) never reached the ref and now no longer re-renders either: replace the value through `current`, `set` or `update` (`settings.update((s) => ({ ...s, name }))`).
- `useDebouncedSearch` catches a defect in `search` (or a throwing `errorMessage`): the search shows `error: "Search failed."`, the defect is logged, and the next query searches again, where before the hook stayed `pending` for good. Its state has a new `failure` field with the failed search's whole `Cause`, and `DebouncedSearchState` / `UseDebouncedSearchReturn` take the error type as an optional second parameter.
