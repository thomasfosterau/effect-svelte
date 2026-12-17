---
"@thomasfosterau/effect-svelte": patch
"@thomasfosterau/effect-sveltekit": patch
---

Drop the effect 4.0.x compatibility shims now that the peer floor is `^4.2.0`: the internal `failQueueOnSetupError` helper (and its `Stream.callback` call sites in `Store.toStream`, `realtime` and `app-state`) is removed because `Stream.callback` has forwarded a failed setup's cause itself since effect 4.0.2, and the comments citing the old `^4.0.0` floor are reworded. No public API change.
