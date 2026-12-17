---
"@thomasfosterau/effect-svelte": minor
"@thomasfosterau/effect-sveltekit": patch
---

Small cleanups from the architecture audit (#350).

effect-svelte:

- Remove the deprecated aliases `reactiveQuery` / `reactiveStream` / `reactiveMutation` and the type aliases `ReactiveOptions` / `ReactiveQueryReturn` / `ReactiveStreamReturn` / `ReactiveMutationReturn` / `DerivedReturn`, whose removal date (the next minor after 0.5.0) has long passed: use the `useReactive*` hooks and `Use*` types. The alias test is removed with them.
- Remove the static-only `SvelteRuntime` class: `extend(layer)` was `ManagedRuntime.make(Layer.merge(Layer.empty, layer))`, i.e. plain `ManagedRuntime.make(layer)`. `defaultSvelteRuntime` stays; build custom runtimes with `ManagedRuntime.make(layer)` and pass them to `provideRuntime()`.
- `trackFiber` now uses `fiber.addObserver` instead of forking a second fiber to `Fiber.await` the first, saving a fiber and a scheduler hop per hook run.
- `useDebouncedSearch` shuts its query `Queue` down on unmount, so the stream's consumer is ended and nothing is left offering into a dead queue.

effect-sveltekit:

- Remove the unused public `SvelteKitRuntime.baseLayer` (`Layer.empty`).
