/**
 * Ready `transport` entries for Effect's data types, and the bundle that
 * registers them all. Each encodes a value's structure only and leaves its
 * contents to SvelteKit's serialiser (devalue), which walks them with the whole
 * `transport` again, so contents may be anything else that can cross.
 */

import type { Transport, Transporter } from "@sveltejs/kit/hooks";
import * as Array from "effect/Array";
import * as BigDecimal from "effect/BigDecimal";
import * as Cause from "effect/Cause";
import * as Chunk from "effect/Chunk";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Exit from "effect/Exit";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import {
  optionTransporter,
  transport,
  type TransportEntry,
  type TransportOf,
} from "./transport.js";

/** `Success` / `Failure` tags on the wire, shared by `Result` and `Exit`. */
type Outcome = readonly ["s", unknown] | readonly ["f", unknown];

/**
 * The {@link Transporter} for any `Result` (`effect/Result`): `Success(a)`
 * crosses as `["s", a]` and `Failure(e)` as `["f", e]`.
 */
export const resultTransporter: Transporter<Result.Result<unknown, unknown>, Outcome> = {
  encode: (value) =>
    Result.isResult(value) &&
    (Result.isSuccess(value) ? ["s", value.success] : ["f", value.failure]),
  decode: ([tag, payload]) => (tag === "s" ? Result.succeed(payload) : Result.fail(payload)),
};

/**
 * The {@link Transporter} for any `Exit` (`effect/Exit`): `Success(a)` crosses
 * as `["s", a]` and `Failure(cause)` as `["f", cause]`, the cause going through
 * {@link causeTransporter} (register both, as {@link effectTransporters} does).
 */
export const exitTransporter: Transporter<Exit.Exit<unknown, unknown>, Outcome> = {
  encode: (value) =>
    Exit.isExit(value) && (Exit.isSuccess(value) ? ["s", value.value] : ["f", value.cause]),
  decode: ([tag, payload]) =>
    tag === "s"
      ? Exit.succeed(payload)
      : Exit.failCause(Cause.isCause(payload) ? payload : Cause.die(payload)),
};

/** A `Die` defect on the wire: an `Error`'s name and message, or the defect itself. */
type WireDefect =
  | { readonly _tag: "Error"; readonly name: string; readonly message: string }
  | { readonly _tag: "Value"; readonly value: unknown };

/** One `Cause` reason on the wire. */
type WireReason =
  | { readonly _tag: "Fail"; readonly error: unknown }
  | { readonly _tag: "Die"; readonly defect: WireDefect }
  | { readonly _tag: "Interrupt"; readonly fiberId: ReadonlyArray<number> };

const encodeReason = (reason: Cause.Reason<unknown>): WireReason =>
  Match.valueTags(reason, {
    Fail: ({ error }): WireReason => ({ _tag: "Fail", error }),
    Die: ({ defect }): WireReason => ({
      _tag: "Die",
      defect: Predicate.isError(defect)
        ? { _tag: "Error", name: defect.name, message: defect.message }
        : { _tag: "Value", value: defect },
    }),
    Interrupt: ({ fiberId }): WireReason => ({
      _tag: "Interrupt",
      fiberId: Array.fromOption(Option.fromUndefinedOr(fiberId)),
    }),
  });

const decodeReason = (reason: WireReason): Cause.Reason<unknown> =>
  Match.valueTags(reason, {
    Fail: ({ error }) => Cause.makeFailReason(error),
    Die: ({ defect }) =>
      Cause.makeDieReason(
        Match.valueTags(defect, {
          // Rebuilt as an `UnknownError` under the original name: the client
          // has no class for it, and never the stack.
          Error: ({ name, message }) =>
            Object.assign(new Cause.UnknownError(undefined, message), { name }),
          Value: ({ value }) => value,
        }),
      ),
    Interrupt: ({ fiberId }) =>
      Cause.makeInterruptReason(Option.getOrUndefined(Array.head(fiberId))),
  });

/**
 * The {@link Transporter} for any `Cause` (`effect/Cause`): its reasons, in
 * order. A `Fail`'s error crosses as itself; a `Die` defect that is an `Error`
 * crosses as its `name` and `message` only (never its stack), and is rebuilt as
 * a `Cause.UnknownError` with that name and message; any other defect crosses as itself. Reason annotations (spans,
 * stack frames) stay on the server.
 */
export const causeTransporter: Transporter<Cause.Cause<unknown>, ReadonlyArray<WireReason>> = {
  encode: (value) => Cause.isCause(value) && Array.map(value.reasons, encodeReason),
  decode: (reasons) => Cause.fromReasons(Array.map(reasons, decodeReason)),
};

/**
 * The {@link Transporter} for any `DateTime` (`effect/DateTime`): a `Utc` as its
 * epoch milliseconds, a `Zoned` with its time zone (an IANA name or an offset),
 * so the client gets the same instant in the same zone.
 */
export const dateTimeTransporter: Transporter<DateTime.DateTime, WireDateTime> = {
  encode: (value) =>
    DateTime.isDateTime(value) &&
    Match.valueTags(value, {
      Utc: ({ epochMilliseconds }): WireDateTime => ({ _tag: "Utc", epochMilliseconds }),
      Zoned: ({ epochMilliseconds, zone }): WireDateTime => ({
        _tag: "Zoned",
        epochMilliseconds,
        zone: DateTime.zoneToString(zone),
      }),
    }),
  decode: (wire) =>
    Match.valueTags(wire, {
      Utc: ({ epochMilliseconds }) => DateTime.makeUnsafe(epochMilliseconds),
      Zoned: ({ epochMilliseconds, zone }) =>
        DateTime.makeZonedUnsafe(epochMilliseconds, { timeZone: zone }),
    }),
};

