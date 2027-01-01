/**
 * Runtime handler for the Effect SvelteKit adapter.
 *
 * `makeHandler` turns a built SvelteKit app (the `server` instance the adapter
 * generates with `builder.generateServerInstance`) into an Effect HTTP application that serves
 * static client assets, prerendered pages, and server-side rendered routes from
 * disk — the Node default.
 *
 * {@link makeHandlerWith} is the platform-neutral core: it takes an injected
 * {@link AssetSource} (where assets come from) and a `read` capability (how to
 * read server assets), so the same SvelteKit `HttpApp` can run on a Node server
 * or on Cloudflare Workers (assets from `env.ASSETS`).
 *
 * The returned app is an ordinary Effect value: it can be served with the
 * generated `build/index.js` entry (see `./serve.js`), mounted inside any
 * existing `effect/http` HTTP server, or converted to a `fetch` handler
 * (see {@link toWebHandler}).
 */

import type { Server as SvelteKitServer, ServerInitOptions } from "@sveltejs/kit";
import * as FileSystem from "effect/FileSystem";
import * as HttpMethod from "effect/http/HttpMethod";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Path from "effect/Path";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Stream from "effect/Stream";
import { AssetSource, type FileSystemAssetServices } from "./internal/assets.js";

export { AssetFetchError, AssetSource, type FileSystemAssetServices } from "./internal/assets.js";

/**
 * The services required by the SvelteKit HTTP application when serving assets
 * from the file system (the Node default). All of them are provided by
 * `NodeHttpServer.layer` from `@effect/platform-node`.
 */
export type SvelteKitHttpAppServices = FileSystemAssetServices;

/**
 * The SvelteKit application as a composable Effect HTTP handler: an effect that
 * produces an {@link HttpServerResponse.HttpServerResponse} for the current
 * request. The `HttpServerRequest` is supplied per request by the server. `R`
 * is the asset source's services (defaults to the file-system services).
 */
export type SvelteKitHttpApp<R = SvelteKitHttpAppServices> = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  never,
  R | HttpServerRequest.HttpServerRequest
>;

/** The SvelteKit build output {@link makeHandler} serves. */
export interface SvelteKitHandlerOptions {
  /** The SvelteKit `server` instance exported by the build output (`./server.js`). */
  readonly server: SvelteKitServer;
  /**
   * The application path, including any `paths.base` without its leading
   * slash (`"_app"`, or `"my-app/_app"` under a base), exported by the build
   * output (`./manifest.js`). Its `immutable/` subtree gets immutable cache
   * headers.
   */
  readonly appPath: string;
  /** The prerendered paths exported by the build output (`./manifest.js`'s `Set`, or any iterable). */
  readonly prerendered: Iterable<string>;
  /** The configured `paths.base`, exported by the build output (`./manifest.js`). */
  readonly base: string;
  /**
   * The client files the build wrote, as URL paths (the build's `manifest.js`
   * `clientFiles` set). When given, asset lookups for unlisted paths skip the
   * disk entirely. Optional: hand-written `makeHandler` callers may omit it.
   */
  readonly clientFiles?: Iterable<string>;
  /** Absolute path of the build output directory (contains `client/`, `server/`, `prerendered/`). */
  readonly dir: string;
  /**
   * Environment variables passed to the SvelteKit server (e.g. `process.env`),
   * in the shape SvelteKit's `Server.init` takes. Defaults to an empty map.
   */
  readonly env?: ServerInitOptions["env"];
  /** Prefix for the runtime configuration environment variables (ORIGIN, ...). */
  readonly envPrefix?: string;
  /**
   * The largest request body, in bytes, passed to SvelteKit. Overrides the
   * `BODY_SIZE_LIMIT` environment variable; `Infinity` turns the limit off.
   *
   * @defaultValue `BODY_SIZE_LIMIT`, or 512 KiB
   */
  readonly bodySizeLimit?: number;
}

