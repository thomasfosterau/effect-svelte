/**
 * The typed error channel across SvelteKit remote functions (issue #323).
 *
 * A remote function created by `RemoteFunction`'s factories carries its
 * handler's error type `E` as a phantom (`RemoteErrorChannel<E>`), so the
 * client call helpers in `Remote.ts` can type the call's failure as
 * `E | RemoteTransportError` without a second import.
 *
 * At runtime the factories attach the function's error schema (the `error`
 * option) under {@link remoteErrorSchemaKey}: a `Schema` to decode with, `true`
 * for the default plain-value protocol, or `false` to opt out. On the server,
 * a typed failure the translator maps to SvelteKit's `error(status, body)` gets
 * the (encoded) error attached to the body under {@link remoteErrorBodyKey};
 * on the client a rejection carrying that key is decoded back into `E`, and
 * anything else becomes a {@link RemoteTransportError}.
 */

import { isHttpError } from "@sveltejs/kit";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

/**
 * The reserved key in a SvelteKit `App.Error` body that carries the server's
 * typed remote-function failure. A custom `handleError` must pass it through,
 * or the client decodes the failure as a {@link RemoteTransportError}.
 */
export const remoteErrorBodyKey = "effect-sveltekit/error";

/** Phantom type parameter slot on a remote function: its handler's error type. */
declare const remoteErrorChannel: unique symbol;

/**
 * Carries a remote function's typed error channel `E` for the client call
 * helpers. Optional and phantom, so a plain kit remote function (without it)
 * still matches with `E = unknown`.
 */
export interface RemoteErrorChannel<E> {
  readonly [remoteErrorChannel]?: E;
}

/**
 * Runtime carrier for a remote function's error schema, attached to the remote
 * function object: the `error` option — a `Schema` to encode/decode with,
 * `true` for the default plain-value protocol, `false` to opt out.
 */
export const remoteErrorSchemaKey: unique symbol = Symbol.for(
  "effect-sveltekit/remote-error-schema",
);

/** The `error` option of a `RemoteFunction` factory. */
export type RemoteErrorOption<E> = Schema.Codec<E, unknown> | true | false;

/** What {@link remoteErrorSchemaKey} holds on a remote function. */
export type RemoteErrorSchema = Schema.Codec<unknown, unknown> | true | false;

/**
 * A failure that is not a decodable domain error: a network failure, a 5xx, a
 * framework 404/413, a validation 400, or a body the `error` schema rejects.
 * Carries the HTTP `status` (`0` when the rejection was not an HTTP error) and
 * the raw `App.Error` body (the whole rejection when it was not one).
 */
export class RemoteTransportError extends Schema.TaggedError<RemoteTransportError>()(
  "RemoteTransportError",
  { status: Schema.Number, body: Schema.Unknown },
) {}

/** Attach the phantom error channel and the runtime schema carrier to `fn`. */
export const withRemoteError = <F extends object, E>(
  fn: F,
  error?: RemoteErrorOption<E>,
): F & RemoteErrorChannel<E> =>
  Object.assign<F, { readonly [remoteErrorSchemaKey]: RemoteErrorOption<E> | true }>(fn, {
    [remoteErrorSchemaKey]: error === undefined ? true : error,
  });

/** The error schema carrier of a remote function: `None` when it is not one of ours. */
export const remoteErrorSchemaOf = (
  // oxlint-disable-next-line effect/no-unknown-parameters -- reads the carrier off an arbitrary remote function
  fn: unknown,
): Option.Option<RemoteErrorSchema> => {
  if (!Predicate.hasProperty(fn, remoteErrorSchemaKey)) return Option.none();
  const value: unknown = fn[remoteErrorSchemaKey];
  if (Predicate.isBoolean(value)) return Option.some(value);
  // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion -- SAFETY: Schema.isSchema guards the value to a schema
  if (Schema.isSchema(value)) return Option.some(value as RemoteErrorSchema);
  return Option.none();
};

/** The plain, devalue-safe own fields of a typed error (its `_tag`, `message`, ...). */
const plainFields = (
  // oxlint-disable-next-line effect/no-unknown-parameters, effect/no-unknown-returns -- the squashed failure is untyped by design
  error: unknown,
  // oxlint-disable-next-line effect/no-unknown-returns -- the squashed failure's plain fields are untyped by design
): unknown => (Predicate.isObject(error) ? { ...error } : { message: String(error) });

/**
 * The value to attach under {@link remoteErrorBodyKey} for a failed `cause`:
 * `None` for defects (only typed failures are carried) or when the function
 * opted out; the schema-encoded error when an `error` schema was given (a
 * schema that rejects the error yields `None`, so the client falls back to
 * {@link RemoteTransportError}); else the error's plain fields.
 */
