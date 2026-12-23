# `@thomasfosterau/effect-sveltekit`: hooks, `transport` and `ResponseHeaders`

SvelteKit's hook files (`src/hooks.ts`, `src/hooks.server.ts`, `src/hooks.client.ts`) written as Effects, the universal `transport` hook built from Effect schemas, and a response-headers buffer that rides through `load` data. Related pages: [loads, actions, endpoints and runtimes](sveltekit-server.md), the [Vite plugin](sveltekit-vite-plugin.md).

- [Hooks as Effects (`Hooks`)](#hooks-as-effects-hooks)
- [`transport` hook from Effect Schema](#transport-hook-from-effect-schema)
- [Response-headers buffer (`ResponseHeaders`)](#response-headers-buffer-responseheaders)
- [Import the universal helpers by name](#import-the-universal-helpers-by-name)

## Hooks as Effects (`Hooks`)

Every SvelteKit hook has an explicit Effect wrapper, grouped into a `Hooks` namespace per hook file (mirroring the [Vite plugin's auto-wrap table](sveltekit-vite-plugin.md#supported-exports)). In `src/hooks.ts`, import the universal members by name from `@thomasfosterau/effect-sveltekit/Hooks` (see [Import the universal helpers by name](#import-the-universal-helpers-by-name) for why):

| Import path                               | `Hooks` members                                                                                                                                                    | Runs on                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `@thomasfosterau/effect-sveltekit`        | `reroute`, `effectTransport`, `transport`, `transporter`, `markerTransporter`, `optionTransporter` and the other Effect transporters, `responseHeadersTransporter` | universal runtime (`HttpClient` via event fetch) |
| `@thomasfosterau/effect-sveltekit/server` | `handle`, `handleFetch`, `handleError`, `init`                                                                                                                     | server runtime (`HttpClient` + `RequestEvent`)   |
| `@thomasfosterau/effect-sveltekit/client` | `handleError`, `init`                                                                                                                                              | a bare Effect runtime                            |

```ts
// src/hooks.ts
import { reroute as effectReroute } from "@thomasfosterau/effect-sveltekit/Hooks";
import { Effect } from "effect";

export const reroute = effectReroute((event) =>
  Effect.succeed(event.url.pathname === "/old" ? "/new" : undefined),
);
```

```ts
// src/hooks.server.ts
import { Hooks } from "@thomasfosterau/effect-sveltekit/server";
import { Effect } from "effect";

export const init = Hooks.init(Effect.logInfo("server starting up"));

export const handle = Hooks.handle(({ event, resolve }) =>
  Effect.gen(function* () {
    const start = Date.now();
    const response = yield* Effect.promise(async () => resolve(event));
    yield* Effect.logInfo(`${event.url.pathname} -> ${response.status} (${Date.now() - start}ms)`);
    return response;
  }),
);

export const handleError = Hooks.handleError(({ error, event }) =>
  Effect.gen(function* () {
    const id = crypto.randomUUID();
    yield* Effect.logError(`${event.url.pathname} (${id})`, error);
    return { message: "Internal Error", id };
  }),
);
```

```ts
// src/hooks.client.ts
import { Hooks } from "@thomasfosterau/effect-sveltekit/client";
import { Effect } from "effect";

export const handleError = Hooks.handleError(({ error }) =>
  Effect.as(Effect.logError("client navigation failed", error), {
    message: "Something went wrong",
  }),
);
```

To additionally provide your application's services to the server hooks, use the matching methods on an [app-wide runtime](sveltekit-server.md#app-wide-runtime) (`runtime.handle`, `runtime.handleFetch`, `runtime.handleError`, `runtime.init`). The same exports also work as bare Effects (no explicit wrapper) when the `effectKit()` Vite plugin is enabled.

## `transport` hook from Effect Schema

SvelteKit's universal `transport` hook moves non-POJO values from server `load`s, form actions and remote functions to the browser. `effectTransport` is the whole hook for an Effect app: a transporter for each of Effect's data types, plus entries for the app's own types.

```ts
// src/hooks.ts
import { effectTransport } from "@thomasfosterau/effect-sveltekit/Hooks";
import { User } from "$lib/user"; // a Schema.Class

export const transport = effectTransport({ User });
```

| Type               | Crosses as                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `Option`           | `Some(value)` as `[value]`, `None` as `[]` ([below](#option-values-optiontransporter))                          |
| `Result`, `Exit`   | the tag and the success or failure (an `Exit`'s failure as its `Cause`)                                         |
| `Cause`            | its reasons in order; a `Die` defect that is an `Error` as its name and message only, rebuilt as `UnknownError` |
| `DateTime`         | epoch milliseconds, plus the zone (IANA name or offset) for a `Zoned`                                           |
| `Duration`         | nanoseconds as a `bigint` (`[]` for infinity)                                                                   |
| `BigDecimal`       | the unscaled `bigint` and the scale, exactly                                                                    |
| `Chunk`, `HashSet` | their elements                                                                                                  |
| `HashMap`          | its `[key, value]` entries                                                                                      |
| `Redacted`         | its label only: the client gets a `Redacted` of `undefined`, so a secret never leaves the server                |

Each built-in encodes structure only and leaves the contents to SvelteKit's serialiser, which walks them with the whole hook again: an `Option` of a `HashMap` of `DateTime`s crosses, and so does anything SvelteKit sends natively (`Date`, `Map`, `Set`, `bigint`, `URL`, …). The built-ins are keyed `Effect.<Type>` (`effectTransporters`); an extra under the same key replaces one.

Extras are schemas (a `Schema.Class`, a tagged error, a branded type: decoding needs the schema, so these can't be covered generically) or ready `Transporter`s. `transport(entries)` builds a hook from extras alone, without the built-ins. Live values (`Effect`, `Stream`, `Fiber`, functions) can't cross at all.

### Typed loads and actions: `Register`

Register the hook, and `serverLoad`, `action` and `actions` (the defaults from `./server`, a `makeServerRuntime` runtime's, and a `makeRuntimeAdapter` adapter's) reject at compile time any output that can't cross through it:

```ts
// src/hooks.ts, after the hook
declare module "@thomasfosterau/effect-sveltekit/Transportable" {
  interface Register {
    transport: typeof transport;
  }
}
```

```ts
// src/routes/notes/[id]/+page.server.ts
export const load = serverLoad((event) =>
  Effect.succeed({
    note: Option.some(note), // fine: Option and the note's contents cross
    // @ts-expect-error: NotTransportable<"an Effect is a live computation: run it in the load and return its result">
    later: fetchComments(event.params.id),
  }),
);
```

The check walks plain objects, arrays, `Map`s, `Set`s and promises, and inside the registered Effect containers (`Option<A>` crosses when `A` does). It rejects functions (so class instances with methods, unless their type is registered), `Effect`s, `Stream`s, `Fiber`s, `Redacted` (which the transporter would strip), and any Effect type whose transporter isn't in the hook. The page's `data` keeps the load's own types. A class instance with no methods passes the check structurally, so register its schema all the same. With nothing registered, nothing is checked.

### `Option` values: `optionTransporter`

Register `optionTransporter` once and any `Option` crosses the boundary, whatever its `Some` holds:

```ts
// src/hooks.ts
import {
  optionTransporter,
  transport as buildTransport,
} from "@thomasfosterau/effect-sveltekit/Hooks";

export const transport = buildTransport({ Option: optionTransporter });
```

(`effectTransport` registers it as `Effect.Option`.)

It encodes the structure only (`Some(value)` as `[value]`, `None` as `[]`) and leaves the value to SvelteKit's serialiser, which walks it with the whole `transport` again. A `Some` may therefore hold a `Date`, a `Map`, a `Set`, a `BigInt`, a `URL`, `undefined`, `null`, another `Option` or any other registered transport type. Look-alike objects such as `{ _tag: "None" }` are not claimed.

Do not register `Option` through a JSON codec:

```ts
// Hazard: type-checks, passes unit tests, and 500s the page at run time.
export const transport = buildTransport({
  Option: Schema.toCodecJson(Schema.Option(Schema.Unknown)),
});
```

A JSON codec encodes the value itself, and throws while the page is being serialised when a `Some` holds a value that is not JSON: a `Date` (a user record's `createdAt`, say), a nested `Option`, a `Map`, a `Set`, a `BigInt` or a `URL`. Nothing in the types warns of it. Use a schema entry only for an `Option` whose value needs that schema's own encoding.

### Other entries

`transporter(schema)` builds a single round-tripping entry from a `Schema.Codec`, and `markerTransporter` builds a deliberately lossy entry for a non-POJO wrapper whose contents should not round-trip: the value is detected on the server and reconstructed fresh on the client.

## Response-headers buffer (`ResponseHeaders`)

SvelteKit's `setHeaders` refuses `set-cookie`, throws when a header is set twice, and is out of reach of components rendering during SSR. The usual answer is a mutable headers buffer on `event.locals` that loads (and SSR components, via `page.data`) append to and a `handle` copies onto the response. `ResponseHeaders` is that buffer: a real `Headers` that serialises to `{}`, with a transport entry that reconstructs it empty on the client (its contents never leave the server):

```ts
// src/app.d.ts
declare global {
  namespace App {
    interface Locals {
      headers: import("@thomasfosterau/effect-sveltekit").ResponseHeaders;
    }
  }
}

// src/hooks.ts
import {
  effectTransport,
  responseHeadersTransporter,
} from "@thomasfosterau/effect-sveltekit/Hooks";
export const transport = effectTransport({ ResponseHeaders: responseHeadersTransporter });

// src/hooks.server.ts
import { ResponseHeaders } from "@thomasfosterau/effect-sveltekit/ResponseHeaders";
import type { Handle } from "@sveltejs/kit/hooks";

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.headers = new ResponseHeaders();
  const response = await resolve(event);
  event.locals.headers.appendTo(response.headers); // appends, so every set-cookie survives
  return response;
};

// src/routes/+layout.server.ts — expose the same buffer to every page
export const load = ({ locals }) => ({ headers: locals.headers });
```

(`SvelteKitResponseHeaders`, the per-request _service_, wraps `setHeaders` for handler effects; `ResponseHeaders` is the buffer for everything `setHeaders` cannot do.)

## Import the universal helpers by name

Import the universal hook helpers by name, as above, rather than through the `Hooks` namespace. `src/hooks.ts` runs on every page, and the published build turns `Hooks` into a single object: `Hooks.transport` keeps `Hooks.reroute` and the default universal runtime (with Effect's `HttpClient`, `Stream` and `ManagedRuntime`) in the client bundle, while the named imports from `…/Hooks` keep only the transport helpers. The same holds for `Remote`, whose members are named exports of `@thomasfosterau/effect-sveltekit/Remote` (`callQuery`, `callCommand`, …).
