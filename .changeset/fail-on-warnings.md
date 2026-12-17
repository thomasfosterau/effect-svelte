---
"@thomasfosterau/effect-svelte": patch
"@thomasfosterau/effect-sveltekit": patch
---

Gate CI on svelte-check warnings (#353): `packages/svelte`'s `check` is now `svelte-check --fail-on-warnings` — the 18 `state_referenced_locally` warnings in the mount-once test fixtures (`tests/dom/*.svelte`, `tests/ssr/Seed.svelte`) are resolved by reading the props through `untrack`, which states the deliberate initial-value capture. `packages/sveltekit` has no `.svelte` files, so svelte-check's `--fail-on-warnings` trips on its own "no svelte files" notice; its `check` is `tsc6 --noEmit -p tsconfig.json` instead (same type gate for the `.ts` sources, no spurious warning).
