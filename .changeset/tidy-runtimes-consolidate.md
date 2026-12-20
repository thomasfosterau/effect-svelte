---
"@thomasfosterau/effect-sveltekit": minor
---

Consolidate the SvelteKit server wrappers on `RequestRuntimeProvider` and one shared exit-settlement path. `makeServerRuntime` now delegates `serverLoad`, `action`, `actions` and `endpoint` to `makeRuntimeAdapter`, while its hooks and direct runs use the same provider. Standalone wrappers, default remote functions and `effectKit()` auto-wrappers share the default runtime and their corresponding explicit wrappers. Request-scoped execution has regression coverage against allocating an undisposed `ManagedRuntime`.

**Breaking behavior:** untranslated failures from `makeServerRuntime(...).endpoint` and auto-wrapped endpoints now produce the shared logged 500 JSON response instead of rejecting with `EffectCauseError`. SvelteKit control flow and configured translators still throw. `ServerRuntime.endpoint` gains the same `{ exposeErrors?: boolean }` option as the other endpoint wrappers, and `ServerRuntime` inherits its wrapper signatures from `RuntimeAdapter`; no public export is removed.

**Deprecations and migration:** `SvelteKitRuntime` and `runWithSvelteKitRuntime` are deprecated. Migrate to `RequestRuntime.fromLayerPerRequest` with `makeRuntimeAdapter`, `makeServerRuntime`, or the standalone wrappers. The legacy `forRequest` and `extend` constructors still return caller-owned `ManagedRuntime` instances, which must be disposed after the run settles.
