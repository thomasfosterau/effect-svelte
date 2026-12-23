/**
 * Universal SvelteKit helpers for Effect integration, for code that runs on both
 * the client and the server. Server-only helpers are in
 * `@thomasfosterau/effect-sveltekit/server`, client-only ones in
 * `@thomasfosterau/effect-sveltekit/client`.
 *
 * Each module is a namespace here and a subpath of its own. Prefer the subpath
 * in code that reaches the browser, such as `src/hooks.ts`
 * (`import { transport } from "@thomasfosterau/effect-sveltekit/Hooks"`): the
 * published build turns each namespace into a single object, so reaching one
 * member through it keeps the namespace's every member (and what they import),
 * while a named import keeps only what it uses.
 */

/** Wrap an Effect as a universal `load`, on the default runtime or your own layer. */
export * as UniversalRuntime from "./UniversalRuntime.js";

/** Effect wrappers for the universal hooks (`hooks.ts`): `reroute` and the `transport` helpers. */
export * as Hooks from "./Hooks.js";

/** Call remote functions as Effects (`callQuery`, `callCommand`, `liveQueryStream`, ...). */
export * as Remote from "./Remote.js";

/** A typed `HttpApiClient` for an `Endpoint.fromApi`, over a load event's `fetch`. */
export * as ApiClient from "./ApiClient.js";

/** Yieldable `redirect` / `error` / `fail`, and the default boundary translator. */
export * as SvelteKit from "./SvelteKit.js";

/** The `SvelteKitRequestEvent` service, and running an Effect for one request event. */
export * as SvelteKitRuntime from "./SvelteKitRuntime.js";

/** Services for a request's cookies, response headers and locals. */
export * as RequestServices from "./RequestServices.js";

/** A response-headers buffer that can be returned from `load`. */
export * as ResponseHeaders from "./ResponseHeaders.js";

/** SvelteKit `$env` as an Effect `ConfigProvider`. */
export * as EnvConfig from "./EnvConfig.js";

/** Register the app's `transport` hook to type-check server load and action output. */
export * as Transportable from "./Transportable.js";