export const encodeRemoteError = (
  cause: Cause.Cause<unknown>,
  schema: Option.Option<RemoteErrorSchema>,
): Option.Option<unknown> => {
  if (Option.isNone(schema) || schema.value === false) return Option.none();
  const failure = Cause.findErrorOption(cause);
  if (Option.isNone(failure)) return Option.none();
  if (schema.value === true) return Option.some(plainFields(failure.value));
  return Option.some(Schema.encodeUnknownSync(schema.value)(failure.value));
};

/**
 * Attach `encoded` under {@link remoteErrorBodyKey} to a thrown SvelteKit
 * `HttpError`'s body (a string body becomes `{ message, ... }`). Returns the
 * thrown value; non-HTTP throws are returned unchanged.
 */
export const attachRemoteError = (
  // oxlint-disable-next-line effect/no-unknown-parameters, effect/no-unknown-returns -- the translator's throw is untyped by contract
  thrown: unknown,
  // oxlint-disable-next-line effect/no-unknown-parameters -- the encoded error is a JSON value by construction
  encoded: unknown,
  // oxlint-disable-next-line effect/no-unknown-returns, effect/no-unknown-parameters -- the translator's throw is untyped by contract
): unknown => {
  if (!isHttpError(thrown)) return thrown;
  const body = thrown.body;
  // oxlint-disable-next-line effect/casting-awareness, effect/require-safety-comment-for-type-assertion, typescript/no-unsafe-type-assertion -- SAFETY: HttpError's body is a writable plain object at runtime; the reserved key is ours
  const mutable = thrown as { body: unknown };
  mutable.body = Predicate.isObject(body)
    ? { ...body, [remoteErrorBodyKey]: encoded }
    : { message: String(body), [remoteErrorBodyKey]: encoded };
  return thrown;
};

const isHttpErrorLike = (value: unknown): value is { status: number; body: unknown } =>
  Predicate.hasProperty(value, "status") &&
  Predicate.isNumber(value.status) &&
  Predicate.hasProperty(value, "body");

/**
 * Map a remote call's rejection reason to the client error-channel value, given
 * the remote function's schema carrier:
 *
 * - `None` (not one of our functions) or `Some(false)` (opted out): the reason
 *   passes through unchanged.
 * - `Some(schema)`: an HTTP rejection whose body carries {@link remoteErrorBodyKey}
 *   is decoded with `Schema.decodeUnknownOption`; a successful decode yields the
 *   domain error, anything else a {@link RemoteTransportError}.
 * - `Some(true)` (default protocol): a carried plain value is used as-is; otherwise a
 *   {@link RemoteTransportError}.
 */
export const decodeRemoteRejection = (
  // oxlint-disable-next-line effect/no-unknown-parameters, effect/no-unknown-returns -- a rejection reason is untyped by design
  reason: unknown,
  schema: Option.Option<RemoteErrorSchema>,
  // oxlint-disable-next-line effect/no-unknown-returns, effect/no-unknown-parameters -- a rejection reason is untyped by design
) => {
  if (Option.isNone(schema) || schema.value === false) return reason;
  if (!isHttpErrorLike(reason)) {
    return new RemoteTransportError({ status: 0, body: reason });
  }
  const body = reason.body;
  if (!Predicate.isObject(body) || !Predicate.hasProperty(body, remoteErrorBodyKey)) {
    return new RemoteTransportError({ status: reason.status, body });
  }
  const encoded = body[remoteErrorBodyKey];
  if (schema.value === true) return encoded;
  const decoded = Schema.decodeUnknownOption(schema.value)(encoded);
  return Option.isSome(decoded)
    ? decoded.value
    : new RemoteTransportError({ status: reason.status, body });
};

/**
 * Decode a remote *resource*'s `error` field (as `useRemoteQuery` reads it).
 * Unlike a call, the resource does not carry the function's schema symbol, so
 * with no carrier the reserved key alone triggers the plain-value protocol;
 * anything else passes through unchanged.
 */
export const decodeResourceError = (
  // oxlint-disable-next-line effect/no-unknown-parameters, effect/no-unknown-returns -- a resource error is untyped by design
  error: unknown,
  schema: Option.Option<RemoteErrorSchema>,
  // oxlint-disable-next-line effect/no-unknown-returns, effect/no-unknown-parameters -- a resource error is untyped by design
) => {
  if (Option.isSome(schema)) return decodeRemoteRejection(error, schema);
  if (
    isHttpErrorLike(error) &&
    Predicate.isObject(error.body) &&
    Predicate.hasProperty(error.body, remoteErrorBodyKey)
  ) {
    return decodeRemoteRejection(error, Option.some(true));
  }
  return error;
};
