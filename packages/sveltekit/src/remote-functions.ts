// NOTE: This module builds the `query` / `form` / `command` / `prerender`
// *factories* that consumers call inside their own `*.remote.ts` files — it is
// NOT itself a SvelteKit remote module, and its exports (e.g. `RemoteFunction`)
// are deliberately not remote functions. Its filename must therefore never match
// SvelteKit's remote-module matcher `/[/.]remote(\.[^/]+)+$/`
// (kit `src/exports/vite/utils.js`), or kit's build-time validation will reject
// the built file with "all exports from this file must be remote functions".
// That is why this is `remote-functions.ts` and never `remote.server.ts` /
// `*.remote.ts`. See `tests/remote-module-naming.test.ts` for the guard.
import * as AppServer from "$app/server";
import type {
  RemoteCommand,
  RemoteForm,
  RemoteFormInput,
  RemoteLiveQueryFunction,
  RemotePrerenderFunction,
  RemoteQueryFunction,
  RemoteFormInvalidField as InvalidField,
} from "$app/server";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as P from "effect/Predicate";
import * as Schema from "effect/Schema";
import type { SvelteKitServices } from "./app-runtime.js";
import { defaultServerRuntime } from "./internal/default-runtime.js";
import {
  type EffectVoidHandler,
  isBareHandler,
  toStandardValidator,
  type ValidatorOf,
} from "./internal/remote-validators.js";
import { asUncheckedOverload } from "./internal/unchecked.js";
import {
  type RemoteErrorChannel,
  type RemoteErrorOption,
  withRemoteError,
} from "./internal/remote-error.js";
import * as RemoteRun from "./internal/remote-run.js";
import {
  defaultTranslate,
  type FormErrorMapper,
  type RunHelpers,
  type Runner,
} from "./internal/remote-run.js";
import {
  runForRequest,
  type ErrorTranslator,
  type RequestRuntimeProvider,
} from "./request-runtime.js";

export type { FormErrorMapper } from "./internal/remote-run.js";

/**
 * The default helpers: the package's default server runtime (the request
 * runtime `handle` installed, if any), so a remote function gets the same
 * {@link SvelteKitServices} as a `serverLoad` or `action`; passthrough
 * translation.
 */
const defaultHelpers: RunHelpers<SvelteKitServices> = RemoteRun.makeRunHelpers(() => {
  const event = AppServer.getRequestEvent();
  return { runExit: (effect) => defaultServerRuntime().runPromiseExit(event, effect) };
}, defaultTranslate);

/** Build helpers from a {@link RequestRuntimeProvider}, translator, and form-error mapper. */
const helpersFromProvider = <R>(
  provider: RequestRuntimeProvider<R, any>,
  translate: ErrorTranslator,
  formError?: FormErrorMapper,
): RunHelpers<R> =>
  RemoteRun.makeRunHelpers(
    () => {
      const event = AppServer.getRequestEvent();
      return {
        runExit: (effect) => runForRequest(provider, event, effect),
        dispose: () => provider.disposeAfterResponse?.(event),
      };
    },
    translate,
    formError,
  );

/**
 * Thrown synchronously, when a remote function is DEFINED, by a
 * `RemoteFunction` factory called with arguments no overload accepts (a
 * schema with no handler), or that needs an API the installed SvelteKit lacks.
 * It is a programming error in the `*.remote.ts` module, never a request
 * failure.
 */
export class RemoteFunctionUsageError extends Schema.TaggedError<RemoteFunctionUsageError>()(
  "RemoteFunctionUsageError",
  { message: Schema.String },
) {}

function unavailable(name: string): never {
  throw new RemoteFunctionUsageError({
    message: `${name} is not available in the installed SvelteKit version. Update @sveltejs/kit to use this API.`,
  });
}

type EffectHandler<In, Out, E, Env> = (arg: In) => Effect.Effect<Out, E, Env>;

