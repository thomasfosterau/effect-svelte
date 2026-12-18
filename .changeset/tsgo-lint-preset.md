---
---

Run Effect's own type-aware diagnostics in CI lint (#352, partial): the root oxlint config now extends `@effect/tsgo`'s `recommended` preset (`effecttsgo/floating-effect`, `missing-layer-context`, `missing-return-yield-star`, ...) on top of `@enfect/oxlint`, with `denyWarnings: true` added to the existing `typeAware`/`typeCheck` options, and `effecttsgo/unstable-api-usage` off for `@effect/vitest` / `effect/unstable/*`. `@effect/tsgo@0.76.0` added to the catalog and root devDependencies — this version supports the `oxlint@1.94.0` that `vite-plus@1.8.0` bundles. CI and the pre-commit hook run lint through `effect-tsgo vp check`, which preloads the oxlint bridge that registers the `effecttsgo` plugin.

Not included: the `effect-tsgo patch --typescript --oxlint --tsrs` prepare step — with the currently published packages the patcher cannot discover a native binary. Left for a follow-up once the toolchain versions align.
