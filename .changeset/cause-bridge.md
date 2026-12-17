---
"@thomasfosterau/effect-svelte": minor
---

Keep the `Cause` across the `{#await}` / `<svelte:boundary>` bridge (#325): `useQueryPromise` and `useLiveStream` take `reject: "error" | "cause"` (default `"error"`, unchanged behaviour). With `"cause"` the promise rejects with a new exported `EffectCauseRejection<E>` — a tagged error carrying the whole `Cause`, with `message` = `Cause.pretty(cause)`, matching effect-sveltekit's server-side `EffectCauseError` shape. A new exported `matchRejection(error, cases)` helper routes a bridge rejection to `onFailure` / `onDefect` / `onInterrupt` / `onOther`.