/** A `DateTime` on the wire. */
type WireDateTime =
  | { readonly _tag: "Utc"; readonly epochMilliseconds: number }
  | { readonly _tag: "Zoned"; readonly epochMilliseconds: number; readonly zone: string };

/**
 * The {@link Transporter} for any `Duration` (`effect/Duration`): a finite one as
 * its nanoseconds (a `bigint`, so nothing is rounded), an infinite one as `[]`.
 */
export const durationTransporter: Transporter<Duration.Duration, ReadonlyArray<bigint>> = {
  encode: (value) => Duration.isDuration(value) && Array.fromOption(Duration.toNanos(value)),
  decode: (wire) =>
    Array.match(wire, {
      onEmpty: () => Duration.infinity,
      onNonEmpty: ([nanos]) => Duration.nanos(nanos),
    }),
};

/** The {@link Transporter} for any `BigDecimal`: its unscaled `bigint` and scale, exactly. */
export const bigDecimalTransporter: Transporter<
  BigDecimal.BigDecimal,
  readonly [value: bigint, scale: number]
> = {
  encode: (value) => BigDecimal.isBigDecimal(value) && [value.value, value.scale],
  decode: ([value, scale]) => BigDecimal.make(value, scale),
};

/** The {@link Transporter} for any `Chunk`: its elements, as an array. */
export const chunkTransporter: Transporter<Chunk.Chunk<unknown>, ReadonlyArray<unknown>> = {
  encode: (value) => Chunk.isChunk(value) && Chunk.toArray(value),
  decode: Chunk.fromIterable,
};

/** The {@link Transporter} for any `HashMap`: its entries, as `[key, value]` pairs. */
export const hashMapTransporter: Transporter<
  HashMap.HashMap<unknown, unknown>,
  ReadonlyArray<readonly [unknown, unknown]>
> = {
  encode: (value) => HashMap.isHashMap(value) && Array.fromIterable(value),
  decode: HashMap.fromIterable,
};

/** The {@link Transporter} for any `HashSet`: its members, as an array. */
export const hashSetTransporter: Transporter<HashSet.HashSet<unknown>, ReadonlyArray<unknown>> = {
  encode: (value) => HashSet.isHashSet(value) && Array.fromIterable(value),
  decode: HashSet.fromIterable,
};

/**
 * The {@link Transporter} for `Redacted` (`effect/Redacted`), which strips it:
 * only the label crosses, never the value, and the client gets a `Redacted`
 * of `undefined` with the same label. It is there so a secret that reaches page
 * data by mistake neither leaks nor fails the render; a registered load's
 * types reject a `Redacted` outright (see {@link Transportable}).
 */
export const redactedTransporter: Transporter<Redacted.Redacted<unknown>, ReadonlyArray<string>> = {
  encode: (value) =>
    Redacted.isRedacted(value) && Array.fromOption(Option.fromNullishOr(value.label)),
  decode: (wire) =>
    Array.match(wire, {
      onEmpty: () => Redacted.make(undefined),
      onNonEmpty: ([label]) => Redacted.make(undefined, { label }),
    }),
};

/**
 * The transporters for Effect's data types, keyed `Effect.<Type>`: `Option`,
 * `Result`, `Exit`, `Cause`, `DateTime`, `Duration`, `BigDecimal`, `Chunk`,
 * `HashMap`, `HashSet` and `Redacted` (stripped, see
 * {@link redactedTransporter}). Spread it into {@link transport}, or use
 * {@link effectTransport}.
 */
export const effectTransporters = {
  "Effect.Option": optionTransporter,
  "Effect.Result": resultTransporter,
  "Effect.Exit": exitTransporter,
  "Effect.Cause": causeTransporter,
  "Effect.DateTime": dateTimeTransporter,
  "Effect.Duration": durationTransporter,
  "Effect.BigDecimal": bigDecimalTransporter,
  "Effect.Chunk": chunkTransporter,
  "Effect.HashMap": hashMapTransporter,
  "Effect.HashSet": hashSetTransporter,
  "Effect.Redacted": redactedTransporter,
} as const;

/**
 * The universal `transport` hook for an Effect app: every transporter in
 * {@link effectTransporters}, plus `extra` entries for the app's own types,
 * each a schema (a `Schema.Class`, a tagged error, a branded type, …) or a
 * ready `Transporter`, as {@link transport} takes them. An extra under an
 * `Effect.<Type>` key replaces that built-in.
 *
 * ```ts
 * // src/hooks.ts
 * import { effectTransport } from "@thomasfosterau/effect-sveltekit/Hooks";
 * import { User } from "$lib/user";
 *
 * export const transport = effectTransport({ User });
 *
 * // Check every server load and action's output against it:
 * declare module "@thomasfosterau/effect-sveltekit" {
 *   interface Register {
 *     transport: typeof transport;
 *   }
 * }
 * ```
 */
export function effectTransport(): TransportOf<typeof effectTransporters>;
export function effectTransport<const Extra extends Record<string, TransportEntry>>(
  extra: Extra,
): TransportOf<Omit<typeof effectTransporters, keyof Extra> & Extra>;
export function effectTransport(extra: Record<string, TransportEntry> = {}): Transport {
  return transport({ ...effectTransporters, ...extra });
}
