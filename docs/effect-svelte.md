# `@thomasfosterau/effect-svelte` reference

The hooks, runtimes and interop helpers of `@thomasfosterau/effect-svelte`. Install instructions and a first example are in the [package README](../packages/svelte/README.md); longer recipes are in the [cookbook](cookbook.md). Each export's own doc comment (shown on hover) has the full detail for that export.

- [Exports](#exports)
- [Hook naming](#hook-naming)
- [Results and `.current`](#results-and-current)
- [Absence is an `Option`](#absence-is-an-option)
- [Runtimes](#runtimes)
- [Typed runtime contexts](#typed-runtime-contexts)
- [Live queries with `useLiveStream`](#live-queries-with-uselivestream)
- [Atoms](#atoms)
- [Debounced search with `useDebouncedSearch`](#debounced-search-with-usedebouncedsearch)
- [Store interop](#store-interop)
- [Linting with `@enfect/oxlint`](#linting-with-enfectoxlint)
- [Deprecated aliases](#deprecated-aliases)

## Exports

Every module is a namespace of the root entry and a subpath of its own: `import { Derived } from "@thomasfosterau/effect-svelte"` gives `Derived.useDerived`, and `import { useDerived } from "@thomasfosterau/effect-svelte/Derived"` gives the hook by name. The root also re-exports Effect's own `AsyncResult`. A module whose plain name is one of Effect's (`Effect`, `Stream`, `Scope`, `Atom`, `Reactivity`) is named `…Hooks`, so the two can be imported side by side.

| Module            | Exports                                                                                                                                                                                                                                                                                                        | Purpose                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `Runtime`         | `provideRuntime`, `getRuntime`, `defaultSvelteRuntime`, `createRuntimeContext`, `RuntimeNotFoundError`                                                                                                                                                                                                         | The runtime the hooks run on: ambient, or a typed context of your own     |
| `EffectHooks`     | `useEffect`                                                                                                                                                                                                                                                                                                    | Run an Effect and expose its `AsyncResult` via `.current`                 |
| `Derived`         | `useDerived`                                                                                                                                                                                                                                                                                                   | An Effect that re-runs when the runes it reads change                     |
| `Query`           | `useQuery`, `useInfiniteQuery`, `invalidateQuery`                                                                                                                                                                                                                                                              | Refetchable queries, cached and shared by key                             |
| `QueryPromise`    | `useQueryPromise`, `matchRejection`, `EffectCauseRejection`                                                                                                                                                                                                                                                    | A query as a promise, for `{#await}` and `<svelte:boundary>`              |
| `Mutation`        | `useMutation`                                                                                                                                                                                                                                                                                                  | An Effect run on demand, with lifecycle callbacks                         |
| `StreamHooks`     | `useStream`                                                                                                                                                                                                                                                                                                    | A `Stream`'s emissions so far                                             |
| `LiveStream`      | `useLiveStream`                                                                                                                                                                                                                                                                                                | A `Stream`'s latest value                                                 |
| `Subscription`    | `useSubscriptionRef`, `usePubSub`                                                                                                                                                                                                                                                                              | Read a `SubscriptionRef` or a `PubSub`                                    |
| `WritableRef`     | `useWritableRef`                                                                                                                                                                                                                                                                                               | Bind a `SubscriptionRef` two ways                                         |
| `ReactivityHooks` | `useReactiveQuery`, `useReactiveStream`, `useReactiveMutation`, `useInvalidateKeys`                                                                                                                                                                                                                            | Keyed invalidation through `effect/reactivity`'s `Reactivity`             |
| `AtomHooks`       | `useAtom`, `useAtomResult`, `useAtomSet`, `useAtomRefresh`, `useAtomMount`, `useAtomSubscribe`, `useAtomInitialValues`, `useAtomRef`, `useAtomRefProp`, `useAtomRefPropValue`, `useAtomPromise`, `invalidateAtomKeys`, `makeAtomRegistry`, `provideAtomRegistry`, `getAtomRegistry`, `AtomRegistryUnavailable` | The Svelte binding for Effect's atoms, and the registry they live in      |
| `ScopedAtom`      | `make`                                                                                                                                                                                                                                                                                                         | One atom instance per component subtree                                   |
| `AtomHydration`   | `boundary`                                                                                                                                                                                                                                                                                                     | Carry server-rendered atoms to the browser                                |
| `DebouncedSearch` | `useDebouncedSearch`                                                                                                                                                                                                                                                                                           | Debounced, latest-wins, interruptible typeahead                           |
| `ScopeHooks`      | `useScope`, `useScopeCallback`                                                                                                                                                                                                                                                                                 | A `Scope` tied to the component lifecycle                                 |
| `EffectUi`        | `effectUi`, `useEffectUi`, `useEffectUiHydrate`                                                                                                                                                                                                                                                                | Mount an [`effect/ui`](effect-ui.md) component tree in a Svelte component |
| `Store`           | `toStream`, `from*`                                                                                                                                                                                                                                                                                            | Interop with Svelte stores                                                |
| `SignalEmitter`   | `SignalEmitter`                                                                                                                                                                                                                                                                                                | Turn `$state` changes into a `Stream`                                     |

## Hook naming

Every hook is named `useX` and is called during component initialisation. A hook that runs Effects reads the ambient runtime (the atom hooks read the atom registry instead) unless given one, and every hook ties its work to the component's lifecycle. The `useReactive*` hooks (`useReactiveQuery`, `useReactiveStream`, `useReactiveMutation`) are the ones that take `Reactivity` keys: a query or stream re-runs whenever one of its keys is invalidated, and a mutation invalidates its keys when it succeeds. `useInvalidateKeys` invalidates keys by hand. Their runtime must provide `Reactivity.layer` from `effect/reactivity`.

Option and handle types are named after their hook: `useDerived` takes `UseDerivedOptions` and returns `UseDerivedReturn`, `useQuery` takes `UseQueryOptions` and returns `UseQueryReturn`, and so on. Hooks that share a family share its types: the `useReactive*` hooks take `UseReactiveOptions` and return `UseReactiveQueryReturn`, `UseReactiveStreamReturn` and `UseReactiveMutationReturn` (`useInvalidateKeys` also takes `UseReactiveOptions` and returns a plain function), and `useAtom` and `useAtomResult` take `UseAtomOptions` and return `UseAtomReturn` (`UseWritableAtomReturn` for a writable atom).

## Results and `.current`

Every result-producing hook exposes the current state through a `.current` property (the Svelte 5 convention, matching `MediaQuery` and `fromStore`), typed as Effect's native `AsyncResult` (`effect/reactivity/AsyncResult`).

The hooks (`useEffect`, `useQuery`, `useDerived`, `useStream`, `useLiveStream`, `useSubscriptionRef`, `usePubSub`, `useReactiveQuery`, `useReactiveStream`, `useReactiveMutation`) all return a handle with `.current` (plus `values`/`latest`/`run`/`refetch`/`promise` where relevant). `AsyncResult` and its combinators (`match`, `isSuccess`, `isWaiting`, `getOrElse`, ...) are re-exported from the package root.

A re-run keeps the previous value: `waiting` is `true` on a `Success` that is being re-fetched, so a template can keep showing the previous value instead of a spinner (stale-while-revalidate).

## Absence is an `Option`

Absence is an `Option` (`effect/Option`), never `null` or `undefined`:

| Where                                                                 | Type                | `None` means                      |
| --------------------------------------------------------------------- | ------------------- | --------------------------------- |
| `latest` of `useStream`, `usePubSub`, `useReactiveStream`             | `Option<A>`         | nothing has been emitted yet      |
| `previous` passed to a `setData` updater (`useEffect`, `useQuery`)    | `Option<A>`         | the result holds no value yet     |
| `context` passed to `useMutation`'s `onSuccess`/`onError`/`onSettled` | `Option<C>`         | no `onMutate` was given           |
| `useScope().current`                                                  | `Option<Closeable>` | the component has not mounted yet |

```svelte
<script lang="ts">
  import { useQuery } from "@thomasfosterau/effect-svelte/Query";
  import { useStream } from "@thomasfosterau/effect-svelte/StreamHooks";
  import { Option } from "effect";

  const ticks = useStream(tickStream);
  const todos = useQuery(loadTodos);
  const add = (todo: Todo) =>
    todos.setData((previous) => [...Option.getOrElse(previous, () => []), todo]);
</script>

{#if Option.isSome(ticks.latest)}<p>Tick {ticks.latest.value}</p>{/if}
```

An option a caller has no value for is omitted, not passed as `undefined` (`{ runtime: undefined }` is a type error under `exactOptionalPropertyTypes`).

## Query caching (`useQuery` with a `key`, `useInfiniteQuery`)

Pass a `key` to join the shared query cache: components using the same key share one fetch (in-flight requests are de-duplicated), one result, and invalidation. Option names and semantics follow `effect/ui`'s `Query` where they translate:

- `staleTime` — how long an entry is fresh; mounting a component whose key is still fresh does not refetch (default `0`: always stale). Only a successful fetch makes an entry fresh; a failed one is retried by the next mount, focus or reconnect.
- `idleTimeToLive` — an entry with no subscribers is garbage-collected after this idle period (default 5 minutes).
- `refetchInterval` — refetch on this interval while mounted, on the runtime's clock (`TestClock` in tests).
- `refetchOnWindowFocus` / `refetchOnReconnect` — refetch a stale entry on `visibilitychange`/`online` (default `true`).
- `invalidate()` on the handle, or `invalidateQuery(key)`, marks the entry stale and refetches its live subscribers. `setData` on a keyed query writes through to every component sharing the key.

```svelte
<script lang="ts">
  import { useQuery } from "@thomasfosterau/effect-svelte/Query";

  // Both components below share one request for "post-42".
  const post = useQuery(loadPost("42"), { key: "post-42", staleTime: "30 seconds" });
</script>
```

`useInfiniteQuery(fetchPage, { key })` accumulates pages: `fetchPage(pageParam)` fetches one page, `current` is the array of pages so far, and `fetchNextPage()` appends the next one. Without a `key`, `useQuery` is per-component exactly as before.

## Runtimes

Provide a runtime once at the root of your app with `provideRuntime()`, then run Effects from any component below it. Called with no argument it provides `defaultSvelteRuntime`; pass a `ManagedRuntime` (for example `ManagedRuntime.make(layer)`) or a `Context` to provide your own services. `getRuntime()` returns the provided runtime and throws a `RuntimeNotFoundError` when no parent component called `provideRuntime()`.

Every hook also accepts `options.runtime` to run against an explicit runtime instead of the ambient context. Unlike the shared `provideRuntime`/`getRuntime` context (which is untyped — `RuntimeLike<never>`), passing `options.runtime` constrains the effect's `R` to exactly what that runtime provides:

```svelte
<script lang="ts">
  import { useQuery } from "@thomasfosterau/effect-svelte/Query";
  import { myClientRuntime } from "./runtime.js"; // ManagedRuntime<ClientView, never>

  // `R` is checked against the runtime — an effect needing a service the
  // runtime does not provide is a compile error.
  const posts = useQuery(loadPosts, { runtime: myClientRuntime });
</script>
```

With the shared context nothing checks `R`: the runtime given to `provideRuntime` must provide every service the Effects run on it need, and an Effect that asks for a missing one dies with Effect's "Service not found" defect.

## Typed runtime contexts

For libraries built around a service-typed runtime, `createRuntimeContext<R>()` mints a dedicated, fully-typed context (one instance per call, built on Svelte's `createContext`) that never collides with the default context or other libraries:

```ts
// context.ts
import { createRuntimeContext } from "@thomasfosterau/effect-svelte/Runtime";
import type { ClientView } from "./client.js";

export const ClientContext = createRuntimeContext<ClientView>("@my/lib client");
```

```svelte
<script lang="ts">
  // Root.svelte — provide once, like setContext (component init only).
  import { ClientContext } from "./context.js";
  ClientContext.provide(myClientRuntime);
</script>
```

```ts
// anywhere below — `get()` returns the precise RuntimeLike<ClientView>,
// throwing a RuntimeNotFoundError (whose message names the context) if no
// ancestor provided it.
const runtime = ClientContext.get();
const posts = useQuery(loadPosts, { runtime });
```

## Live queries with `useLiveStream`

`useLiveStream` subscribes to a live `Stream` and tracks its **latest emission** (each emission replaces the previous — live queries emit whole result sets). The stream thunk runs inside `$effect`, so any reactive input it reads (e.g. a cursor) is dependency-tracked; on change the previous subscription is interrupted and a new one starts, keeping the previous value visible as a waiting `Success` (stale-while-revalidate). Interruption from teardown/re-subscribe never surfaces as a `Failure`.

It also exposes a reactive `promise` for `{#await}`-free async templates (`experimental.async` + `<svelte:boundary>`): pending until the first emission, replaced with an already-resolved promise on every subsequent emission (no pending flash), rejecting on failure. Pass `initial` to seed a synchronous `Success` (and a pre-resolved `promise`) — the SSR seam that avoids a hydration-mismatching empty first paint.

`useQueryPromise` and `useLiveStream` take `reject: "error" | "cause"` (default `"error"`): by default `promise` rejects with the typed error `E` (or the squashed cause for a defect); with `"cause"` it rejects with an `EffectCauseRejection` carrying the whole `Cause`, so a `{:catch}` / `failed` snippet can tell a failure from a defect. Use `matchRejection` to handle the rejection:

```svelte
{#snippet failed(error)}
  {@const outcome = matchRejection(error, {
    onFailure: (e) => `failed: ${e.message}`,
    onDefect: (d) => `defect: ${String(d)}`,
    onInterrupt: () => "interrupted",
    onOther: () => "not from this bridge",
  })}
  <p role="alert">{outcome}</p>
{/snippet}
```

```svelte
<script lang="ts">
  import { useLiveStream } from "@thomasfosterau/effect-svelte/LiveStream";

  let cursor = $state(0);
  const todos = useLiveStream(() => liveTodos(cursor), { initial: seededTodos });
</script>

<svelte:boundary>
  <ul>
    {#each await todos.promise as todo}<li>{todo.title}</li>{/each}
  </ul>
</svelte:boundary>
```

## Atoms

Effect v4 ships atoms, the registry behind them and keyed invalidation in core (`effect/reactivity`); this package is the Svelte 5 binding. `useAtomResult` reads a query atom's `AsyncResult` — `AtomHttpApi` queries, `Atom.make(effect)` — with stale-while-revalidate `waiting`, and `invalidateAtomKeys` re-runs every mounted atom registered against the keys a mutation names. `useAtom` reads (and, for a writable atom, `set`s) any atom. The atom argument is a thunk, so a `$state`-keyed request re-subscribes to the new atom.

```svelte
<script lang="ts">
  // +layout.svelte — optional: one registry for the app, keeping a query's
  // value for 30s after its last reader unmounts.
  import { makeAtomRegistry, provideAtomRegistry } from "@thomasfosterau/effect-svelte/AtomHooks";

  provideAtomRegistry(makeAtomRegistry({ defaultIdleTTL: 30_000 }));
</script>
```

```svelte
<script lang="ts">
  import { invalidateAtomKeys, useAtomResult } from "@thomasfosterau/effect-svelte/AtomHooks";

  let { postId } = $props();
  const comments = useAtomResult(() => commentsAtom(postId)); // e.g. Atom.withReactivity(["comments", postId])

  async function post(body: string) {
    await addComment(postId, body);
    invalidateAtomKeys(["comments", postId]); // every reader re-fetches; the list stays on screen meanwhile
  }
</script>
```

Atoms are browser state: during SSR `useAtomResult` renders `AsyncResult.initial(true)` without evaluating the atom (so no request whose value would be discarded is issued), and the implicit registry throws a tagged `AtomRegistryUnavailable` if reached on the server.

### SSR rendering and hydration of atoms

An atom marked with `Atom.serializable({ key, schema, skipInitialRun })` can be rendered on the server and carried to the browser, so the page's first paint contains its value and a `skipInitialRun` atom's effect does not re-run on hydration. Provide a per-request registry in a root component and register the hydration boundary with the same registry:

```svelte
<script lang="ts">
  // +layout.svelte — on the server this runs once per request, so the
  // registry is request-scoped; in the browser it becomes the implicit one.
  import { AtomHydration } from "@thomasfosterau/effect-svelte";
  import { makeAtomRegistry, provideAtomRegistry } from "@thomasfosterau/effect-svelte/AtomHooks";

  const registry = provideAtomRegistry(makeAtomRegistry());
  AtomHydration.boundary(registry, { encodeInitialAs: "promise" });
</script>
```

```ts
import { AsyncResult, Atom } from "effect/reactivity";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const userAtom = Atom.make(fetchUser).pipe(
  Atom.serializable({
    key: "user",
    schema: AsyncResult.Schema({ success: User, error: Schema.Never }),
    skipInitialRun: true, // keep the hydrated value instead of re-fetching
  }),
);
```

On the server, `useAtomResult` / `useAtom` evaluate serializable atoms in that registry (honouring `Atom.withServerValue` overrides) and render their values into the HTML; `AtomHydration.boundary` then dehydrates the registry through Svelte's `hydratable("effect-svelte/atoms", …)` into the page head. In the browser the same key is read during hydration and `Hydration.hydrate` preloads the values before the first atom read. With `encodeInitialAs: "promise"`, an atom still pending at the end of the server render is streamed and resolves on the client without a refetch. Non-serializable atoms keep the default behaviour (`initial(true)`), and the `ssr` option on `useAtom` / `useAtomResult` (`"never" | "serializable" | "always"`, default `"serializable"`) controls which atoms evaluate on the server. Two concurrent SSR requests never share a registry: `provideAtomRegistry` never writes module state on the server.

The cookbook has a recipe for [loading and error chrome around an atom query](cookbook.md#loading-and-error-chrome-around-an-atom-query-useatomresult).

### Atom-binding parity with `@effect/atom-react`

Beyond `useAtom` / `useAtomResult`, the binding mirrors `@effect/atom-react`'s hooks (same names and semantics; getter-based handles instead of bare return values). All of them take the ambient registry, or one given via `options.registry`, and must be called during component initialisation:

| Hook                                                                               | Returns                | Notes                                                                                                                                                                           |
| ---------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useAtomSet(atom, { mode })`                                                       | a setter               | `"value"` (default) accepts a value or updater; `"promise"` / `"promiseExit"` are for `AsyncResult` atoms (`Atom.fn`) and resolve with the next settled `Success` / full `Exit` |
| `useAtomRefresh(atom)`                                                             | `() => void`           | mounts the atom, refreshes it on call                                                                                                                                           |
| `useAtomMount(atom)`                                                               | `void`                 | keeps the atom mounted for the component's lifetime                                                                                                                             |
| `useAtomSubscribe(atom, f, { immediate })`                                         | `void`                 | runs `f` on every change, optionally immediately                                                                                                                                |
| `useAtomInitialValues(values)`                                                     | `void`                 | seeds each atom at most once per registry                                                                                                                                       |
| `useAtomRef(ref)` / `useAtomRefProp(ref, prop)` / `useAtomRefPropValue(ref, prop)` | `{ current, set }`     | `AtomRef` reads; `current` is `bind:value`-able for writable refs                                                                                                               |
| `useAtomPromise(() => atom)`                                                       | `{ current, promise }` | the suspense-style read: `promise` drives `{#await}` / `<svelte:boundary>`                                                                                                      |
| `ScopedAtom.make(f)`                                                               | `{ provide, use }`     | one atom instance per providing subtree, through Svelte context                                                                                                                 |

## Debounced search with `useDebouncedSearch`

`useDebouncedSearch({ search, debounce })` is a typeahead controller on `useStream`: query changes are buffered through a `Queue`, `debounce`d, and `switchMap`ped into your interruptible `search` Effect, so a superseded request is interrupted (an `HttpClient` fetch is aborted) and a late result can never clobber a newer one. Previous results stay visible while the next search is `pending`; an empty query resets.

```svelte
<script lang="ts">
  import { useDebouncedSearch } from "@thomasfosterau/effect-svelte/DebouncedSearch";

  let query = $state("");
  const search = useDebouncedSearch({ search: searchUsers, debounce: "200 millis" });
  $effect(() => search.emit(query));
</script>

<input bind:value={query} />
<ul aria-busy={search.current.pending}>
  {#each search.current.results as user (user.id)}<li>{user.name}</li>{/each}
</ul>
{#if search.current.error}<p role="alert">{search.current.error}</p>{/if}
```

The cookbook has a [combobox built on it](cookbook.md#typeahead--combobox-search-usedebouncedsearch).

## Store interop

For Svelte → Effect, `Store.toStream(store)` turns any Svelte readable store into a `Stream`, and `SignalEmitter` bridges reactive `$state` into a `Stream`: call `emit` from a `$effect`, and every running consumer of `emitter.stream` receives each value; the latest value emitted when no consumer is connected is buffered for the next one to connect (`new SignalEmitter({ bufferSize })` keeps more). The `Store` namespace also exposes the reverse direction (`Store.fromStream`, `Store.fromSubscriptionRef`, `Store.fromPubSub`, `Store.fromQueue`, `Store.fromRef`) for surfacing Effect sources as Svelte stores.

The cookbook shows [a `MediaQuery` as an Effect `Stream`](cookbook.md#a-mediaquery-as-an-effect-stream) through `Store.toStream`.

## Testing hooks and components

The `./Testing` subpath ships helpers for hook and component tests (happy-dom or a browser-like environment; no `@testing-library` dependency):

```ts
import { renderWithRuntime, flushEffects, text } from "@thomasfosterau/effect-svelte/Testing";
import { it } from "@effect/vitest";
import { Effect, TestClock } from "effect";

it.effect(
  "debounces",
  () =>
    Effect.gen(function* () {
      const view = yield* renderWithRuntime(Search, { props: {}, layer: SearchTest });
      view.target; // the mount element
      view.text("results"); // Option<string> of a [data-testid] element's text
      yield* TestClock.adjust("300 millis"); // the runtime is built from the test's
      yield* flushEffects; // context, so TestClock drives sleeps
      // ...
    }).pipe(Effect.scoped), // unmounts on scope close
);
```

`renderWithRuntime(component, { props, layer?, runtime?, atomRegistry? })` mounts into a fresh element under `document.body` and provides the runtime through Svelte context: `runtime` when given, else the test's ambient Effect context merged with `layer` — so under `@effect/vitest`'s `it.effect` the ambient `TestClock` applies. The mount is scoped: it unmounts when the surrounding `Scope` closes. `flushEffects` yields one macrotask per round (draining forked Effect fibers) and runs `tick()` — bounded, no wall-clock waits.

## Linting with `@enfect/oxlint`

`useEffect` is this package's Svelte hook, not React's. If you lint with [`@enfect/oxlint`](https://www.npmjs.com/package/@enfect/oxlint), its `effect/avoid-react-hooks` rule matches the call by name, so turn that rule off in an app that has no React:

```ts
// vite.config.ts (Vite+) or your oxlint config
rules: { "effect/avoid-react-hooks": "off" }
```
