/** The per-request layers behind the server and universal runtimes. */

import type { RequestEvent } from "@sveltejs/kit";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import {
  SvelteKitCookies,
  SvelteKitLocals,
  SvelteKitResponseHeaders,
  type SvelteKitCookiesInterface,
  type SvelteKitResponseHeadersInterface,
  type SvelteKitServices,
} from "../RequestServices.js";
import { SvelteKitRequestEvent } from "../SvelteKitRuntime.js";

/** The three request services {@link requestServicesFrom} builds from an event. */
interface RequestServices {
  cookies: SvelteKitCookiesInterface;
  responseHeaders: SvelteKitResponseHeadersInterface;
  locals: App.Locals;
}

/**
 * Build all three request services directly from a {@link RequestEvent},
 * without going through {@link SvelteKitRequestEvent}.
 */
export const requestServicesFrom = (event: RequestEvent): RequestServices => {
  const { cookies } = event;
  return {
    cookies: {
      get: (...args) => Effect.sync(() => cookies.get(...args)),
      getAll: (...args) => Effect.sync(() => cookies.getAll(...args)),
      set: (...args) => Effect.sync(() => cookies.set(...args)),
      delete: (...args) => Effect.sync(() => cookies.delete(...args)),
      serialize: (...args) => Effect.sync(() => cookies.serialize(...args)),
    },
    responseHeaders: { set: (headers) => Effect.sync(() => event.setHeaders(headers)) },
    locals: event.locals,
  };
};

/** Whether a universal load event is a server-side `RequestEvent` (it carries a `request`). */
export const isRequestEvent = <Event>(event: Event): event is Event & RequestEvent =>
  Predicate.hasProperty(event, "request") && Boolean(event.request);

/** Layer with the per-request services for a server-side request. */
export const requestLayer = (event: RequestEvent): Layer.Layer<SvelteKitServices> => {
  const services = requestServicesFrom(event);
  return Layer.mergeAll(
    FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, event.fetch))),
    Layer.succeed(SvelteKitRequestEvent, event),
    Layer.succeed(SvelteKitCookies, services.cookies),
    Layer.succeed(SvelteKitResponseHeaders, services.responseHeaders),
    Layer.succeed(SvelteKitLocals, services.locals),
  );
};

/** Layer providing `HttpClient` backed by an arbitrary fetch implementation. */
export const fetchLayer = (fetchFn: typeof globalThis.fetch): Layer.Layer<HttpClient.HttpClient> =>
  FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchFn)));
