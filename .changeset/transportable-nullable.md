---
"@thomasfosterau/effect-sveltekit": patch
---

`Transportable` accepts `null` and `undefined` inside a union (`string | null`), which it rejected as a symbol.
