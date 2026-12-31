/**
 * Schema-driven request parsing utilities for SvelteKit server handlers.
 *
 * Each helper reads a part of the current request (route params, search params,
 * JSON body, or form data), validates it against a schema (Effect `Schema` or
 * any Standard Schema V1 validator), and returns the typed output as an
 * `Effect`. A validation failure surfaces as {@link ParseError}.
 *
 * All four utilities require `SvelteKitRequestEvent` in the environment so they
 * compose naturally inside `serverLoad` / `action` / `endpoint` handlers.
 *
 * @example
 * ```ts
 * import { serverLoad } from '@thomasfosterau/effect-sveltekit/server/Route';
 * import { decodeParams, decodeSearchParams } from '@thomasfosterau/effect-sveltekit/server/RequestParse';
 * import { Schema } from 'effect';
 *
 * const Params = Schema.Struct({ id: Schema.String });
 * const Query  = Schema.Struct({ page: Schema.NumberFromString });
 *
 * export const load = serverLoad(() =>
 *   Effect.gen(function* () {
 *     const { id }   = yield* decodeParams(Params);
 *     const { page } = yield* decodeSearchParams(Query);
 *     return { id, page };
 *   }),
 * );
 * ```
 */

import type { StandardSchemaV1 } from "@standard-schema/spec";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import { SvelteKitRequestEvent } from "../SvelteKitRuntime.js";
import { toStandardValidator } from "../internal/remote-validators.js";

// ---------------------------------------------------------------------------
// ParseError
// ---------------------------------------------------------------------------

/**
 * A single issue reported by a Standard Schema validator. `path` is the
 * Standard Schema `Issue`'s own: absent, or present and possibly `undefined`.
 */
export interface ParseIssue {
  readonly message: string;
  readonly path?: StandardSchemaV1.Issue["path"];
}

/** The schema of a {@link ParseIssue}, so {@link ParseError} can carry it. */
const ParseIssue: Schema.Codec<ParseIssue> = Schema.Struct({
  message: Schema.String,
  path: Schema.optional(
    Schema.Array(Schema.Union([Schema.PropertyKey, Schema.Struct({ key: Schema.PropertyKey })])),
  ),
});

/**
 * Raised when a schema validator rejects the request data.
 *
 * Carry the raw `issues` array from the Standard Schema validator so callers
 * can pattern-match on specific field failures.
 *
 * @example
 * ```ts
 * import { ParseError } from '@thomasfosterau/effect-sveltekit/server/RequestParse';
 * import { Effect } from 'effect';
 *
 * const result = yield* decodeJson(MySchema).pipe(
 *   Effect.catchTag("ParseError", (e) => Effect.succeed({ fallback: true })),
 * );
 * ```
 */
export class ParseError extends Schema.TaggedError<ParseError>()("ParseError", {
  /** The validator's issues, in the order it reported them. */
  issues: Schema.Array(ParseIssue),
}) {}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** The validator's output, or a {@link ParseError} carrying its issues. */
const settleResult = <O>(result: StandardSchemaV1.Result<O>): Effect.Effect<O, ParseError> =>
  result.issues === undefined
    ? Effect.succeed(result.value)
    : Effect.fail(new ParseError({ issues: result.issues }));

/** Validate `value` against `schema` and return the typed output or fail. */
const validate = <I, O>(schema: StandardSchemaV1<I, O>, value: I): Effect.Effect<O, ParseError> =>
  Effect.suspend(() => {
    const result = schema["~standard"].validate(value);
    return Predicate.isPromise(result)
      ? Effect.tryPromise({
          try: () => result,
          catch: (err) => new ParseError({ issues: [{ message: String(err) }] }),
        }).pipe(Effect.flatMap((settled) => settleResult(settled)))
      : settleResult(result);
  });

/** Normalise an Effect Schema or Standard Schema V1 to Standard Schema V1. */
const normalise = <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
): StandardSchemaV1<unknown, O> =>
  // `toStandardValidator` wraps an Effect `Schema<O>` as a Standard
  // Schema with output `O` and passes a Standard Schema through unchanged.
  toStandardValidator(schema);

