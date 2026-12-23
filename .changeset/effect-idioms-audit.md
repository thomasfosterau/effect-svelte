---
"@thomasfosterau/effect-sveltekit": minor
"@thomasfosterau/effect-svelte": patch
---

`KitRedirect`, `KitError` and `KitActionFailure` are `Schema.TaggedError` classes, so an instance can be yielded directly (`yield* new KitError({ status: 404 })`).

**Breaking:** their constructors take one object instead of positional arguments. `SvelteKit.redirect`, `SvelteKit.error` and `SvelteKit.fail` are unchanged, so only code that calls the constructors itself has to move:

- `new KitRedirect(303, "/login")` → `new KitRedirect({ status: 303, location: "/login" })`
- `new KitError(404, "Not found")` → `new KitError({ status: 404, body: "Not found" })`
- `new KitActionFailure(422, data)` → `new KitActionFailure<typeof data>({ status: 422, data })` (the type of `data` is no longer inferred by the constructor, and defaults to `unknown`)

**Fixed:**

- A `serverLoad` no longer re-runs on every navigation to another route. Naming its span read `event.route`, which SvelteKit recorded as a dependency of the load.
- `Endpoint.fromStream` removes line breaks from an event's name and id, so a value cannot add fields or events to the stream, and splits `data` on `\r` and `\r\n` as well as `\n`. An event named `message` is now written unnamed, which clients dispatch the same way.

**Added:** spans for universal loads (`load <route>`), remote functions (`remote query`, `remote form`, …) and the request decoders (`effect-sveltekit/decodeJson`, …).

The doc comments of `useAtomResult`, `defer` and `renderUi` are corrected.