/** Options for the platform-neutral SSR core, {@link makeHandlerWith}. */
export interface SvelteKitNeutralHandlerOptions<RAssets> {
  /** The SvelteKit `server` instance exported by the build output (`./server.js`). */
  readonly server: SvelteKitServer;
  /**
   * Environment variables passed to the SvelteKit server, in the shape
   * SvelteKit's `Server.init` takes. Defaults to an empty map; omit the key
   * rather than passing `undefined`.
   */
  readonly env?: ServerInitOptions["env"];
  /**
   * Prefix for the runtime configuration environment variables (ORIGIN, ...).
   * Defaults to no prefix; omit the key rather than passing `undefined`.
   */
  readonly envPrefix?: string;
  /**
   * The largest request body, in bytes, passed to SvelteKit: a larger
   * `Content-Length` is refused with 413 before the app runs, and a body that
   * streams past the limit is cut off and answered with 413. Overrides the
   * `BODY_SIZE_LIMIT` environment variable; `Infinity` turns the limit off.
   *
   * @defaultValue `BODY_SIZE_LIMIT`, or 512 KiB
   */
  readonly bodySizeLimit?: number;
  /** Where static client assets and prerendered pages come from. */
  readonly assets: AssetSource<RAssets>;
  /**
   * How to read a server asset (backs `read()` from `$app/server`). On Node
   * this streams from `<dir>/server`; on Workers, back it with the platform's
   * own mechanism.
   */
  readonly read: (file: string) => ReadableStream<Uint8Array>;
  /**
   * `"passthrough"` returns SvelteKit's web `Response` unchanged
   * (`HttpServerResponse.raw`), so `toWebHandler` hands the runtime the
   * original native body instead of re-pumping it through an Effect `Stream` —
   * on Workers a JS-pumped body keeps the isolate running and cannot be passed
   * through natively. Only set this for web-handler output (the generated
   * Workers fetch entry does): the Node server cannot write a raw `Response`
   * body. Default: convert with `HttpServerResponse.fromWeb`.
   */
  readonly webResponses?: "passthrough";
}

const byteUnits = HashMap.make(["K", 1024], ["M", 1024 ** 2], ["G", 1024 ** 3]);

/**
 * A byte count in adapter-node's `BODY_SIZE_LIMIT` syntax: a number with an
 * optional `K`, `M` or `G` (binary) suffix, or `Infinity`. Anything else is
 * `NaN`, which the decoded schema's check rejects.
 */
const parseByteSize = (value: string): number => {
  const trimmed = value.trim();
  if (trimmed === "") return Number.NaN;
  return Option.match(HashMap.get(byteUnits, trimmed.slice(-1).toUpperCase()), {
    onNone: () => Number(trimmed),
    onSome: (multiplier) => Number(trimmed.slice(0, -1)) * multiplier,
  });
};

const ByteSizeLimit = Schema.String.pipe(
  Schema.decodeTo(
    Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
    SchemaTransformation.transform({ decode: parseByteSize, encode: String }),
  ),
);

/** adapter-node's default `BODY_SIZE_LIMIT`. */
const defaultBodySizeLimit = 512 * 1024;

/** Runtime configuration, read from the environment (compatible with adapter-node). */
const handlerConfig = (prefix: string) =>
  Config.all({
    origin: Config.option(Config.String(`${prefix}ORIGIN`)),
    protocolHeader: Config.option(Config.String(`${prefix}PROTOCOL_HEADER`)),
    hostHeader: Config.option(Config.String(`${prefix}HOST_HEADER`)),
    portHeader: Config.option(Config.String(`${prefix}PORT_HEADER`)),
    addressHeader: Config.option(Config.String(`${prefix}ADDRESS_HEADER`)),
    xffDepth: Config.Int(`${prefix}XFF_DEPTH`).pipe(Config.withDefault(1)),
    bodySizeLimit: Config.schema(ByteSizeLimit, `${prefix}BODY_SIZE_LIMIT`).pipe(
      Config.withDefault(defaultBodySizeLimit),
    ),
  });

type HandlerConfig = Effect.Success<ReturnType<typeof handlerConfig>>;

/** Compute the request origin from configuration and headers (adapter-node semantics). */
const originOf = (request: HttpServerRequest.HttpServerRequest, config: HandlerConfig): string => {
  if (Option.isSome(config.origin)) return config.origin.value;

  const headers = request.headers;
  const protocolHeader = Option.getOrUndefined(config.protocolHeader)?.toLowerCase();
  const hostHeader = Option.getOrUndefined(config.hostHeader)?.toLowerCase() ?? "host";
  const portHeader = Option.getOrUndefined(config.portHeader)?.toLowerCase();

  const protocol = (protocolHeader && headers[protocolHeader]) || "http";
  const host = headers[hostHeader] ?? "localhost";
  const port = portHeader ? headers[portHeader] : undefined;

  return port ? `${protocol}://${host.split(":")[0]}:${port}` : `${protocol}://${host}`;
};

/**
 * The URL of a request on `origin`. The target is appended to the origin, not
 * resolved against it, and an absolute target's own origin is dropped: a
 * client writes the target, and `//evil.example/x` resolves to another host.
 */
