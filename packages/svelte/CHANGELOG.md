# @thomasfosterau/effect-svelte

## 0.18.4

No changes in this release.

## 0.18.3

### Patch Changes

- 5db0e2b: Bundlers now drop the parts of the library an app doesn't use: the calls each module makes while loading are marked pure.

## 0.18.2

### Patch Changes

- ccf3b0b: Spell out the one-letter parameter names in the declarations and doc comments, so an editor shows what each argument is. Behaviour is unchanged.

## 0.18.1

No changes in this release.

## 0.18.0

### Minor Changes

- b15c80d: **Breaking:** both packages now follow Effect's export layout. Each module is a PascalCase subpath, and the entries (`@thomasfosterau/effect-svelte`, `@thomasfosterau/effect-sveltekit`, `…/server`, `…/client`) export modules as namespaces instead of flat names. No function or type was renamed, so only import statements have to move:
  
  ```ts
  // before
  import { provideRuntime, useDerived } from "@thomasfosterau/effect-svelte";
  import { serverLoad } from "@thomasfosterau/effect-sveltekit/server";
  
  // after: by name, from the module
  import { provideRuntime } from "@thomasfosterau/effect-svelte/Runtime";
  import { useDerived } from "@thomasfosterau/effect-svelte/Derived";
  import { serverLoad } from "@thomasfosterau/effect-sveltekit/server/Route";
  
  // or through the namespace
  import { Derived, Runtime } from "@thomasfosterau/effect-svelte"; // Derived.useDerived(…)
  import { Route } from "@thomasfosterau/effect-sveltekit/server"; // Route.serverLoad(…)
  ```
  
  Imports that were already namespaces (`AsyncResult`, `Store`, `ScopedAtom`, `AtomHydration`, `Hooks`, `Remote`, `Endpoint`, `Errors`, `SvelteKit`, `RequestRuntime`, `RemoteFunction`, `Navigation`, `State`, `Forms`, `Realtime`) keep working as they are.
  
  Where each name went in `@thomasfosterau/effect-svelte`:
  
  | Names                                                                                                                 | Module            |
  | --------------------------------------------------------------------------------------------------------------------- | ----------------- |
  | `provideRuntime`, `getRuntime`, `createRuntimeContext`, `defaultSvelteRuntime`, `RuntimeNotFoundError`, `RuntimeLike` | `Runtime`         |
  | `useEffect`                                                                                                           | `EffectHooks`     |
  | `useStream`                                                                                                           | `StreamHooks`     |
  | `useScope`, `useScopeCallback`                                                                                        | `ScopeHooks`      |
  | `useDerived`                                                                                                          | `Derived`         |
  | `useQuery`, `useInfiniteQuery`, `invalidateQuery`                                                                     | `Query`           |
  | `useQueryPromise`, `matchRejection`, `EffectCauseRejection`                                                           | `QueryPromise`    |
  | `useMutation`                                                                                                         | `Mutation`        |
  | `useLiveStream`                                                                                                       | `LiveStream`      |
  | `useSubscriptionRef`, `usePubSub`                                                                                     | `Subscription`    |
  | `useWritableRef`                                                                                                      | `WritableRef`     |
  | `useReactive*`, `useInvalidateKeys`                                                                                   | `ReactivityHooks` |
  | `useAtom*`, `invalidateAtomKeys`, `*AtomRegistry`                                                                     | `AtomHooks`       |
  | `useDebouncedSearch`                                                                                                  | `DebouncedSearch` |
  | `effectUi`, `useEffectUi`, `useEffectUiHydrate`                                                                       | `EffectUi`        |
  | `SignalEmitter`                                                                                                       | `SignalEmitter`   |
  
  In `@thomasfosterau/effect-sveltekit`:
  
  | Names                                                                                  | Module                  |
  | -------------------------------------------------------------------------------------- | ----------------------- |
  | `load`, `makeUniversalRuntime`                                                         | `UniversalRuntime`      |
  | `transport`, `effectTransport`, `reroute`, `*Transporter`                              | `Hooks`                 |
  | `callQuery`, `callCommand`, `submitForm`, `liveQueryStream`, …                         | `Remote`                |
  | `apiClient`                                                                            | `ApiClient`             |
  | `sveltekitConfig`, `sveltekitConfigProvider`, `readConfig`                             | `EnvConfig`             |
  | `ResponseHeaders`                                                                      | `ResponseHeaders`       |
  | `KitError`, `KitRedirect`, `KitActionFailure`, `KitErrorTranslator`, …                 | `SvelteKit`             |
  | `SvelteKitServices`, `SvelteKitCookies`, `SvelteKitLocals`, `SvelteKitResponseHeaders` | `RequestServices`       |
  | `SvelteKitRequestEvent`, `SvelteKitRuntime`, `runWithSvelteKitRuntime`                 | `SvelteKitRuntime`      |
  | `serverLoad`, `action`, `actions`, `endpoint`                                          | `server/Route`          |
  | `makeServerRuntime`                                                                    | `server/ServerRuntime`  |
  | `makeRuntimeAdapter`                                                                   | `server/RequestRuntime` |
  | `decodeParams`, `decodeSearchParams`, `decodeJson`, `decodeFormData`, `ParseError`     | `server/RequestParse`   |
  | `defer`                                                                                | `server/StreamedLoad`   |
  | `renderUi`                                                                             | `server/EffectUi`       |
  | `RemoteFunctionUsageError`                                                             | `server/RemoteFunction` |
  | `goto`, `invalidate`, `beforeNavigate`, …                                              | `client/Navigation`     |
  | `page`, `navigating`, `updated`, `CurrentPage`, …                                      | `client/State`          |
  | `enhance`, `applyAction`, `deserialize`                                                | `client/Forms`          |
  | `fromEventSource`, `fromWebSocket`                                                     | `client/Realtime`       |
  | `useRemoteQuery`                                                                       | `client/RemoteQuery`    |
  | `handleError`, `init` (client)                                                         | `client/Hooks`          |
  
  The remaining moves:
  
  - The lowercase single-module entries are PascalCase: `effect-svelte/testing` → `Testing`; `effect-sveltekit/testing` → `Testing`, `/vite` → `Vite`, `/adapter` → `Adapter`, `/adapter/handler` → `adapter/Handler`, `/adapter/serve` → `adapter/Serve`. Rebuild an app that uses the adapter, so its generated server imports the new paths.
  - `Register` is augmented on its own module: `declare module "@thomasfosterau/effect-sveltekit/Transportable"` instead of `declare module "@thomasfosterau/effect-sveltekit"`. An augmentation left on the root entry no longer turns the transport check on.
  - `SignalEmitter` and `ResponseHeaders` are namespaces at the entries, so the classes are `SignalEmitter.SignalEmitter` and `ResponseHeaders.ResponseHeaders` there, or a named import from the subpath.

