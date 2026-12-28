---
"@thomasfosterau/effect-sveltekit": patch
---

Remote functions now type-check their output against the registered `transport` hook, like `serverLoad` and `action` already did. When `Register` is augmented with the app's `transport`, the handler's success type of `query`, `query.batch`, `form`, `command` and `prerender` (the standalone exports and the `withRuntime` factories) must be transportable — a class instance with methods, an `Effect`, a `Redacted` or an Effect data type with no registered transporter is now a compile-time error instead of a runtime "Cannot stringify arbitrary non-POJOs". Without an augmented `Register`, nothing is checked and behaviour is unchanged.
