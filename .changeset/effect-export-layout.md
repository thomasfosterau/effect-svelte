---
"@thomasfosterau/effect-svelte": minor
"@thomasfosterau/effect-sveltekit": minor
---

**Breaking:** both packages now follow Effect's export layout. Each module is a PascalCase subpath, and the entries (`@thomasfosterau/effect-svelte`, `@thomasfosterau/effect-sveltekit`, `…/server`, `…/client`) export modules as namespaces instead of flat names. No function or type was renamed, so only import statements have to move:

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