### Patch Changes

- 4fe7efe: `KitRedirect`, `KitError` and `KitActionFailure` are `Schema.TaggedError` classes, so an instance can be yielded directly (`yield* new KitError({ status: 404 })`).
  
  **Breaking:** their constructors take one object instead of positional arguments. `SvelteKit.redirect`, `SvelteKit.error` and `SvelteKit.fail` are unchanged, so only code that calls the constructors itself has to move:
  
  - `new KitRedirect(303, "/login")` → `new KitRedirect({ status: 303, location: "/login" })`
  - `new KitError(404, "Not found")` → `new KitError({ status: 404, body: "Not found" })`
  - `new KitActionFailure(422, data)` → `new KitActionFailure<typeof data>({ status: 422, data })` (the type of `data` is no longer inferred by the constructor, and defaults to `unknown`)
  
  **Fixed:**
  
  - A `serverLoad` no longer re-runs on every navigation to another route. Naming its span read `event.route`, which SvelteKit recorded as a dependency of the load.
  - `Endpoint.fromStream` removes line breaks from an event's name and id, so a value cannot add fields or events to the stream, and splits `data` on `\r` and `\r\n` as well as `\n`. An event named `message` is now written unnamed, which clients dispatch the same way.
  
  **Added:** spans for universal loads (`load <route>`), remote functions (`remote query`, `remote form`, …) and the request decoders (`effect-sveltekit/decodeJson`, …).
  
  The doc comments of `useAtomResult`, `defer` and `renderUi` are corrected.
- 48e82ba: A failed fetch no longer makes a keyed `useQuery` or `useInfiniteQuery` entry fresh. A component that mounts within `staleTime` of the failure, or a window focus or reconnect, now retries it instead of showing the failure until `staleTime` passes.

## 0.17.0

No changes in this release.

## 0.16.0

### Minor Changes