const urlOf = (target: string, origin: string): URL => {
  const path = target.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "");
  return new URL(`${new URL(origin).origin}${path.startsWith("/") ? "" : "/"}${path}`);
};

/**
 * The client address in an `X-Forwarded-For` value: the entry `xffDepth` hops
 * from the right, or the leftmost one when `xffDepth` is out of range.
 */
const forwardedForAddress = (value: string, xffDepth: number): string => {
  const addresses = value.split(",").map((address) => address.trim());
  const inRange = xffDepth >= 1 && xffDepth <= addresses.length;
  return addresses[inRange ? addresses.length - xffDepth : 0] ?? "";
};

/** Resolve the client address, honouring ADDRESS_HEADER / XFF_DEPTH if configured. */
const clientAddressOf = (
  request: HttpServerRequest.HttpServerRequest,
  config: HandlerConfig,
): string => {
  const addressHeader = Option.getOrUndefined(config.addressHeader)?.toLowerCase();
  const value = addressHeader === undefined ? undefined : request.headers[addressHeader];
  if (!value) return Option.getOrElse(request.remoteAddress, () => "");
  return addressHeader === "x-forwarded-for" ? forwardedForAddress(value, config.xffDepth) : value;
};

/** A request body grew past the configured body size limit while streaming. */
class BodySizeLimitExceeded extends Schema.TaggedError<BodySizeLimitExceeded>()(
  "BodySizeLimitExceeded",
  { limit: Schema.Number },
) {}

/** A request body cut off at the limit, and whether it was. */
interface LimitedBody {
  readonly body: ReadableStream<Uint8Array>;
  readonly exceeded: () => boolean;
}

/** The web `Request` handed to SvelteKit, and whether its body ran past the limit. */
interface LimitedRequest {
  readonly request: Request;
  readonly exceeded: () => boolean;
}

/**
 * The request body as a web stream that errors once more than `limit` bytes
 * have arrived. `exceeded` reports whether it did, so the handler can answer
 * 413 whatever SvelteKit made of the failed read.
 */
const limitBody = (
  stream: Stream.Stream<Uint8Array, unknown>,
  limit: number,
  context: Context.Context<never>,
): LimitedBody => {
  let received = 0;
  const limited = Number.isFinite(limit)
    ? stream.pipe(
        Stream.mapEffect((chunk) => {
          received += chunk.byteLength;
          return received > limit
            ? Effect.fail(new BodySizeLimitExceeded({ limit }))
            : Effect.succeed(chunk);
        }),
      )
    : stream;
  return {
    body: Stream.toReadableStreamWith(limited, context),
    exceeded: () => received > limit,
  };
};

/**
 * Build a web `Request` for SvelteKit from an `HttpServerRequest`, with
 * `exceeded` reporting whether its body ran past `bodySizeLimit`. `signal`
 * becomes the request's `signal`, so SvelteKit (and the wrappers, through
 * `event.request.signal`) see the client go away.
 */
const toWebRequest = (
  request: HttpServerRequest.HttpServerRequest,
  url: URL,
  bodySizeLimit: number,
  context: Context.Context<never>,
  signal: AbortSignal,
): LimitedRequest => {
  // `Headers` is a redactable record-like value; copy the enumerable string
  // entries into a plain record for the web `Request` constructor.
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers: { ...request.headers },
    signal,
  };
  if (!HttpMethod.hasBody(request.method)) {
    return { request: new Request(url, init), exceeded: () => false };
  }
  const { body, exceeded } = limitBody(request.stream, bodySizeLimit, context);
  init.body = body;
  init.duplex = "half";
  return { request: new Request(url, init), exceeded };
};

/** Whether the request declares a `Content-Length` larger than `limit`. */
const declaresTooLarge = (request: HttpServerRequest.HttpServerRequest, limit: number): boolean => {
  const declared = request.headers["content-length"];
  return declared !== undefined && Number(declared) > limit;
};

const payloadTooLarge = HttpServerResponse.text("Payload Too Large", { status: 413 });

