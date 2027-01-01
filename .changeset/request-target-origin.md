---
"@thomasfosterau/effect-sveltekit": patch
---

The adapter keeps the app's origin whatever the request target is. A path that starts with `//`, such as `//evil.example/account`, was read as a URL on `evil.example`, in spite of `ORIGIN`, so SvelteKit's check for cross-site form posts could pass for a post from that site.