/** A field's values: the sole value of a single-valued field, else all of them. */
const fieldValue = (values: Array<string>): string | Array<string> => {
  const [first, ...others] = values;
  return first !== undefined && Array.isReadonlyArrayEmpty(others) ? first : values;
};

/**
 * Collect multi-valued fields (search params, form data) into a plain object,
 * keyed in first-occurrence order.
 */
const collectFields = (
  keys: Iterable<string>,
  getAll: (key: string) => Array<string>,
): Record<string, string | Array<string>> =>
  Record.fromIterableWith(keys, (key) => [key, fieldValue(getAll(key))]);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Decode the route `params` object against `schema`.
 *
 * `params` is a plain `Record<string, string>` from the matched URL segments;
 * the schema is free to coerce values (e.g. `Schema.NumberFromString`).
 *
 * @example
 * ```ts
 * const Params = Schema.Struct({ id: Schema.String });
 * const { id } = yield* decodeParams(Params);
 * ```
 */
export const decodeParams: <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
) => Effect.Effect<O, ParseError, SvelteKitRequestEvent> = Effect.fn(
  "effect-sveltekit/decodeParams",
)(function* <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
): Effect.fn.Return<O, ParseError, SvelteKitRequestEvent> {
  const event = yield* SvelteKitRequestEvent;
  return yield* validate(normalise<O>(schema), event.params);
});

/**
 * Decode the URL search / query parameters against `schema`.
 *
 * The raw value passed to the validator is a plain object built from
 * `event.url.searchParams` (multiple values for the same key become an array).
 *
 * @example
 * ```ts
 * const Query = Schema.Struct({ page: Schema.NumberFromString });
 * const { page } = yield* decodeSearchParams(Query);
 * ```
 */
export const decodeSearchParams: <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
) => Effect.Effect<O, ParseError, SvelteKitRequestEvent> = Effect.fn(
  "effect-sveltekit/decodeSearchParams",
)(function* <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
): Effect.fn.Return<O, ParseError, SvelteKitRequestEvent> {
  const event = yield* SvelteKitRequestEvent;
  const { searchParams } = event.url;
  const raw = collectFields(searchParams.keys(), (key) => searchParams.getAll(key));
  return yield* validate(normalise<O>(schema), raw);
});

/**
 * Parse the request body as JSON and decode it against `schema`.
 *
 * Fails with `ParseError` if the body is not valid JSON or if the schema
 * rejects the parsed value.
 *
 * @example
 * ```ts
 * const Body = Schema.Struct({ name: Schema.String });
 * const { name } = yield* decodeJson(Body);
 * ```
 */
export const decodeJson: <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
) => Effect.Effect<O, ParseError, SvelteKitRequestEvent> = Effect.fn("effect-sveltekit/decodeJson")(
  function* <O>(
    schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
  ): Effect.fn.Return<O, ParseError, SvelteKitRequestEvent> {
    const event = yield* SvelteKitRequestEvent;
    const json = yield* Effect.tryPromise<unknown, ParseError>({
      try: () => event.request.json(),
      catch: (err) => new ParseError({ issues: [{ message: `Invalid JSON: ${String(err)}` }] }),
    });
    return yield* validate(normalise<O>(schema), json);
  },
);

/**
 * Parse the request body as `FormData` and decode it against `schema`.
 *
 * The raw value passed to the validator is a plain object; fields with
 * multiple values (same name) become arrays.
 *
 * @example
 * ```ts
 * const Form = Schema.Struct({ email: Schema.String });
 * const { email } = yield* decodeFormData(Form);
 * ```
 */
export const decodeFormData: <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
) => Effect.Effect<O, ParseError, SvelteKitRequestEvent> = Effect.fn(
  "effect-sveltekit/decodeFormData",
)(function* <O>(
  schema: Schema.Decoder<O> | StandardSchemaV1<unknown, O>,
): Effect.fn.Return<O, ParseError, SvelteKitRequestEvent> {
  const event = yield* SvelteKitRequestEvent;
  const formData = yield* Effect.tryPromise({
    try: () => event.request.formData(),
    catch: (err) =>
      new ParseError({ issues: [{ message: `Failed to read form data: ${String(err)}` }] }),
  });
  const raw = collectFields(formData.keys(), (key) => Array.map(formData.getAll(key), String));
  return yield* validate(normalise<O>(schema), raw);
});
