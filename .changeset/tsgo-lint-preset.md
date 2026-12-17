---
---

Run Effect's own type-aware diagnostics in CI lint (#352, partial): the root oxlint config now extends `@effect/tsgo`'s `recommended` preset (`effecttsgo/floating-effect`, `missing-layer-context`, `missing-return-yield-star`, ...) on top of `@enfect/oxlint`, with `denyWarnings: true` added to the existing `typeAware`/`typeCheck` options, and `effecttsgo/unstable-api-usage` off for `@effect/vitest` / `effect/unstable/*`. `@effect/tsgo` added to the catalog and root devDependencies.

Not included: the `effect-tsgo patch --typescript --oxlint --tsrs` prepare step — with the currently published packages it cannot discover a native binary (`@effect/tsgo@0.78.0` looks for `@typescript/typescript-<platform>` platform packages, while `@typescript/native-preview@7.0.0-dev` pairs with `@typescript/native-preview-*` ones). Left for a follow-up once the toolchain versions align.