/**
 * Creates the SvelteKit HTTP handler.
 *
 * The returned effect initialises the SvelteKit server (running your app's
 * server `init` hook) and yields an HTTP handler that:
 *
 * 1. serves static client assets from `<dir>/client` (with immutable cache
 *    headers for hashed build assets),
 * 2. serves prerendered pages from `<dir>/prerendered`,
 * 3. falls back to server-side rendering via the SvelteKit server.
 *
 * @example
 * ```ts
 * // Mounting SvelteKit inside an existing effect/http server:
 * import { handler } from "./build/handler.js";
 * import * as HttpServer from "effect/http/HttpServer";
 * import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
 * import { Effect, Layer } from "effect";
 * import { createServer } from "node:http";
 *
 * const serverLayer = Layer.unwrap(
 *   Effect.map(handler, (app) => HttpServer.serve(app))
 * ).pipe(Layer.provide(NodeHttpServer.layer(createServer, { port: 3000 })));
 *
 * NodeRuntime.runMain(Layer.launch(serverLayer));
 * ```
 */
export const makeHandler: (
  options: SvelteKitHandlerOptions,
) => Effect.Effect<SvelteKitHttpApp, never, SvelteKitHttpAppServices> = Effect.fn(
  "effect-sveltekit/makeHandler",
)(function* (options: SvelteKitHandlerOptions) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const context = yield* Effect.context();

  const serverDir = path.join(options.dir, "server");

  const assetConfig = {
    dir: options.dir,
    appPath: options.appPath,
    prerendered: options.prerendered,
  };

  // `options` is passed through whole, so an `env` / `envPrefix` the caller
  // omitted stays omitted; the neutral core ignores the file-system keys.
  return yield* makeHandlerWith<SvelteKitHttpAppServices>({
    ...options,
    // `read` backs the `read()` helper from `$app/server`, streaming server
    // assets from the build output.
    read: (file) => Stream.toReadableStreamWith(fs.stream(path.join(serverDir, file)), context),
    assets: AssetSource.fileSystem(
      options.clientFiles === undefined
        ? assetConfig
        : { ...assetConfig, files: options.clientFiles },
    ),
  });
});

/**
 * The SvelteKit server's `init` or `respond` rejected. SvelteKit turns a
 * route's own errors into responses, so a rejection is a bug in the server
 * build; the handler's error channel is `never`, so this reaches the platform
 * as a DEFECT (a 500), carrying what SvelteKit rejected with as `cause`.
 */
export class SvelteKitServerError extends Schema.TaggedError<SvelteKitServerError>()(
  "SvelteKitServerError",
  {
    /** Which `Server` method rejected. */
    operation: Schema.Literals(["init", "respond"]),
    /** What the method rejected with, or threw. */
    cause: Schema.Defect(),
  },
) {}

/**
 * The platform-neutral SSR core. Like {@link makeHandler}, but the asset source
 * and the server-asset `read` capability are injected, so the same SvelteKit
 * `HttpApp` can run on Node (file-system assets) or on Cloudflare Workers
 * (`AssetSource.cloudflareAssets(env.ASSETS)`).
 *
 * The returned app:
 *
 * 1. falls through to the injected {@link AssetSource} for static client assets
 *    and prerendered pages (GET/HEAD), then
 * 2. server-side renders via the SvelteKit server.
 *
 * @example
 * ```ts
 * // Workers: a fetch handler with assets from env.ASSETS
 * import { makeHandlerWith, AssetSource, toWebHandler } from "…/adapter/Handler";
 * import { server } from "./server.js";
 *
 * export default {
 *   fetch: (request, env, ctx) =>
 *     toWebHandler(
 *       makeHandlerWith({
 *         server, env,
 *         assets: AssetSource.cloudflareAssets(env.ASSETS),
 *         read: () => { throw new Error("read() not supported on this deployment"); },
 *       }),
 *       Layer.empty, // the asset source's services; cloudflareAssets needs none
 *     )(request),
 * };
 * ```
 */
