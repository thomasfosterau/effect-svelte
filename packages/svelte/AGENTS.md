# packages/svelte — `@thomasfosterau/effect-svelte`

Effect integration for Svelte 5 runes: an ambient runtime (`provideRuntime` / `getRuntime`), rune hooks that run Effects for a component (`useEffect`, `useDerived`, `useQuery`, `useMutation`, `useLiveStream`, …), bridges to `effect/reactivity` atoms and `Reactivity`, and `Store` / `SignalEmitter` adapters, and the `effect/ui` mounts (`effectUi`, `useEffectUi`, `useEffectUiHydrate`). The root (`src/index.ts`) exports every module as a namespace, and each is a subpath too.

## Boundary

- **No SvelteKit.** Nothing under `src/` imports `@sveltejs/kit`, `$app/*` or `$env/*` (a `no-restricted-imports` override and the fallow `svelte` zone, which may import no other zone, enforce it). The package must run in a plain Vite + Svelte app; SvelteKit integration lives in `packages/sveltekit`.
- **Peers only.** `effect` and `svelte` are peers (`catalog:peers`); the package has no runtime dependencies.

## Invariants

- **One PascalCase file per public module**, directly under `src/`, exported from `index.ts` as a namespace and listed in `exports`; `tests/exports.test.ts` guards both. A name one of Effect's modules has gets a `Hooks` suffix (`StreamHooks`, not `Stream`). Everything a public module exports is API: shared helpers go in `src/internal/`.
- **Runes live in `*.svelte.ts`.** Any module that uses `$state` / `$derived` / `$effect` is named `*.svelte.ts`, and `pack.unbundle` keeps that name (`*.svelte.js`) in `dist/` so the consumer's Svelte compiler processes it.
- **Hooks expose `.current`**, typed as `AsyncResult` from `effect/reactivity/AsyncResult` for result-producing hooks — the Svelte 5 `MediaQuery` / `fromStore` convention.
- **A hook's fiber is scoped to its component.** Every hook interrupts its work when the component is destroyed (or its dependencies change); tests in `tests/dom/` pin this with `mount` / `unmount`.
- **This package is a runtime boundary.** Svelte calls in from non-Effect code, so something here has to run the caller's Effect. The edge lives in `src/internal/run.ts`: the runners that dispatch on the caller's runtime, and `closeScopeInBackground` for the one place no runtime is in reach (closing a hook's scope). The `effect/effect-run-in-body` lint rule is on everywhere else, tests included (they use `@effect/vitest`'s `it.effect` / `it.live`); no other file calls `Effect.runFork` / `runPromise` / `runSync`. Rune-free orchestration lives in `src/internal/` so it can be tested in plain Node.

## Tests

`tests/` runs in Node; `tests/dom/` mounts components under happy-dom (`browser` condition); `tests/ssr/` renders through `svelte/server`. The `.svelte` fixtures are compiled with `svelte.config.js` (`experimental.async`), which svelte-check (`vp run check`) reads too.
