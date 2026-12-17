---
"@thomasfosterau/effect-sveltekit": patch
---

Lint and test nits (#355):

- `vitest/expect-expect` now also recognises `it.effect` / `it.effect.each` / `it.live` / `it.live.each` via `additionalTestBlockFunctions`, so an Effect test with no assertion fails lint like any other test.
- Stronger assertions: `request-services` reads `cookies.get("s")` instead of checking `toBeDefined`; `streamed-load` asserts the deferred promise rejects with `"boom"`; `config` builds and reads a value through the merged layer; `response-headers` pins the encoded marker to `1`.
- `noUncheckedIndexedAccess` is on in all three tsconfigs; the index-signature call sites it flagged in the sveltekit tests now narrow with `assert`.