export const makeHandlerWith: <RAssets = never>(
  options: SvelteKitNeutralHandlerOptions<RAssets>,
) => Effect.Effect<SvelteKitHttpApp<RAssets>> = Effect.fn("effect-sveltekit/makeHandlerWith")(
  function* <RAssets>(
    options: SvelteKitNeutralHandlerOptions<RAssets>,
  ): Effect.fn.Return<SvelteKitHttpApp<RAssets>> {
    const config = yield* handlerConfig(options.envPrefix ?? "").pipe(Effect.orDie);
    const bodySizeLimit = options.bodySizeLimit ?? config.bodySizeLimit;

    // Initialise the SvelteKit server. `read` backs `read()` from `$app/server`.
    const server = options.server;
    yield* Effect.tryPromise({
      try: () =>
        server.init({
          env: options.env ?? {},
          read: options.read,
        }),
      catch: (cause) => new SvelteKitServerError({ operation: "init", cause }),
    }).pipe(Effect.orDie);

    // The HTTP handler itself, evaluated once per request.
    return Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const requestContext = yield* Effect.context();

      const origin = originOf(request, config);
      const url = urlOf(request.url, origin);

      // A malformed percent-encoding (`decodeURIComponent` throws) is a 400.
      const decoded = Result.try(() => decodeURIComponent(url.pathname));
      if (Result.isFailure(decoded)) return HttpServerResponse.empty({ status: 400 });
      const pathname = decoded.success;

      // 1. Static client assets / prerendered pages, via the injected source.
      //    Only GET/HEAD reach assets; build a body-less request for the source.
      if (request.method === "GET" || request.method === "HEAD") {
        const assetRequest = new Request(url, {
          method: request.method,
          headers: { ...request.headers },
        });
        const asset = yield* options.assets.serveAsset(assetRequest, pathname);
        if (Option.isSome(asset)) return asset.value;
      }

      // 2. Server-side rendering, of a body no larger than the limit.
      if (declaresTooLarge(request, bodySizeLimit)) return payloadTooLarge;
      // Effect aborts the `tryPromise` signal when this fiber is interrupted,
      // which the HTTP server does when the client disconnects (only inside an
      // interruptible region: it runs the handler uninterruptibly); forward it
      // to the request SvelteKit sees.
      const disconnected = new AbortController();
      const webRequest = toWebRequest(
        request,
        url,
        bodySizeLimit,
        requestContext,
        disconnected.signal,
      );
      const response = yield* Effect.tryPromise({
        try: (signal) => {
          signal.addEventListener("abort", () => disconnected.abort(signal.reason), { once: true });
          return server.respond(webRequest.request, {
            getClientAddress: () => clientAddressOf(request, config),
          });
        },
        catch: (cause) => new SvelteKitServerError({ operation: "respond", cause }),
      }).pipe(Effect.interruptible, Effect.exit);
      if (webRequest.exceeded()) {
        if (Exit.isSuccess(response)) {
          yield* Effect.tryPromise({
            try: () => response.value.body?.cancel() ?? Promise.resolve(),
            catch: () => {},
          }).pipe(Effect.ignore);
        }
        return payloadTooLarge;
      }
      const web = yield* Effect.orDie(response);

      // On the web-handler path, pass the original `Response` through as a raw
      // body: `toWeb` returns it unchanged, skipping the stream round trip.
      return options.webResponses === "passthrough"
        ? HttpServerResponse.raw(web)
        : HttpServerResponse.fromWeb(web);
    });
  },
);

/**
 * Convert a SvelteKit `HttpApp` to a Web `fetch` handler, providing the asset
 * source's services with `layer`. Use this for a Workers `fetch` export or any
 * runtime that speaks the Web platform.
 *
 * @example
 * ```ts
 * const fetchHandler = toWebHandler(
 *   makeHandlerWith({ ..., assets: AssetSource.cloudflareAssets(env.ASSETS) }),
 *   Layer.empty,
 * );
 * ```
 */
export const toWebHandler = <RAssets, E>(
  app: Effect.Effect<SvelteKitHttpApp<RAssets>>,
  layer: Layer.Layer<RAssets, E>,
): ((request: Request) => Promise<Response>) => {
  // Build the layer, the app (server.init) and the per-request web handler
  // once, lazily on the first request, then dispatch each request through it.
  // `toWebHandlerLayerWith` runs `toHandler` once, when it builds the layer.
  // `None` until the first request builds the handler.
  let handler: Option.Option<(request: Request) => Promise<Response>> = Option.none();
  const build = (): ((request: Request) => Promise<Response>) => {
    // `toWebHandlerLayerWith` types its handler by a conditional on `ReqR`,
    // the services the app still requires per request:
    // `Exclude<RAssets | HttpServerRequest, RAssets | Scope | HttpServerRequest>`,
    // which is `never` (`layer` provides `RAssets`, the web handler the
    // request) but which TypeScript does not resolve while `RAssets` is
    // generic. `ReqR` is `toWebHandlerLayerWith`'s own type parameter, given
    // here as the `never` it comes to.
    const built: (request: Request) => Promise<Response> = HttpEffect.toWebHandlerLayerWith<
      never,
      RAssets,
      E,
      RAssets | HttpServerRequest.HttpServerRequest,
      never
    >(layer, { toHandler: () => app }).handler;
    handler = Option.some(built);
    return built;
  };
  return async (request) => Option.getOrElse(handler, build)(request);
};
