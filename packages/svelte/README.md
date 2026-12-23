# @thomasfosterau/effect-svelte

[Effect](https://effect.website) v4 for Svelte 5 runes: an ambient runtime, and hooks that run an Effect or a `Stream` for a component and expose the result as an `AsyncResult` through `.current`. It works in any Svelte 5 app and has no SvelteKit dependency; for SvelteKit loads, actions, remote functions and a deployment adapter, add [`@thomasfosterau/effect-sveltekit`](https://www.npmjs.com/package/@thomasfosterau/effect-sveltekit), which builds on this package.

## Install

```bash
pnpm add @thomasfosterau/effect-svelte effect svelte
```

`effect` (`^4.2.0`) and `svelte` (`^5.40.0`) are required peers. Keep a single copy of `effect` in your app — two copies break `Context` / `Layer` / `Schema` identity — and keep every `@effect/*` package on the same exact version as `effect`.

## Example

Provide a runtime once at the root of your app, then run Effects from any component:

```svelte
<script lang="ts">
  import { AsyncResult } from "@thomasfosterau/effect-svelte";
  import { useDerived } from "@thomasfosterau/effect-svelte/Derived";
  import { provideRuntime } from "@thomasfosterau/effect-svelte/Runtime";
  import { Effect } from "effect";

  // Stand-in for a real request: any Effect works here.
  const fetchUser = (id: number) =>
    Effect.succeed({ id, name: `User ${id}` }).pipe(Effect.delay("200 millis"));

  provideRuntime();

  let userId = $state(1);
  const user = useDerived(() => fetchUser(userId));
</script>

<button onclick={() => userId++}>Next</button>

{#if AsyncResult.isSuccess(user.current)}
  <!-- `waiting` stays true while re-fetching, so the previous user is shown
       instead of flashing a spinner (stale-while-revalidate) -->
  <p class:stale={user.current.waiting}>{user.current.value.name}</p>
{:else if AsyncResult.isFailure(user.current)}
  <p>Failed to load</p>
{/if}
```

Absence is an `Option` (`effect/Option`), never `null` or `undefined`: for example `Option.isSome(stream.latest)` for the latest value of `useStream`.

## Modules

Every module is a namespace of the root entry and a subpath of its own: `import { Derived } from "@thomasfosterau/effect-svelte"` gives `Derived.useDerived`, and `import { useDerived } from "@thomasfosterau/effect-svelte/Derived"` gives the hook by name. The root also re-exports Effect's own `AsyncResult`. A module whose plain name is one of Effect's (`Effect`, `Stream`, `Scope`, `Atom`, `Reactivity`) is named `…Hooks`, so the two can be imported side by side. Every hook is named `useX` and is called during component initialisation.

Test helpers are in `@thomasfosterau/effect-svelte/Testing`, which the root entry leaves out.

| Module            | Exports                                                                                                                                                                                                                                                                                                        | Purpose                                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `Runtime`         | `provideRuntime`, `getRuntime`, `defaultSvelteRuntime`, `createRuntimeContext`, `RuntimeNotFoundError`                                                                                                                                                                                                         | The runtime the hooks run on: ambient, or a typed context of your own                                                                     |
| `EffectHooks`     | `useEffect`                                                                                                                                                                                                                                                                                                    | Run an Effect and expose its `AsyncResult` via `.current`                                                                                 |
| `Derived`         | `useDerived`                                                                                                                                                                                                                                                                                                   | An Effect that re-runs when the runes it reads change                                                                                     |
| `Query`           | `useQuery`, `useInfiniteQuery`, `invalidateQuery`                                                                                                                                                                                                                                                              | Refetchable queries, cached and shared by key                                                                                             |
| `QueryPromise`    | `useQueryPromise`, `matchRejection`, `EffectCauseRejection`                                                                                                                                                                                                                                                    | A query as a promise, for `{#await}` and `<svelte:boundary>`                                                                              |
| `Mutation`        | `useMutation`                                                                                                                                                                                                                                                                                                  | An Effect run on demand, with lifecycle callbacks                                                                                         |
| `StreamHooks`     | `useStream`                                                                                                                                                                                                                                                                                                    | A `Stream`'s emissions so far                                                                                                             |
| `LiveStream`      | `useLiveStream`                                                                                                                                                                                                                                                                                                | A `Stream`'s latest value                                                                                                                 |
| `Subscription`    | `useSubscriptionRef`, `usePubSub`                                                                                                                                                                                                                                                                              | Read a `SubscriptionRef` or a `PubSub`                                                                                                    |
| `WritableRef`     | `useWritableRef`                                                                                                                                                                                                                                                                                               | Bind a `SubscriptionRef` two ways                                                                                                         |
| `ReactivityHooks` | `useReactiveQuery`, `useReactiveStream`, `useReactiveMutation`, `useInvalidateKeys`                                                                                                                                                                                                                            | Keyed invalidation through `effect/reactivity`'s `Reactivity`                                                                             |
| `AtomHooks`       | `useAtom`, `useAtomResult`, `useAtomSet`, `useAtomRefresh`, `useAtomMount`, `useAtomSubscribe`, `useAtomInitialValues`, `useAtomRef`, `useAtomRefProp`, `useAtomRefPropValue`, `useAtomPromise`, `invalidateAtomKeys`, `makeAtomRegistry`, `provideAtomRegistry`, `getAtomRegistry`, `AtomRegistryUnavailable` | The Svelte binding for Effect's atoms, and the registry they live in                                                                      |
| `ScopedAtom`      | `make`                                                                                                                                                                                                                                                                                                         | One atom instance per component subtree                                                                                                   |
| `AtomHydration`   | `boundary`                                                                                                                                                                                                                                                                                                     | Carry server-rendered atoms to the browser                                                                                                |
| `DebouncedSearch` | `useDebouncedSearch`                                                                                                                                                                                                                                                                                           | Debounced, latest-wins, interruptible typeahead                                                                                           |
| `ScopeHooks`      | `useScope`, `useScopeCallback`                                                                                                                                                                                                                                                                                 | A `Scope` tied to the component lifecycle                                                                                                 |
| `EffectUi`        | `effectUi`, `useEffectUi`, `useEffectUiHydrate`                                                                                                                                                                                                                                                                | Mount an [`effect/ui`](https://github.com/thomasfosterau/effect-svelte/blob/trunk/docs/effect-ui.md) component tree in a Svelte component |
| `Store`           | `toStream`, `from*`                                                                                                                                                                                                                                                                                            | Interop with Svelte stores                                                                                                                |
| `SignalEmitter`   | `SignalEmitter`                                                                                                                                                                                                                                                                                                | Turn `$state` changes into a `Stream`                                                                                                     |

The [reference](https://github.com/thomasfosterau/effect-svelte/blob/trunk/docs/effect-svelte.md) lists every export and covers each group; each export's doc comment has the detail for that export.

### `@effect/atom-react` hook mapping

The atom binding follows `@effect/atom-react`'s hook names and semantics, with getter-based handles instead of return values (`.current` instead of a bare value):

| `@effect/atom-react`                         | `@thomasfosterau/effect-svelte`                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `useAtomValue(atom, selector?)`              | `useAtom(() => atom)` → `{ current }` (selector: `useAtom(() => Atom.map(atom, f))`)       |
| `useAtom(atom, { mode })` / `useAtomSet`     | `useAtom(() => atom)` → `{ current, set }` / `useAtomSet(atom, { mode })`                  |
| `useAtomRefresh(atom)`                       | `useAtomRefresh(atom)` → `() => void`                                                      |
| `useAtomMount(atom)`                         | `useAtomMount(atom)`                                                                       |
| `useAtomSubscribe(atom, f, { immediate })`   | `useAtomSubscribe(atom, f, { immediate })`                                                 |
| `useAtomInitialValues(values)`               | `useAtomInitialValues(values)`                                                             |
| `useAtomRef(ref)`                            | `useAtomRef(ref)` → `{ current }` (writable refs: `current` is `bind:value`-able)          |
| `useAtomRefProp(ref, prop)`                  | `useAtomRefProp(ref, prop)`                                                                |
| `useAtomRefPropValue(ref, prop)`             | `useAtomRefPropValue(ref, prop)` → `{ current }`                                           |
| `useAtomSuspense(atom, options)`             | `useAtomPromise(() => atom)` → `{ promise }` for `{#await}` / `<svelte:boundary>`          |
| `ScopedAtom.make(f)` with `Provider` / `use` | `ScopedAtom.make(f)` with `provide(input?)` in the subtree root and `use()` in descendants |

## Lint

`useEffect` is this package's Svelte hook, not React's. If you lint with [`@enfect/oxlint`](https://www.npmjs.com/package/@enfect/oxlint), its `effect/avoid-react-hooks` rule matches the call by name, so turn that rule off in an app that has no React:

```ts
// vite.config.ts (Vite+) or your oxlint config
rules: { "effect/avoid-react-hooks": "off" }
```

## Links

- [Reference](https://github.com/thomasfosterau/effect-svelte/blob/trunk/docs/effect-svelte.md): hook naming, runtimes and typed runtime contexts, where absence is an `Option`, live streams, atoms, debounced search, store interop, deprecated aliases.
- [Cookbook](https://github.com/thomasfosterau/effect-svelte/blob/trunk/docs/cookbook.md): longer recipes, including loading/error chrome around an atom query and a typeahead on `useDebouncedSearch`.
- [Changelog](https://github.com/thomasfosterau/effect-svelte/blob/trunk/packages/svelte/CHANGELOG.md)
- [Repository](https://github.com/thomasfosterau/effect-svelte) and [issues](https://github.com/thomasfosterau/effect-svelte/issues)

## License

MIT
