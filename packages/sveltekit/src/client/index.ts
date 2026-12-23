/**
 * Client-only SvelteKit helpers for Effect integration.
 *
 * Each module is a namespace here and a subpath of its own. Prefer the subpath
 * in the browser bundle
 * (`import { goto } from "@thomasfosterau/effect-sveltekit/client/Navigation"`):
 * the published build turns each namespace into a single object, so reaching
 * one member through it keeps the namespace's every member (and what they
 * import), while a named import keeps only what it uses.
 */

/**
 * Effect wrappers for `$app/navigation`: promise-returning helpers (`goto`,
 * `invalidate`, ...) and lifecycle events (`beforeNavigate`, `afterNavigate`,
 * `onNavigate`).
 */
export * as Navigation from "./Navigation.js";

/** Effect bridge for `$app/state`: the current page as a `Stream` of snapshots. */
export * as State from "./State.js";

/** A remote query as an `AsyncResult`. */
export * as RemoteQuery from "./RemoteQuery.svelte.js";

/**
 * Realtime bridges: an SSE endpoint or a WebSocket as an Effect `Stream`
 * (counterpart to the server's `Endpoint.fromStream`).
 */
export * as Realtime from "./Realtime.js";

/**
 * Effect bridge for native form actions (`$app/forms`): an Effect-based
 * `use:enhance` `SubmitFunction`, plus `applyAction` / `deserialize`.
 */
export * as Forms from "./Forms.js";

/** Effect wrappers for the client-side hooks (`hooks.client.ts`): `handleError` and `init`. */
export * as Hooks from "./Hooks.js";

/** Call remote functions as Effects (`callQuery`, `callCommand`, `liveQueryStream`, ...). */
export * as Remote from "../Remote.js";
