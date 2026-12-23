/**
 * Server-only SvelteKit helpers for Effect integration.
 *
 * Each module is a namespace here and a subpath of its own, so
 * `Route.serverLoad` is also
 * `import { serverLoad } from "@thomasfosterau/effect-sveltekit/server/Route"`.
 */

/**
 * The wrappers a route's exports use: `Route.serverLoad`, `Route.action`,
 * `Route.actions` and `Route.endpoint`.
 */
export * as Route from "./Route.js";

/**
 * App-wide runtime: define your application's Effect services once and share
 * them across every request.
 */
export * as ServerRuntime from "./ServerRuntime.js";

/**
 * How the per-request execution context is obtained. The `RequestRuntime.from*`
 * constructors make a `RequestRuntimeProvider` (from a consumer-owned runtime on
 * `event.locals`, a package-built per-request runtime, a build-once
 * `ManagedRuntime`, or a `Layer`), and `RequestRuntime.makeRuntimeAdapter` binds
 * the route wrappers to it, so a handler's services are your own application
 * catalogue.
 */
export * as RequestRuntime from "./RequestRuntime.js";

/**
 * Effect wrappers for the server-side hooks (`hooks.server.ts`): `handle`,
 * `handleFetch`, `handleError`, and `init`.
 */
export * as Hooks from "./Hooks.js";

/**
 * SvelteKit `+server.ts` endpoints backed by Effect: `fromApi` (an `HttpApi`),
 * `fromRouter` (an `HttpRouter`), `fromHttpEffect` (a single HTTP route effect)
 * and `fromStream` (server-sent events).
 */
export * as Endpoint from "./Endpoint.js";

/** SvelteKit's remote functions (`query`, `form`, `command`, `prerender`) with Effect handlers. */
export * as RemoteFunction from "./RemoteFunction.js";

/**
 * Schema-driven request parsing. Each helper reads a part of the current
 * request (route params, search params, JSON body, or form data) and validates
 * it against an Effect `Schema` or Standard Schema V1 validator; a validation
 * failure is a `ParseError`.
 */
export * as RequestParse from "./RequestParse.js";

/**
 * `StreamedLoad.defer` runs a slow Effect in the background of a `serverLoad`,
 * so SvelteKit streams its result while sending the initial HTML immediately.
 */
export * as StreamedLoad from "./StreamedLoad.js";

/**
 * Render an `effect/ui` component tree in a server `load`, for
 * `useEffectUiHydrate` from `@thomasfosterau/effect-svelte` to hydrate.
 */
export * as EffectUi from "./EffectUi.js";

/**
 * A `translateError` built from a tag-keyed catalogue:
 * `Errors.toSvelteKit({ NotFound: 404, Forbidden: 403, Redirect: "redirect", HttpError: "status" })`.
 */
export * as Errors from "./Errors.js";

// The universal modules a server module reaches for, from the root entry.

/** Yieldable `redirect` / `error` / `fail`, and the default boundary translator. */
export * as SvelteKit from "../SvelteKit.js";

/** The `SvelteKitRequestEvent` service, and running an Effect for one request event. */
export * as SvelteKitRuntime from "../SvelteKitRuntime.js";

/** Services for a request's cookies, response headers and locals. */
export * as RequestServices from "../RequestServices.js";

/** A response-headers buffer that can be returned from `load`. */
export * as ResponseHeaders from "../ResponseHeaders.js";

/** SvelteKit `$env` as an Effect `ConfigProvider`. */
export * as EnvConfig from "../EnvConfig.js";