/** `inputs` / `dynamic` options of a remote `prerender`, for input type `In`. */
interface PrerenderOptions<In> {
  inputs?: () => Promise<In[]> | In[];
  dynamic?: boolean;
}

/**
 * Per-function options. `error` carries the function's error schema: the client
 * encodes/decodes the failure with it and the function's error channel is typed
 * as the schema's `Type` (narrowing the handler's). `error: false` opts the
 * function out of the typed channel entirely (the client failure is the raw
 * rejection). By default (`error` omitted) the handler's error type `E` is the
 * channel and failures travel as their plain fields.
 */
export interface RemoteFunctionOptions<Err> {
  readonly error?: RemoteErrorOption<Err>;
}

/**
 * Normalise a validator for kit's `$app/server` helpers (a bare Effect
 * `Schema` is wrapped as a Standard Schema), typed as the `"unchecked"`
 * overload so one call site serves every validator kind (see
 * `asUncheckedOverload`).
 */
const toKitValidator = <In>(validator: ValidatorOf<In>): "unchecked" =>
  asUncheckedOverload(toStandardValidator(validator));

/** The public shape of the `query` helper, parameterised by its handler env. */
export interface QueryFn<Env> {
  <Output, E, Err = E>(
    fn: () => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteQueryFunction<void, Output> & RemoteErrorChannel<Err>;
  <Input, Output, E, Err = E>(
    validate: "unchecked",
    fn: (arg: Input) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteQueryFunction<Input, Output> & RemoteErrorChannel<Err>;
  <Sch extends StandardSchemaV1, Output, E, Err = E>(
    schema: Sch,
    fn: (arg: StandardSchemaV1.InferOutput<Sch>) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteQueryFunction<StandardSchemaV1.InferInput<Sch>, Output> & RemoteErrorChannel<Err>;
  <S extends Schema.Decoder<unknown>, Output, E, Err = E>(
    schema: S,
    fn: (arg: S["Type"]) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteQueryFunction<S["Encoded"], Output> & RemoteErrorChannel<Err>;
}

const makeQuery = <Env>(run: Runner<Env>): QueryFn<Env> => {
  const impl = <In, Out>(
    arg1: ValidatorOf<In> | EffectVoidHandler<Out, Env>,
    arg2?: EffectHandler<In, Out, never, Env> | RemoteFunctionOptions<unknown>,
    arg3?: RemoteFunctionOptions<unknown>,
  ) => {
    const options = (P.isFunction(arg2) ? arg3 : arg2) as
      | RemoteFunctionOptions<unknown>
      | undefined;
    const error = options?.error;
    const runOptions = error === undefined ? undefined : { error };
    if (isBareHandler(arg1)) {
      const handler = arg1;
      return withRemoteError(
        AppServer.query(() => run(handler(), runOptions)),
        error,
      );
    }

    if (!P.isFunction(arg2)) {
      throw new RemoteFunctionUsageError({
        message: "query requires a handler function when a schema is provided",
      });
    }

    return withRemoteError(
      AppServer.query(toKitValidator(arg1), (arg: In) => run(arg2(arg), runOptions)),
      error,
    );
  };
  // `impl` dispatches on the argument kind exactly as the `QueryFn`
  // overloads distinguish them (bare handler, or validator then handler), and
  // returns kit's `RemoteQueryFunction` for that overload.
  // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: impl's branches each match one QueryFn overload; the phantom error channel is optional, so the cast only adds it
  return impl as QueryFn<Env>;
};

/** The public shape of `query.batch`, parameterised by its handler env. */
export interface QueryBatchFn<Env> {
  <Input, Output, E, Err = E>(
    validate: "unchecked",
    fn: (args: Input[]) => Effect.Effect<(arg: Input, idx: number) => Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteQueryFunction<Input, Output> & RemoteErrorChannel<Err>;
  <Sch extends StandardSchemaV1, Output, E, Err = E>(
    schema: Sch,
    fn: (
      args: StandardSchemaV1.InferOutput<Sch>[],
    ) => Effect.Effect<(arg: StandardSchemaV1.InferOutput<Sch>, idx: number) => Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteQueryFunction<StandardSchemaV1.InferInput<Sch>, Output> & RemoteErrorChannel<Err>;
  <S extends Schema.Decoder<unknown>, Output, E, Err = E>(
    schema: S,
    fn: (args: S["Type"][]) => Effect.Effect<(arg: S["Type"], idx: number) => Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteQueryFunction<S["Encoded"], Output> & RemoteErrorChannel<Err>;
}

const makeQueryBatch = <Env>(run: Runner<Env>): QueryBatchFn<Env> => {
  const impl = <In, Out>(
    validate: ValidatorOf<In>,
    fn: (args: In[]) => Effect.Effect<(arg: In, idx: number) => Out, unknown, Env>,
    options?: RemoteFunctionOptions<unknown>,
  ) => {
    const error = options?.error;
    const runOptions = error === undefined ? undefined : { error };
    return withRemoteError(
      AppServer.query.batch(toKitValidator(validate), (args: In[]) => run(fn(args), runOptions)),
      error,
    );
  };
  // Every `QueryBatchFn` overload is (validator, batch handler), which
  // `impl` forwards to kit's `query.batch` unchanged.
  // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: impl's signature is QueryBatchFn's common shape plus the phantom
  return impl as QueryBatchFn<Env>;
};

function getQueryLive(): typeof AppServer.query.live {
  // An older kit has no `query.live`: reading it there gives `None`.
  return Option.getOrElse(
    Option.filter(Option.fromUndefinedOr(AppServer.query.live), (live) => P.isFunction(live)),
    () => unavailable("query.live"),
  );
}

/**
 * The public shape of `query.live`, parameterised by its handler env: kit 3's
 * `query.live` overloads with an Effect handler that produces the
 * `AsyncIterable` of values.
 */
export interface QueryLiveFn<Env> {
  <Input, Output, E, Err = E>(
    validate: "unchecked",
    fn: (arg: Input) => Effect.Effect<AsyncIterable<Output>, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteLiveQueryFunction<Input, Output> & RemoteErrorChannel<Err>;
  <Sch extends StandardSchemaV1, Output, E, Err = E>(
    schema: Sch,
    fn: (arg: StandardSchemaV1.InferOutput<Sch>) => Effect.Effect<AsyncIterable<Output>, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteLiveQueryFunction<
    StandardSchemaV1.InferInput<Sch>,
    Output,
    StandardSchemaV1.InferOutput<Sch>
  > &
    RemoteErrorChannel<Err>;
  <S extends Schema.Decoder<unknown>, Output, E, Err = E>(
    schema: S,
    fn: (arg: S["Type"]) => Effect.Effect<AsyncIterable<Output>, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteLiveQueryFunction<S["Encoded"], Output, S["Type"]> & RemoteErrorChannel<Err>;
}

const makeQueryLive = <Env>(run: Runner<Env>): QueryLiveFn<Env> => {
  const impl = <In, Out>(
    validate: ValidatorOf<In>,
    fn: (arg: In) => Effect.Effect<AsyncIterable<Out>, unknown, Env>,
    options?: RemoteFunctionOptions<unknown>,
  ) => {
    const live = getQueryLive();
    const error = options?.error;
    const runOptions = error === undefined ? undefined : { error };
    return withRemoteError(
      live(toKitValidator(validate), (arg: In) => run(fn(arg), runOptions)),
      error,
    );
  };
  // Every `QueryLiveFn` overload is (validator, handler), which `impl`
  // forwards unchanged to kit's `query.live`.
  // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: impl's signature is QueryLiveFn's common shape plus the phantom
  return impl as QueryLiveFn<Env>;
};

/** The public shape of the `form` helper, parameterised by its handler env. */
export interface FormFn<Env> {
  <Output, E, Err = E>(
    fn: () => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteForm<void, Output> & RemoteErrorChannel<Err>;
  <Input, Output, E, Err = E>(
    validate: "unchecked",
    fn: (
      data: Input,
      issue: InvalidField<Input & RemoteFormInput>,
    ) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteForm<Input & RemoteFormInput, Output> & RemoteErrorChannel<Err>;
  <Sch extends StandardSchemaV1, Output, E, Err = E>(
    validate: Sch,
    fn: (
      data: StandardSchemaV1.InferOutput<Sch>,
      issue: InvalidField<StandardSchemaV1.InferInput<Sch> & RemoteFormInput>,
    ) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteForm<StandardSchemaV1.InferInput<Sch> & RemoteFormInput, Output> &
    RemoteErrorChannel<Err>;
  <S extends Schema.Decoder<unknown>, Output, E, Err = E>(
    validate: S,
    fn: (
      data: S["Type"],
      issue: InvalidField<S["Encoded"] & RemoteFormInput>,
    ) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteForm<S["Encoded"] & RemoteFormInput, Output> & RemoteErrorChannel<Err>;
}

const makeForm = <Env>(helpers: RunHelpers<Env>): FormFn<Env> => {
  const impl = <In extends RemoteFormInput, Out>(
    arg1: ValidatorOf<In> | EffectVoidHandler<Out, Env>,
    arg2?:
      | ((data: In, issue: InvalidField<In>) => Effect.Effect<Out, unknown, Env>)
      | RemoteFunctionOptions<unknown>,
    arg3?: RemoteFunctionOptions<unknown>,
  ) => {
    const options = (P.isFunction(arg2) ? arg3 : arg2) as
      | RemoteFunctionOptions<unknown>
      | undefined;
    const error = options?.error;
    const runOptions = error === undefined ? undefined : { error };
    if (isBareHandler(arg1)) {
      const handler = arg1;
      return withRemoteError(
        AppServer.form(() => helpers.run(handler(), runOptions)),
        error,
      );
    }

    if (!P.isFunction(arg2)) {
      throw new RemoteFunctionUsageError({
        message: "form requires a handler function when a schema is provided",
      });
    }

    return withRemoteError(
      AppServer.form(toKitValidator(arg1), (data: In, issue: InvalidField<In>) =>
        helpers.runForm(arg2(data, issue), { issue, data }),
      ),
      error,
    );
  };
  // `impl` dispatches on the argument kind exactly as the `FormFn`
  // overloads distinguish them (bare handler, or validator then handler), and
  // returns kit's `RemoteForm` for that overload.
  // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: impl's branches each match one FormFn overload; the phantom error channel is optional, so the cast only adds it
  return impl as FormFn<Env>;
};

/** The public shape of the `command` helper, parameterised by its handler env. */
export interface CommandFn<Env> {
  <Output, E, Err = E>(
    fn: () => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteCommand<void, Output> & RemoteErrorChannel<Err>;
  <Input, Output, E, Err = E>(
    validate: "unchecked",
    fn: (arg: Input) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteCommand<Input, Output> & RemoteErrorChannel<Err>;
  <Sch extends StandardSchemaV1, Output, E, Err = E>(
    validate: Sch,
    fn: (arg: StandardSchemaV1.InferOutput<Sch>) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteCommand<StandardSchemaV1.InferInput<Sch>, Output> & RemoteErrorChannel<Err>;
  <S extends Schema.Decoder<unknown>, Output, E, Err = E>(
    validate: S,
    fn: (arg: S["Type"]) => Effect.Effect<Output, E, Env>,
    options?: RemoteFunctionOptions<Err>,
  ): RemoteCommand<S["Encoded"], Output> & RemoteErrorChannel<Err>;
}

const makeCommand = <Env>(run: Runner<Env>): CommandFn<Env> => {
  const impl = <In, Out>(
    arg1: ValidatorOf<In> | EffectVoidHandler<Out, Env>,
    arg2?: EffectHandler<In, Out, never, Env> | RemoteFunctionOptions<unknown>,
    arg3?: RemoteFunctionOptions<unknown>,
  ) => {
    const options = (P.isFunction(arg2) ? arg3 : arg2) as
      | RemoteFunctionOptions<unknown>
      | undefined;
    const error = options?.error;
    const runOptions = error === undefined ? undefined : { error };
    if (isBareHandler(arg1)) {
      const handler = arg1;
      return withRemoteError(
        AppServer.command(() => run(handler(), runOptions)),
        error,
      );
    }

    if (!P.isFunction(arg2)) {
      throw new RemoteFunctionUsageError({
        message: "command requires a handler function when a schema is provided",
      });
    }

    return withRemoteError(
      AppServer.command(toKitValidator(arg1), (arg: In) => run(arg2(arg), runOptions)),
      error,
    );
  };
  // `impl` dispatches on the argument kind exactly as the `CommandFn`
  // overloads distinguish them (bare handler, or validator then handler), and
  // returns kit's `RemoteCommand` for that overload.
  // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: impl's branches each match one CommandFn overload; the phantom error channel is optional, so the cast only adds it
  return impl as CommandFn<Env>;
};

/** The public shape of the `prerender` helper, parameterised by its handler env. */
export interface PrerenderFn<Env> {
  <Output, E, Err = E>(
    fn: () => Effect.Effect<Output, E, Env>,
    options?: {
      inputs?: () => Promise<void[]> | void[];
      dynamic?: boolean;
    } & RemoteFunctionOptions<Err>,
  ): RemotePrerenderFunction<void, Output> & RemoteErrorChannel<Err>;
  <Input, Output, E, Err = E>(
    validate: "unchecked",
    fn: (arg: Input) => Effect.Effect<Output, E, Env>,
    options?: {
      inputs?: () => Promise<Input[]> | Input[];
      dynamic?: boolean;
    } & RemoteFunctionOptions<Err>,
  ): RemotePrerenderFunction<Input, Output> & RemoteErrorChannel<Err>;
  <Sch extends StandardSchemaV1, Output, E, Err = E>(
    schema: Sch,
    fn: (arg: StandardSchemaV1.InferOutput<Sch>) => Effect.Effect<Output, E, Env>,
    options?: {
      inputs?: () =>
        | Promise<StandardSchemaV1.InferInput<Sch>[]>
        | StandardSchemaV1.InferInput<Sch>[];
      dynamic?: boolean;
    } & RemoteFunctionOptions<Err>,
  ): RemotePrerenderFunction<StandardSchemaV1.InferInput<Sch>, Output> & RemoteErrorChannel<Err>;
  <S extends Schema.Decoder<unknown>, Output, E, Err = E>(
    schema: S,
    fn: (arg: S["Type"]) => Effect.Effect<Output, E, Env>,
    options?: {
      inputs?: () => Promise<S["Encoded"][]> | S["Encoded"][];
      dynamic?: boolean;
    } & RemoteFunctionOptions<Err>,
  ): RemotePrerenderFunction<S["Encoded"], Output> & RemoteErrorChannel<Err>;
}

const makePrerender = <Env>(run: Runner<Env>): PrerenderFn<Env> => {
  const impl = <In, Out>(
    arg1: ValidatorOf<In> | EffectVoidHandler<Out, Env>,
    arg2?:
      | EffectHandler<In, Out, never, Env>
      | (PrerenderOptions<void> & RemoteFunctionOptions<unknown>),
    arg3?: PrerenderOptions<In> & RemoteFunctionOptions<unknown>,
  ) => {
    const options = P.isFunction(arg2) ? arg3 : arg2;
    const error = options?.error;
    const runOptions = error === undefined ? undefined : { error };
    if (isBareHandler(arg1)) {
      const handler = arg1;
      // In the bare-handler overload the second argument is the (optional)
      // options object, never a handler.
      if (P.isFunction(arg2)) {
        throw new RemoteFunctionUsageError({
          message: "prerender takes options, not a second handler, when no schema is provided",
        });
      }
      return withRemoteError(
        AppServer.prerender(() => run(handler(), runOptions), arg2),
        error,
      );
    }

    if (!P.isFunction(arg2)) {
      throw new RemoteFunctionUsageError({
        message: "prerender requires a handler function when a schema is provided",
      });
    }

    return withRemoteError(
      AppServer.prerender(toKitValidator(arg1), (arg: In) => run(arg2(arg), runOptions), arg3),
      error,
    );
  };
  // `impl` dispatches on the argument kind exactly as the
  // `PrerenderFn` overloads distinguish them (bare handler plus options, or
  // validator, handler and options), and returns kit's
  // `RemotePrerenderFunction` for that overload.
  // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: impl's branches each match one PrerenderFn overload; the phantom error channel is optional, so the cast only adds it
  return impl as PrerenderFn<Env>;
};

/**
 * SvelteKit's `requested` from `$app/server`, with SvelteKit's own signature:
 * inside a remote `command` or `form`, the `{ arg, query }` entries for the
 * `query` (or `query.live`) instances the client asked to refresh (or
 * reconnect), up to `limit`. Throws a {@link RemoteFunctionUsageError} when
 * called on a SvelteKit version that does not provide it.
 */
export const requested: typeof AppServer.requested = Option.getOrElse(
  // An older kit has no `requested`: reading it there gives `None`.
  Option.filter(Option.fromUndefinedOr(AppServer.requested), (fn) => P.isFunction(fn)),
  () => () => unavailable("requested"),
);

/** A `query` with its `batch` / `live` helpers attached. */
export type QueryNamespace<Env> = QueryFn<Env> & {
  batch: QueryBatchFn<Env>;
  live: QueryLiveFn<Env>;
};

const makeQueryNamespace = <Env>(run: Runner<Env>): QueryNamespace<Env> =>
  Object.assign(makeQuery<Env>(run), {
    batch: makeQueryBatch<Env>(run),
    live: makeQueryLive<Env>(run),
  });

// ── Standalone exports (default SvelteKit per-request runtime) ──────────────

/**
 * SvelteKit's remote `query` with an Effect handler. Accepts `"unchecked"`, a
 * Standard Schema or a bare Effect `Schema` as the validator; `query.batch`
 * and `query.live` are attached.
 *
 * Handlers run on the default server runtime (`SvelteKitServices`: `HttpClient`,
 * the request event, cookies, locals, response headers); a failure that is not a SvelteKit `error()` /
 * `redirect()` becomes a 500. Use {@link withRuntime} to run on your own
 * services.
 */
export const query: QueryNamespace<SvelteKitServices> = makeQueryNamespace(defaultHelpers.run);
/**
 * SvelteKit's remote `query.batch` with an Effect handler (the same function
 * as `query.batch`).
 *
 * Handlers run on the default server runtime (`SvelteKitServices`: `HttpClient`,
 * the request event, cookies, locals, response headers); a failure that is not a SvelteKit `error()` /
 * `redirect()` becomes a 500. Use {@link withRuntime} to run on your own
 * services.
 */
export const queryBatch: QueryBatchFn<SvelteKitServices> = query.batch;
/**
 * SvelteKit's remote `query.live` with an Effect handler that returns an
 * `AsyncIterable` (the same function as `query.live`).
 *
 * Handlers run on the default server runtime (`SvelteKitServices`: `HttpClient`,
 * the request event, cookies, locals, response headers); a failure that is not a SvelteKit `error()` /
 * `redirect()` becomes a 500. Use {@link withRuntime} to run on your own
 * services.
 */
export const queryLive: QueryLiveFn<SvelteKitServices> = query.live;
/**
 * SvelteKit's remote `form` with an Effect handler.
 *
 * Handlers run on the default server runtime (`SvelteKitServices`: `HttpClient`,
 * the request event, cookies, locals, response headers); a failure that is not a SvelteKit `error()` /
 * `redirect()` becomes a 500. Use {@link withRuntime} to run on your own
 * services.
 */
export const form: FormFn<SvelteKitServices> = makeForm(defaultHelpers);
/**
 * SvelteKit's remote `command` with an Effect handler.
 *
 * Handlers run on the default server runtime (`SvelteKitServices`: `HttpClient`,
 * the request event, cookies, locals, response headers); a failure that is not a SvelteKit `error()` /
 * `redirect()` becomes a 500. Use {@link withRuntime} to run on your own
 * services.
 */
export const command: CommandFn<SvelteKitServices> = makeCommand(defaultHelpers.run);
/**
 * SvelteKit's remote `prerender` with an Effect handler.
 *
 * Handlers run on the default server runtime (`SvelteKitServices`: `HttpClient`,
 * the request event, cookies, locals, response headers); a failure that is not a SvelteKit `error()` /
 * `redirect()` becomes a 500. Use {@link withRuntime} to run on your own
 * services.
 */
export const prerender: PrerenderFn<SvelteKitServices> = makePrerender(defaultHelpers.run);

/** The set of remote-function helpers bound to a particular runner. */
export interface RemoteFunctions<Env> {
  readonly query: QueryNamespace<Env>;
  readonly form: FormFn<Env>;
  readonly command: CommandFn<Env>;
  readonly prerender: PrerenderFn<Env>;
}

/**
 * Bind the remote-function helpers to a {@link RequestRuntimeProvider} (and an
 * optional boundary error translator), so their handlers run on the provider's
 * services `Env` — your own application catalogue — instead of the fixed
 * {@link SvelteKitServices}. The Standard-Schema / `"unchecked"` validation
 * argument and the native return types (`RemoteQueryFunction`, `RemoteForm`,
 * ...) are exactly as the standalone helpers.
 *
 * For remote forms, the failure path runs `opts.formError` when provided —
 * mapping a structured/nested error shape into SvelteKit's field issues (via the
 * `issue` helper / `invalid()`) so a domain validation failure drives
 * field-level invalidation rather than a generic failure. Otherwise the form
 * falls back to `translateError`.
 *
 * @example
 * ```ts
 * const { query, form, command } = RemoteFunction.withRuntime(
 *   RequestRuntime.fromLocals((event) => event.locals.runtime),
 *   {
 *     translateError: toSvelteKit,
 *     formError: (error, { issue }) => {
 *       if (error instanceof ValidationFailure) issue.field(error.field, error.message);
 *       invalid();
 *     },
 *   },
 * );
 *
 * export const items = query(() =>
 *   Effect.gen(function* () {
 *     const db = yield* Database;
 *     return yield* db.list();
 *   }),
 * );
 * ```
 */
export function withRuntime<R>(
  provider: RequestRuntimeProvider<R, any>,
  opts?: { translateError?: ErrorTranslator; formError?: FormErrorMapper },
): RemoteFunctions<R> {
  const helpers = helpersFromProvider(
    provider,
    opts?.translateError ?? defaultTranslate,
    opts?.formError,
  );
  return {
    query: makeQueryNamespace<R>(helpers.run),
    form: makeForm<R>(helpers),
    command: makeCommand<R>(helpers.run),
    prerender: makePrerender<R>(helpers.run),
  };
}

/**
 * The remote-function helpers (`query`, `form`, `command`, `prerender`,
 * `requested`) bound to the default per-request runtime; `withRuntime` binds
 * them to your own services.
 */
export const RemoteFunction = {
  query,
  form,
  command,
  prerender,
  requested,
  withRuntime,
};
