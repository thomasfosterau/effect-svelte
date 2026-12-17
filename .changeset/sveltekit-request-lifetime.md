---
"@thomasfosterau/effect-sveltekit": minor
---

Requests now own their work, and the default remote functions share the server runtime.

- **Client disconnects interrupt handlers.** Every server wrapper (`serverLoad`, `action`, `endpoint`, `makeServerRuntime`'s wrappers, `makeRuntimeAdapter`'s, remote functions) runs its effect with `event.request.signal`, and the bundled adapter aborts that signal when the connection closes before SvelteKit answers. An interrupted run settles as `error(499)`, which skips `handleError`. `RequestRuntimeRunners` and `ScopedRequestRuntime` take an optional `Effect.RunOptions` as a second argument; a custom provider that ignores it keeps working.
- **`defer` belongs to the request.** The deferred effect is interrupted when the client disconnects, and `RequestRuntime.fromLayerPerRequest` disposes its runtime only after deferred work has settled (in the background, so streaming is not held up), instead of while that work is still using it.
- **Default remote functions** (`query`, `form`, `command`, `prerender`, …) run on the default server runtime, so their handlers get the same `SvelteKitServices` as `serverLoad` (cookies, locals and response headers included) and reuse the request runtime `makeServerRuntime().handle` installed. They no longer build an undisposed `ManagedRuntime` per call.
- `runWithSvelteKitRuntime` releases its request layer when the run ends. `SvelteKitRuntime.forRequest` and `SvelteKitRuntime.extend` are deprecated: they return a runtime the caller must `dispose()`. Use `RequestRuntime.fromLayerPerRequest` with `makeRuntimeAdapter`, or `makeServerRuntime`.
- `useRemoteQuery` also takes a thunk (`useRemoteQuery(() => getPost(id))`), so the resource follows the `$state` the thunk reads. Passing a resource directly still works.