- 0a961c5: Small cleanups from the architecture audit (#350).
  
  effect-svelte:
  
  - Remove the deprecated aliases `reactiveQuery` / `reactiveStream` / `reactiveMutation` and the type aliases `ReactiveOptions` / `ReactiveQueryReturn` / `ReactiveStreamReturn` / `ReactiveMutationReturn` / `DerivedReturn`, whose removal date (the next minor after 0.5.0) has long passed: use the `useReactive*` hooks and `Use*` types. The alias test is removed with them.
  - Remove the static-only `SvelteRuntime` class: `extend(layer)` was `ManagedRuntime.make(Layer.merge(Layer.empty, layer))`, i.e. plain `ManagedRuntime.make(layer)`. `defaultSvelteRuntime` stays; build custom runtimes with `ManagedRuntime.make(layer)` and pass them to `provideRuntime()`.
  - `trackFiber` now uses `fiber.addObserver` instead of forking a second fiber to `Fiber.await` the first, saving a fiber and a scheduler hop per hook run.
  - `useDebouncedSearch` shuts its query `Queue` down on unmount, so the stream's consumer is ended and nothing is left offering into a dead queue.
  
  effect-sveltekit:
  
  - Remove the unused public `SvelteKitRuntime.baseLayer` (`Layer.empty`).
- d86241c: Atom-binding parity with `@effect/atom-react`. New hooks on the existing registry plumbing: `useAtomSet` (value/updater writes, plus `"promise"` / `"promiseExit"` modes for `AsyncResult` atoms like `Atom.fn`), `useAtomRefresh`, `useAtomMount`, `useAtomSubscribe` (with `immediate`), `useAtomInitialValues`, the `AtomRef` hooks `useAtomRef` / `useAtomRefProp` / `useAtomRefPropValue` (getter-based handles; `current` is `bind:value`-able on writable refs), `useAtomPromise` (a `{#await}` / `<svelte:boundary>` promise of an `AsyncResult` atom), and `ScopedAtom.make` (one atom instance per component subtree via Svelte context, `provide` / `use`). Same names and semantics as the React package, with getters instead of return values.
- 3648259: Keep the `Cause` across the `{#await}` / `<svelte:boundary>` bridge (#325): `useQueryPromise` and `useLiveStream` take `reject: "error" | "cause"` (default `"error"`, unchanged behaviour). With `"cause"` the promise rejects with a new exported `EffectCauseRejection<E>` — a tagged error carrying the whole `Cause`, with `message` = `Cause.pretty(cause)`, matching effect-sveltekit's server-side `EffectCauseError` shape. A new exported `matchRejection(error, cases)` helper routes a bridge rejection to `onFailure` / `onDefect` / `onInterrupt` / `onOther`.
- 03cff82: Shared query cache for `useQuery` (#322). Passing a `key` joins a module-level, keyed cache: components with the same key share one fetch (in-flight requests de-duplicate), one result, and invalidation. New options on `UseQueryOptions`: `key`, `staleTime`, `idleTimeToLive` (GC of unsubscribed entries), `refetchInterval` (on the runtime clock), `refetchOnWindowFocus`, `refetchOnReconnect`; the handle gains `invalidate()`, and `invalidateQuery(key)` invalidates by key. New `useInfiniteQuery(fetchPage, { key })` accumulates pages with `fetchNextPage()` / `hasNextPage`. Unkeyed `useQuery` call sites are unchanged.
- e2f14e1: SSR rendering and hydration of atoms. `useAtomResult` / `useAtom` gain an `ssr` option (`"never" | "serializable" | "always"`, default `"serializable"`): with a per-request registry in scope (`provideAtomRegistry(makeAtomRegistry())` in a root component), `Atom.serializable` atoms are evaluated on the server — honouring `Atom.withServerValue` — and render their values into the SSR HTML. The new `AtomHydration.boundary(registry, { encodeInitialAs })` dehydrates the registry after the render pass into Svelte's `hydratable("effect-svelte/atoms", …)` head entry; in the browser `Hydration.hydrate` preloads the values before the first atom read, so `skipInitialRun` atoms keep their server value instead of re-running their effect, and `encodeInitialAs: "promise"` streams still-pending atoms without a refetch. Non-serializable atoms keep `initial(true)` on the server, and concurrent SSR requests never share a registry.
- f30ac64: Add a `./testing` entry for hook and component tests (#326):
  
  - `renderWithRuntime(component, { props, layer?, runtime?, atomRegistry? })` mounts into a fresh element under `document.body` and provides the runtime through Svelte context (`mount`'s `context` map) — `runtime` when given, else the test's ambient Effect context merged with `layer`, so under `it.effect` the ambient `TestClock` drives hook sleeps. The mount is scoped and unmounts on scope close.
  - `flushEffects` drains the Effect scheduler + Svelte `tick()` in bounded macrotask rounds (no wall-clock waits); `text` / `query` are `data-testid` helpers.
  - The context keys are now explicit symbols (`runtimeContextKey`, `atomRegistryContextKey`, internal) so tests can provide them without a wrapper component.
  - `DebouncedSearch` test fixture's `runtime` prop is now optional (falls back to the ambient context); new `tests/dom/testing-entry.test.ts` drives `useDebouncedSearch` on the `TestClock` with no real sleeps. Migrating the remaining DOM suites onto the entry is a follow-up.
  - Docs: "Testing hooks and components" section in `docs/effect-svelte.md`.

### Patch Changes

- 0f07a07: Drop the effect 4.0.x compatibility shims now that the peer floor is `^4.2.0`: the internal `failQueueOnSetupError` helper (and its `Stream.callback` call sites in `Store.toStream`, `realtime` and `app-state`) is removed because `Stream.callback` has forwarded a failed setup's cause itself since effect 4.0.2, and the comments citing the old `^4.0.0` floor are reworded. No public API change.
- c2464ce: Gate CI on svelte-check warnings (#353): `packages/svelte`'s `check` is now `svelte-check --fail-on-warnings` — the 18 `state_referenced_locally` warnings in the mount-once test fixtures (`tests/dom/*.svelte`, `tests/ssr/Seed.svelte`) are resolved by reading the props through `untrack`, which states the deliberate initial-value capture. `packages/sveltekit` has no `.svelte` files, so svelte-check's `--fail-on-warnings` trips on its own "no svelte files" notice; its `check` is `tsc6 --noEmit -p tsconfig.json` instead (same type gate for the `.ts` sources, no spurious warning).
- 55eaa14: Remove wall-clock synchronization from tests (#354), the pattern behind the #110/#196/#199 flakes:
  
  - `mutation.test.ts`: the supersede test gates each run on a `Deferred` the test completes in its chosen order instead of racing 40 ms vs 5 ms delays and waiting a fixed 80 ms.
  - `live-stream.test.ts` / `dom/live-stream.test.ts`: `flush`/`settle` yield a macrotask (`setTimeout 0`) instead of sleeping 5 ms per round; the `waitFor` poll iterates on a macrotask yield (the timeout stays only as the failure bound).
  - `dom/debounced-search.test.ts`: the async search yields via a resolved promise instead of `Effect.sleep(5 ms)`.
  - `streamed-load.test.ts`: the in-flight and concurrency tests gate deferred tasks on `Deferred`s the test completes in order.
  - `realtime.test.ts`: `FakeSocket` exposes a `Deferred` completed by its constructor; `awaitSocket` awaits it plus one macrotask (listener registration), replacing the 5 ms polling loop.

## 0.15.0

### Minor Changes

- 0218ce4: Hook fixes for scopes, refs and debounced search.
  
  - `useScope` and `useScopeCallback` close the component's scope in the background on unmount instead of with `runSync`, so an asynchronous finalizer or a fiber forked into the scope no longer throws `AsyncFiberError` from the teardown. Finalizers may still be running when `unmount()` returns; a failing one is logged.
  - `useWritableRef(...).update(f)` runs `SubscriptionRef.update` on the ref, so a write made elsewhere that has not reached `current` yet is no longer overwritten. `f` also runs on `current` for the immediate local value, so it may run twice and should be pure.
  - `useWritableRef` keeps the ref's value as is (`$state.raw`) instead of a deep reactive copy, so `current` is the ref's own value. Mutating it in place (`current.items.push(x)`, `bind:value={settings.current.name}`) never reached the ref and now no longer re-renders either: replace the value through `current`, `set` or `update` (`settings.update((s) => ({ ...s, name }))`).
  - `useDebouncedSearch` catches a defect in `search` (or a throwing `errorMessage`): the search shows `error: "Search failed."`, the defect is logged, and the next query searches again, where before the hook stayed `pending` for good. Its state has a new `failure` field with the failed search's whole `Cause`, and `DebouncedSearchState` / `UseDebouncedSearchReturn` take the error type as an optional second parameter.

## 0.14.1

No changes in this release.

## 0.14.0

No changes in this release.

## 0.13.0

No changes in this release.

## 0.9.0

### Minor Changes

- c29bccb: Mount `effect/ui` component trees in Svelte, and require `effect` 4.2 (the `effect` and `@effect/platform-node` peers are now `^4.2.0`), the release that added `effect/ui`.
  
  `@thomasfosterau/effect-svelte` adds `effectUi`, a standalone attachment (`<div {@attach effectUi(Counter, () => props)}>`) that mounts a tree on the ambient runtime, hands prop changes to the live root and closes the tree when the element goes; `useEffectUi`, the same as a hook with a reactive `current`, `send` and `onEmit`; and `useEffectUiHydrate`, which renders server HTML and hydrates it. `@thomasfosterau/effect-sveltekit/server` adds `renderUi`, which renders a tree in a server `load` for `useEffectUiHydrate`.

## 0.8.0

### Minor Changes

- e17b597: Drop support for Node.js 20, which is end-of-life: the floor is now `>=22.12.0`.

## 0.7.0

### Minor Changes

- b3070a6: **Behaviour change:** `getRuntime()`, and every hook called without a `runtime` option, now throws the documented `RuntimeNotFoundError` when no ancestor called `provideRuntime()`. It threw Svelte's own `missing_context` error before, because the lookup failed before the package's check ran. Code that caught or matched Svelte's error for a missing runtime must match `RuntimeNotFoundError` instead.
  
  Nothing else changes at runtime: the hooks read the shared runtime context through one typed lookup instead of a type assertion each, and a `useMutation` with `invalidates` on a runtime without `Reactivity` still dies with Effect's "Service not found" defect.
- 3ec51a1: **Breaking:** absence is modelled as `Option` (`effect/Option`) across the
  package instead of `null` / `undefined` (#213). Each changed export, and the
  one-line migration:
  
  - `useStream(...).latest`, `usePubSub(...).latest` and
    `useReactiveStream(...).latest` (`UseStreamReturn`, `UsePubSubReturn`,
    `UseReactiveStreamReturn` / `ReactiveStreamReturn`) were `A | undefined` and
    are now `Option.Option<A>`: `None` until the first emission. Use
    `Option.getOrUndefined(x.latest)` for the old value, or
    `{#if Option.isSome(x.latest)}{x.latest.value}{/if}` in a template (an
    `Option` is always truthy, so `{#if x.latest}` no longer tests for a value).
  - `useEffect(...).setData` and `useQuery(...).setData` (`UseEffectReturn`,
    `UseQueryReturn`): an updater function received `previous: A | undefined` and
    now receives `previous: Option.Option<A>`, `None` while the result holds no
    value. Replace `previous ?? fallback` with
    `Option.getOrElse(previous, () => fallback)`. Passing a plain value is
    unchanged.
  - `useMutation`'s `onSuccess`, `onError` and `onSettled` (`MutationCallbacks`,
    `UseMutationOptions`) received `context: C | undefined` and now receive
    `context: Option.Option<C>`: `Some` with what `onMutate` returned, `None`
    when no `onMutate` was given. Replace `context?.snapshot` with
    `Option.map(context, (c) => c.snapshot)`, or `Option.getOrUndefined(context)`
    for the old value.
  - `useScope().current` (`ScopeRef`) was `Scope.Closeable | null` and is now
    `Option.Option<Scope.Closeable>`: `None` until the component mounts. Replace
    `if (scope.current)` with `if (Option.isSome(scope.current))` and read
    `scope.current.value`.
  - Options are declared `readonly x?: T` rather than `x?: T | undefined`:
    `MakeAtomRegistryOptions.defaultIdleTTL` / `.initialValues`,
    `UseAtomOptions.registry`, `UseDebouncedSearchOptions.debounce` /
    `.errorMessage` / `.runtime` and `SignalEmitterOptions.bufferSize`. With
    `exactOptionalPropertyTypes` on, passing an explicit `undefined`
    (`{ registry: undefined }`) is now a type error: omit the key instead.
    Runtime behaviour is unchanged.

### Patch Changes

- 76c8c86: README: note that `useEffect` is this package's Svelte hook, and that apps linting with `@enfect/oxlint` should turn `effect/avoid-react-hooks` off, since that rule matches the call by name.
- 35bd461: README shortened to what the package is, install, one example, the entry-point table and links; the reference moved to the repository's `docs/` pages, which the README links to with absolute URLs. TSDoc additions: `RuntimeContext.get` names the `RuntimeNotFoundError` it throws; `ServerRuntime.handle` describes the per-request runtime it creates; `Forms.enhance` says `onError` runs on the same runtime and must not fail; `Endpoint.fromApi` says when its layer is built and disposed; `effectAdapter` states the production server's Node `>=22.19` requirement; and the `makeHandlerWith` example passes `toWebHandler` its layer.

## 0.6.2

### Patch Changes

- ed665bc: Declarations drop type arguments that restate their defaults (`Effect.Effect<A, E, never>` is now written `Effect.Effect<A, E>`), and `SignalEmitter`'s private fields lose their leading underscores. The types themselves are unchanged.
- 7d1a6d0: Include `CHANGELOG.md` in the published tarball, so the release notes can be read from `node_modules`.

## 0.6.1

### Patch Changes

- 815d27a: The `effect` peer range is now `^4.0.0` (was `>=4.0.2`), and so is effect-sveltekit's optional `@effect/platform-node` peer, per the peer-range policy: the floor is raised only when a dependency requires it. To support 4.0.0 and 4.0.1, `Store.toStream`, the SvelteKit `page` / `navigating` / `updated` streams and `Realtime.fromEventSource` / `fromWebSocket` again forward a failed setup to the stream themselves (on those releases `Stream.callback` dropped it and the stream hung); on 4.0.2 and later this changes nothing.

## 0.6.0

### Minor Changes

- b5fd599: Tighten the public API to the Effect lint preset (#185). Breaking changes:

  **effect-svelte**

  - `getRuntime()` and `RuntimeContext.get()` throw the new exported `RuntimeNotFoundError` (a `Schema.TaggedError`, `_tag: "RuntimeNotFoundError"`, same `message`) instead of a plain `Error`.
  - `useScope()` returns the new exported `ScopeRef` interface (`{ readonly current: Scope.Closeable | null }`).

  **effect-sveltekit**

  - The public error classes are now `Schema.TaggedError`s: `NavigationError`, `ApplyActionError`, `EventSourceError`, `WebSocketError`, `UpdateCheckError` and `ParseError`. Their `_tag`s, fields and constructors are unchanged; each now carries a schema (`cause` fields are `Schema.Defect()`), and constructing one validates its fields (`NavigationError`'s `operation` must be one of the listed operations).
  - The `RemoteFunction` factories throw the new exported `RemoteFunctionUsageError` (same messages) instead of a plain `Error` when called with a schema but no handler, or when the installed SvelteKit lacks `query.live`.
  - `QueryLiveFn` (and so `RemoteFunction.query.live` / `queryLive`) now returns SvelteKit's `RemoteLiveQueryFunction` instead of `RemoteQueryFunction`. The new type is what kit 3's `query.live` actually returns; the old one was wrong.
  - `KitError.body` and `SvelteKit.error(status, body)` take the new exported `KitErrorBody`: a message string, or your app's `App.Error` with `status` optional (the body SvelteKit's own `error()` accepts) instead of any `Record<string, unknown>`. Declare extra fields on `App.Error` in `src/app.d.ts`.
  - `KitActionFailure<T>`'s type parameter is unconstrained and defaults to `undefined`, as SvelteKit's `fail()`.
  - `Errors.AnyTagged` is removed. `Errors.toSvelteKit` without a type argument now types its callbacks' error as `Tagged` (only `_tag`); pass your error union (`Errors.toSvelteKit<AppError>(…)`) to read its fields.
  - `State`'s `CurrentPageShape` is renamed `CurrentPageService`, and `ReadonlyPage.data` is `App.PageData`.
  - `useRemoteQuery` returns the new exported `RemoteQueryResult<T>` interface.
  - `Remote.RemoteSubmit` and `Remote.submitForm` take SvelteKit 3's `submit()`, which resolves with a `boolean`.
  - `TestRequestEvent`'s `locals` option is typed `App.Locals` and `platform` `App.Platform`.
  - The adapter: `AssetSource.fileSystem` / `makeHandler`'s `prerendered` option accepts any `Iterable<string>` (the build's `Set` still works). A rejected SvelteKit `server.init` / `server.respond` or Cloudflare assets `fetch` is still a defect, now wrapping the rejection in the exported `SvelteKitServerError` / `AssetFetchError` (the original value is its `cause`).
  - `Endpoint.fromStream`'s default `data:` encoder is Effect's JSON schema encoder; an element JSON cannot represent (such as a `bigint`) ends the stream with a defect.
  - The endpoint error log (`Endpoint error: …`) is written through Effect's `Console` service; with the default `Console`, the output is unchanged.

  The `effect-sveltekit` README now says why it lists `effect-svelte` as a dependency, and that an app importing `effect-svelte` itself must list it too (#186).

### Patch Changes

- b0c3462: Declare `"sideEffects": false`, so a bundler drops the modules a consumer's imports do not reach. A universal `src/hooks.ts` that imports only `ResponseHeaders` from `@thomasfosterau/effect-sveltekit` now adds `response-headers.js` and `transport.js` to the client entry instead of the whole root entry (the default runtime, `HttpClient`, `Stream` and the remote-function helpers). Every published module only declares at load; a test in each package guards both that and the tree-shaking. Reaching a member through a namespace export (`Hooks.responseHeadersTransporter`, `Remote.*`, …) still keeps every module that namespace reaches; #191 tracks that.
- 8a739b2: Internal cleanup from adopting the Effect lint preset, with no change to the public API:

  - `dist/` imports Effect modules by path (`effect/Effect`, `effect/Layer`, …) instead of from the `effect` barrel.
  - Type assertions that remain carry a documented invariant, and loops, `typeof` checks and `try` / `catch` blocks are rewritten with `effect/Array`, `effect/Record`, `effect/Predicate` and `Result`, preserving behaviour.
  - `effect-sveltekit`: query-string and form-data objects built by the request parsers now keep a `__proto__` key as an own property rather than dropping it; `causeToThrowable`'s return type is narrowed to `Redirect | HttpError | EffectCauseError`.
  - Package `homepage` links point at the `trunk` branch.

## 0.5.0

### Minor Changes

- 49776fa: The `effect` peer range is now `>=4.0.2` (was `>=4.0.0-rc.118`), and `effect-sveltekit`'s optional `@effect/platform-node` peer is `>=4.0.2` too. 4.0.2 is the release both packages are built and tested against, so the published floor is now a tested version. If your app is on an `effect` 4.0 release candidate, 4.0.0 or 4.0.1, upgrade `effect` (and every `@effect/*` package, which must stay on the same version as `effect`) to 4.0.2 or later; the install commands in the READMEs no longer use the `rc` dist-tag, which still points at `4.0.0-rc.118`.
- 08213ef: `SignalEmitter` now buffers and multicasts, backed by a `PubSub`. Values emitted while no run of `emitter.stream` is connected are buffered and delivered first to the next run that connects, so the initial `emit` from a `$effect` (which usually runs before `useStream`'s run has connected) is no longer lost. Every run connected at once receives every value emitted while it is connected, where previously only the most recently started run did. By default the buffer keeps only the latest value, since the emitter bridges state; the new `SignalEmitterOptions` (`new SignalEmitter({ bufferSize })`) keeps more, and `bufferSize: 0` restores the old behaviour of dropping values emitted while no run is connected. `bufferSize` is rounded down to an integer (a negative size counts as `0`), and a non-finite one makes the constructor throw a `RangeError`. It limits only the buffer kept while no run is connected: a connected run that falls behind queues values without bound. Buffered values go only to the run that takes them: a run that connects while another is already connected starts with the next emitted value.
- b563378: Rename the keyed-`Reactivity` hooks to follow the package's `useX` hook naming: `reactiveQuery` is now `useReactiveQuery`, `reactiveStream` is now `useReactiveStream` and `reactiveMutation` is now `useReactiveMutation`. Their signatures and behaviour are unchanged. The old names stay exported as `@deprecated` aliases of the same functions for this minor release and will be removed in the next one, so replace `reactiveQuery(` with `useReactiveQuery(` (and likewise for the other two) when you upgrade. Their option and handle types are renamed to match: `ReactiveOptions` is now `UseReactiveOptions`, and `ReactiveQueryReturn`, `ReactiveStreamReturn` and `ReactiveMutationReturn` are now `UseReactiveQueryReturn`, `UseReactiveStreamReturn` and `UseReactiveMutationReturn`. `useDerived`'s handle type `DerivedReturn` is renamed to `UseDerivedReturn` to match the other hooks' `UseXReturn` types. The old type names stay exported as `@deprecated` type aliases for the same release. `useReactiveMutation`'s TSDoc now documents its error channel, and that it invalidates its keys only when the mutation succeeds. The README describes the naming rule: every hook is `useX`, option and handle types are named after their hook or hook family (`UseXOptions`, `UseXReturn`; the `useReactive*` and atom hooks share their family's types), and the `useReactive*` hooks are the ones that take `Reactivity` keys.

### Patch Changes

- 061dac3: `useDerived` and `useReactiveQuery` now track only the reactive state their thunks read (`useDerived`'s `fn`, `useReactiveQuery`'s `keys` and `effectFn`), matching `useEffect(effect, { immediate: true })`. The Effect is started untracked, so state it reads while running no longer restarts it, even when that read happens synchronously (inside `Effect.sync`, or an `Effect.gen` before its first async step). Previously such a read became a dependency only when it happened before the Effect's first async boundary, so whether a change restarted the run depended on timing. If a run should restart when some state changes, read that state in the thunk, as in `useDerived(() => search(query))`.
- d2bf610: `useReactiveMutation`'s `run()` and `useMutation`'s `mutate()` now run untracked, so calling them from an `$effect` no longer makes that effect depend on the state the mutation reads. Previously the caller's `$effect` re-ran (and so started the mutation again) whenever state changed that was read by the `keys` / `effect` thunks, by `fn`, by the Effect before its first async step, by the `onMutate` / `onSuccess` / `onError` / `onSettled` callbacks or `invalidates` thunk when the Effect settled synchronously, or by the queries a synchronous success re-ran through invalidation. This matches `useInvalidateKeys`, which already invalidates untracked.
- 8178da4: `useReactiveStream` now restarts when the reactive state its `keys` or `effect` thunk reads changes, as its TSDoc promised and as `useReactiveQuery` does: the running stream is interrupted and a new one starts with the new keys and Effect, its `values` empty again. Previously the thunks were read only when the stream first started (Svelte runs a `createSubscriber` start callback untracked), so a change such as a new `userId` was ignored. As with `useReactiveQuery`, only the thunks' reads are dependencies: state the Effect reads while running does not restart the stream. `useInvalidateKeys`'s invalidator now runs untracked, so calling it from an `$effect` no longer makes that effect depend on the state the re-run queries read synchronously.
- 497421f: Fix the `Stream.callback` helpers written against Effect v3's cleanup contract. Effect v4's `Stream.callback` runs the Effect its callback returns as the stream's setup, so the cleanup now goes in a finalizer on the stream's scope:

  - `Store.toStream` no longer unsubscribes from the store as soon as the stream starts; it delivers every later update and unsubscribes when the stream ends or is interrupted.
  - `SignalEmitter` no longer drops every `emit()` after the stream starts; `emit()` feeds the running stream and disconnects when it ends or is interrupted.
  - `Realtime.fromEventSource` and `Realtime.fromWebSocket` now close the `EventSource` / `WebSocket` when the stream ends or is interrupted, instead of leaving it open.

- 6a1a634: Fix `useEffect(effect, { immediate: true })`, `useQuery`, `useDerived` and `useReactiveQuery` re-running in a loop until Svelte throws `effect_update_depth_exceeded`. Starting or settling a run read the hook's own result state inside its `$effect`, so every transition re-ran the effect; those reads are now untracked. `immediate: true` now starts the run untracked, like a `run()` from an event handler, so state the Effect reads synchronously no longer restarts it, and `setData` can be called from an `$effect`.

## 0.4.2

### Patch Changes

- 4d2b3be: Docs: the `useDebouncedSearch` and `useAtomResult` TSDoc examples import app modules through `#lib/…` (SvelteKit 3 replaced the `$lib` alias).

## 0.4.1

### Patch Changes

- d8b1fc7: Docs: every exported option and return type now has a TSDoc summary, the `Remote.call*` / `submitForm*` helpers and the standalone remote-function exports (`query`, `form`, `command`, `prerender`, `requested`, `RemoteFunction`) are documented, including that a rejected remote call surfaces as a defect (#101), and the `effect-svelte` module header describes the package.
- 3ad9c87: Tested against effect 4.0.0 (and `@effect/platform-node` 4.0.0); peer floor unchanged at `>=4.0.0-rc.118`. README: the version guidance now says to keep `effect` and its companions on the same exact version rather than the same `4.0.0-rc.x` one.
- 52734ab: Docs: the package README is now the full API reference (moved from the monorepo README), including every published entry point (`./testing`, `./adapter/handler`, `./adapter/serve`) and the hooks the summary had left out.

## 0.4.0

### Minor Changes

- 7a385e3: **Breaking:** require `effect@>=4.0.0-rc.118` (and `@effect/platform-node@>=4.0.0-rc.118` for `@thomasfosterau/effect-sveltekit`). The peer ranges move from `^4.0.0-beta.75`, so consumers on any beta, or on rc.112 through rc.117, fall outside the range and must upgrade `effect` and every `@effect/*` package together.

  The published code now imports `effect/<module>` instead of the removed `effect/unstable/<module>` paths (`effect/http/*`, `effect/http-api/*`, `effect/reactivity/*`), so the built `dist` cannot load against an earlier `effect`. The public `.d.ts` of `apiClient` / `fromApi` changes: `Groups` is now constrained by `HttpApiGroup.Constraint` (was `HttpApiGroup.Any`) and `HttpApi` is invariant in `Groups`.

- 6df0358: Add a Svelte 5 binding for `effect/reactivity` atoms — `useAtomResult` (SSR-safe `AsyncResult` reads with stale-while-revalidate), `useAtom` (read / write any atom), `invalidateAtomKeys` (keyed invalidation through the registry's own `Reactivity` instance) and `makeAtomRegistry` / `provideAtomRegistry` / `getAtomRegistry` — plus `useDebouncedSearch`, a debounced, latest-wins, interruptible typeahead controller built on `useStream`.
- bbd3b69: Build on the shared library toolchain: Vite+ 0.3.0 (vitest 4.1.11), the TypeScript 6/7 alias split (declarations are now emitted by the TypeScript 6 compiler instead of `@typescript/native-preview`), a strict pnpm catalog (peer ranges are unchanged, now published from `catalog:peers`), and Changesets CLI v3. No API changes.

### Patch Changes

- ba6e2e3: Document behaviour inherited from Effect rc.118. `ConfigProvider.fromEnv` treats an empty string as a missing value, so `sveltekitConfigProvider`, `sveltekitConfig`, `readConfig` and the adapter's `*_ORIGIN`, `*_XFF_DEPTH`, `*_HOST` and `*_PORT` variables now fail (`Config.String`), take their `withDefault` (including `Config.Int`, which used to fail) or become `None` (`Config.option`) on `""`; tests now pin this. The Atom runtime memo map is now per registry, so layers are no longer shared across separate atom registries. The install docs now say `effect@rc` and `@effect/platform-node@rc`, and a `Stream.scan` JSDoc example uses the lazy seed.

## 0.3.2

### Patch Changes

- 9d46d99: Add a `svelte` export condition to `package.json` (pointing at the same ESM
  files as `import`), so bundlers detect this package as a Svelte library.
  Without it, Vite prebundles the package with its own copy of Svelte's context
  internals (every `setContext` throws `lifecycle_outside_component`), and
  Vitest resolves Svelte's server runtime in jsdom projects — consumers no
  longer need `optimizeDeps.exclude` / `server.deps.inline` workarounds for this
  package.

## 0.3.1

### Patch Changes

- 6126100: Fix `useLiveStream` re-subscribing on every emission.

  `startWaiting()` read the previous result inside the hook's `$effect`,
  registering the result state itself as a dependency; every emission then wrote
  that state, invalidating the effect and interrupting/re-subscribing the stream
  for its whole lifetime. Symptoms: `current.waiting` never cleared after the
  first emission, and the stream thunk re-ran roughly once per emission instead
  of once per reactive-input change. The previous-value read is now untracked.

## 0.3.0

### Minor Changes

- 16c5a17: Add typed runtime contexts and a live-stream hook.
  - `createRuntimeContext<R>(name?)` mints a dedicated, fully-typed runtime
    context (built on Svelte's `createContext`, one instance per call) so
    libraries with a service-typed `ManagedRuntime` can expose their own context
    without colliding with the default context or each other. `get()` returns the
    precise `RuntimeLike<R>` and throws an actionable error when unset.
  - Every hook now accepts `options.runtime`, taking precedence over the ambient
    context and constraining the effect's `R` to what that runtime provides. The
    existing untyped default context keeps working unchanged.
  - `useLiveStream(stream, options?)` subscribes to a live `Stream`, tracking the
    latest emission (replace, not append) with reactive re-subscription
    (stale-while-revalidate) when the thunk's reactive inputs change. Teardown
    interruption never surfaces as a `Failure`. It exposes a reactive `promise`
    for `experimental.async` + `<svelte:boundary>` templates, and an `initial`
    seed for a synchronous, SSR-safe first render.

  The Svelte peer dependency moves to `>=5.40` (required for `createContext`).

## 0.2.0

### Minor Changes

- 1e07c24: Add a Svelte 5 async bridge and debounced reactive queries: `useQueryPromise(effect)` exposes a `promise` for `{#await}` / `<svelte:boundary>`, and `useDerived` gains a `{ debounce }` option to coalesce rapid dependency changes (e.g. debounced search) (#50).
- afb28d7: Add `useMutation` — a TanStack-Query-shaped mutation hook (`current`, `mutate(input)`, `reset()`) with `onMutate` / `onSuccess` / `onError` / `onSettled` callbacks, optimistic-update context threading, and reactivity-key `invalidates`. Enrich `useQuery` (and `useEffect`) with `setData` (optimistic local write) and `isStale` (#49).
- 0e2f004: Add `useWritableRef` — a two-way binding between an Effect `SubscriptionRef` and Svelte runes. Reading `current` tracks the ref reactively and assigning writes back, so it works directly with `bind:value`; `set` / `update` are also provided for imperative writes (#48).

## 0.1.0

### Minor Changes

- c15519f: Initial release of `@thomasfosterau/effect-svelte` — an Effect v4-native
  integration for Svelte 5 runes.
  - Runtime context (`provideRuntime` / `getRuntime`, `SvelteRuntime`) and
    component-lifecycle scopes (`useScope` / `useScopeCallback`).
  - Reactive hooks that expose Effect's native
    `AsyncResult` (`effect/unstable/reactivity/AsyncResult`) via a `.current`
    accessor, with stale-while-revalidate `waiting` semantics: `useEffect`,
    `useQuery`, `useDerived`, `useStream`, `useSubscriptionRef`, `usePubSub`, and the
    keyed-reactivity hooks `reactiveQuery` / `reactiveStream` / `reactiveMutation`
    / `useInvalidateKeys`. The subscription hooks are built on Svelte's
    `createSubscriber`.
  - Svelte store interop via the `Store` namespace: `Store.toStream` (a Svelte
    readable store as a `Stream`) for the Svelte → Effect direction, and
    `Store.fromStream` / `Store.fromSubscriptionRef` / `Store.fromPubSub` /
    `Store.fromQueue` / `Store.fromRef` for surfacing Effect sources as Svelte
    readable stores. `SignalEmitter` bridges reactive `$state` into a `Stream`.
