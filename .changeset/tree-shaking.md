---
"@thomasfosterau/effect-svelte": patch
"@thomasfosterau/effect-sveltekit": patch
---

Bundlers now drop the parts of the library an app doesn't use: the calls each module makes while loading are marked pure.
