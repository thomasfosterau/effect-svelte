import { isHttpError, isRedirect } from "@sveltejs/kit";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as SvelteKit from "../SvelteKit.js";
import type { KitErrorTranslator } from "../SvelteKit.js";

/**
 * A boundary translator: turn a failed `Cause` into a thrown value. It never
 * returns (the throw-only `KitErrorTranslator`), so it cannot produce
 * `fail()`'s `ActionFailure`; a form action's translator can
 * (`KitActionErrorTranslator`).
 */
export type ErrorTranslator = (cause: Cause.Cause<unknown>) => never;

/** Options for the adapter's `endpoint` wrapper. */
export interface AdapterEndpointOptions {
  /**
   * Include full error details (`Cause.pretty`) in the default 500 JSON body.
   * Defaults to `false`.
   */
  readonly exposeErrors?: boolean;
}

/**
 * Build a settle that returns a success value or throws via the translator
 * (or returns what a form action's translator returns, `Returned`).
 */
export const makeSettle =
  <Returned = never>(translate: KitErrorTranslator<Returned>) =>
  <A>(exit: Exit.Exit<A, unknown>): A | Returned =>
    Exit.match(exit, {
      onFailure: (cause) => translate(cause),
      onSuccess: (value) => value,
    });

/** The default settle: Kit control-flow errors through, anything else a 500. */
export const settle = makeSettle(SvelteKit.translate);

/**
 * Settle an endpoint's `Exit`: its `Response`, or the translator's verdict
 * on the failure. SvelteKit control-flow objects fail the Effect with the
 * thrown value, for the wrapper to rethrow so SvelteKit can handle them.
 * Anything unrecognised is logged and becomes a 500 `Response`.
 */
export const settleEndpoint = (
  exit: Exit.Exit<Response, unknown>,
  translate: ErrorTranslator,
  options?: AdapterEndpointOptions,
): Effect.Effect<Response, unknown> =>
  Exit.match(exit, {
    onSuccess: (response) => Effect.succeed(response),
    onFailure: (cause) =>
      Effect.try({
        try: () => translate(cause),
        catch: (thrown) => thrown,
      }).pipe(
        Effect.catch((thrown) =>
          isRedirect(thrown) || isHttpError(thrown)
            ? Effect.fail(thrown)
            : Effect.as(
                Console.error("Endpoint error:", Cause.pretty(cause)),
                Response.json(
                  {
                    error: options?.exposeErrors ? Cause.pretty(cause) : "Internal server error",
                  },
                  { status: 500 },
                ),
              ),
        ),
      ),
  });
