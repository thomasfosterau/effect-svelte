/**
 * Run/settle helpers for the remote-function wrappers, factored out so they can
 * be unit-tested without importing `$app/server` (a SvelteKit virtual module
 * unavailable outside an app build). The `$app/server`-dependent resolvers live
 * in `server/RemoteFunction.ts`; this module only deals in `Exit`s.
 */

import type { RemoteFormInvalidField as InvalidField } from "$app/server";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as SvelteKit from "../SvelteKit.js";
import { attachRemoteError, encodeRemoteError, type RemoteErrorSchema } from "./remote-error.js";
import * as Settle from "./settle.js";

/** The default translator: Kit control-flow errors through, anything else a 500. */
export const defaultTranslate: Settle.ErrorTranslator = SvelteKit.translate;

/**
 * Maps a remote *form* handler's failure into SvelteKit's field issues, given
 * the form's parsed `data` and the `issue` helper. It may call `invalid()` so a
 * structured/nested validation error drives field-level invalidation instead of
 * a generic failure. Receives the squashed handler failure: whatever
 * `Cause.squash` makes of the failed `Cause` (the typed failure, a defect or an
 * interruption error), so it is `unknown` until the mapper narrows it.
 */
export type FormErrorMapper = (
  error: ReturnType<typeof Cause.squash>,
  ctx: { readonly issue: InvalidField<any>; readonly data: unknown },
) => never;

/**
 * Runs a remote handler's effect, which may require the services `Env` of the
 * request runtime, and settles it (value or thrown via translator). `options.error`
 * is the remote function's error-schema carrier: when the failure is typed and
 * the translator throws a SvelteKit `HttpError`, the (encoded) error is attached
 * to its body under the reserved key, for the client to decode.
 */
export type Runner<Env = never> = <A>(
  effect: Effect.Effect<A, unknown, Env>,
  options?: { readonly error?: RemoteErrorSchema },
) => Promise<A>;

/**
 * Like {@link Runner}, but with the form's `issue` / `data` for the
 * {@link FormErrorMapper}, which takes a failure's place when there is one.
 */
export type FormRunner<Env = never> = <A>(
  effect: Effect.Effect<A, unknown, Env>,
  ctx: {
    readonly issue: InvalidField<any>;
    readonly data: unknown;
    readonly error?: RemoteErrorSchema;
  },
) => Promise<A>;

/**
 * Runners that execute a remote-function handler's Effect on a request runtime
 * that provides the services `Env`, as `runRemote` returns them.
 */
export interface RunHelpers<Env = never> {
  readonly run: Runner<Env>;
  readonly runForm: FormRunner<Env>;
}

/**
 * How to obtain an `Exit` for the current request, on a runtime that provides
 * the services `Env`, plus optional teardown.
 */
export type ExitResolver<Env = never> = () => {
  readonly runExit: <A>(effect: Effect.Effect<A, unknown, Env>) => Promise<Exit.Exit<A, unknown>>;
  readonly dispose?: () => void;
};

/**
 * Settle an exit (return its value, or throw via the translator) and then run
 * the optional teardown, whether settling returned or threw; a throw becomes
 * the returned promise's rejection.
 */
const settleThenDispose = <A>(settle: () => A, dispose?: () => void): Promise<A> =>
  new Promise<A>((resolve) => resolve(settle())).finally(() => dispose?.());

/** Build the `run` / `runForm` helpers from an exit resolver and a translator. */
export const makeRunHelpers = <Env>(
  resolve: ExitResolver<Env>,
  translate: Settle.ErrorTranslator,
  formError?: FormErrorMapper,
): RunHelpers<Env> => {
  const settle = Settle.makeSettle(translate);
  /** Settle a remote exit, attaching its typed failure to the `HttpError` the translator throws. */
  const settleRemote = <A>(exit: Exit.Exit<A, unknown>, error?: RemoteErrorSchema): A => {
    // oxlint-disable-next-line effect/avoid-try-catch -- the ErrorTranslator contract is throw-only; augmenting the thrown HttpError requires catching it
    try {
      return settle(exit);
    } catch (thrown) {
      if (Exit.isFailure(exit)) {
        const encoded = encodeRemoteError(exit.cause, Option.fromNullishOr(error));
        if (Option.isSome(encoded)) attachRemoteError(thrown, encoded.value);
      }
      throw thrown;
    }
  };
  const run: Runner<Env> = (effect, options) => {
    const { runExit, dispose } = resolve();
    return runExit(effect).then((exit) =>
      settleThenDispose(() => settleRemote(exit, options?.error), dispose),
    );
  };
  const runForm: FormRunner<Env> = (effect, { error, ...ctx }) => {
    const { runExit, dispose } = resolve();
    return runExit(effect).then((exit) =>
      settleThenDispose(
        () =>
          formError && Exit.isFailure(exit)
            ? formError(Cause.squash(exit.cause), ctx)
            : settleRemote(exit, error),
        dispose,
      ),
    );
  };
  return { run, runForm };
};

/** The kinds of remote function, as their spans name them. */
export type RemoteKind = "query" | "query.batch" | "query.live" | "form" | "command" | "prerender";

/**
 * A {@link Runner} (or {@link FormRunner}) that runs each handler in a server
 * span named after its kind of remote function, such as `remote query`.
 */
export const traced =
  <Env, Rest extends ReadonlyArray<unknown>>(
    kind: RemoteKind,
    runner: <A>(effect: Effect.Effect<A, unknown, Env>, ...rest: Rest) => Promise<A>,
  ) =>
  <A>(effect: Effect.Effect<A, unknown, Env>, ...rest: Rest): Promise<A> =>
    runner(Effect.withSpan(effect, `remote ${kind}`, { kind: "server" }), ...rest);
