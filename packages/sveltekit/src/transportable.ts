/**
 * Compile-time checks that what a server `load` or form action returns can
 * cross to the browser through the app's registered `transport` hook.
 */

import type { Transport, Transporter } from "@sveltejs/kit/hooks";
import type * as BigDecimal from "effect/BigDecimal";
import type * as Cause from "effect/Cause";
import type * as Chunk from "effect/Chunk";
import type * as DateTime from "effect/DateTime";
import type * as Duration from "effect/Duration";
import type * as Effect from "effect/Effect";
import type * as Exit from "effect/Exit";
import type * as Fiber from "effect/Fiber";
import type * as HashMap from "effect/HashMap";
import type * as HashSet from "effect/HashSet";
import type * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import type * as Result from "effect/Result";
import type * as Stream from "effect/Stream";

/**
 * Registers the app's `transport` hook with the server wrappers, so `serverLoad`
 * and `action` (the default ones and a runtime's) reject output that cannot
 * cross to the browser. Augment it once, beside the hook:
 *
 * ```ts
 * // src/hooks.ts
 * export const transport = effectTransport({ User });
 *
 * declare module "@thomasfosterau/effect-sveltekit" {
 *   interface Register {
 *     transport: typeof transport;
 *   }
 * }
 * ```
 *
 * Left empty, nothing is checked.
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- augmented by the app
export interface Register {}

/**
 * Stands in, in a checked output type, for a value that cannot cross to the
 * browser, with the reason, so the compiler's error names it.
 */
export interface NotTransportable<Reason extends string> {
  readonly "~effect-sveltekit/notTransportable": Reason;
}

/** The types a `transport` object's transporters carry. */
export type TransportedBy<T extends Transport> = {
  [K in keyof T]: T[K] extends Transporter<infer A> ? A : never;
}[keyof T];

/** Values devalue sends with no transporter. */
type Native =
  | string
  | number
  | boolean
  | bigint
  | Date
  | RegExp
  | URL
  | URLSearchParams
  | ArrayBuffer
  | ArrayBufferView;

/** `Then` when `Type` is among the transported `T`, else why it can't cross. */
type IfRegistered<Type, T, Name extends string, Then> = [Type] extends [T]
  ? Then
  : NotTransportable<`${Name} needs a transporter: add it to the transport hook (effectTransport registers it)`>;

/**
 * `A` with every part that cannot cross to the browser through a transport
 * hook whose transporters carry `T` replaced by a {@link NotTransportable}. `A`
 * crosses exactly when it is assignable to this type.
 *
 * Crossing: what devalue sends natively (primitives, `Date`, `RegExp`, `URL`,
 * `Map`, `Set`, typed arrays, plain objects and arrays, promises), Effect's
 * data types whose transporter is registered (checked inside, too), and any
 * other type a registered transporter carries (taken whole). Not crossing:
 * functions (so class instances with methods), `Effect`s, `Stream`s, `Fiber`s,
 * and `Redacted`, which the transporter strips rather than sends.
 */
export type Transportable<A, T> = 0 extends 1 & A
  ? A
  : unknown extends A
    ? A
    : [NonNullable<A>] extends [never]
      ? A
      : A extends Native | void
        ? A
        : A extends Redacted.Redacted<any>
          ? NotTransportable<"Redacted values never cross to the browser: unwrap or drop them">
          : A extends Option.Option<infer B>
            ? IfRegistered<Option.Option<unknown>, T, "Option", Option.Option<Transportable<B, T>>>
            : A extends Result.Result<infer S, infer F>
              ? IfRegistered<
                  Result.Result<unknown, unknown>,
                  T,
                  "Result",
                  Result.Result<Transportable<S, T>, Transportable<F, T>>
                >
              : A extends Exit.Exit<infer S, infer F>
                ? IfRegistered<
                    Exit.Exit<unknown, unknown> | Cause.Cause<unknown>,
                    T,
                    "Exit",
                    Exit.Exit<Transportable<S, T>, Transportable<F, T>>
                  >
                : A extends Cause.Cause<infer F>
                  ? IfRegistered<Cause.Cause<unknown>, T, "Cause", Cause.Cause<Transportable<F, T>>>
                  : A extends DateTime.DateTime
                    ? IfRegistered<DateTime.DateTime, T, "DateTime", A>
                    : A extends Duration.Duration
                      ? IfRegistered<Duration.Duration, T, "Duration", A>
                      : A extends BigDecimal.BigDecimal
                        ? IfRegistered<BigDecimal.BigDecimal, T, "BigDecimal", A>
                        : A extends Chunk.Chunk<infer B>
                          ? IfRegistered<
                              Chunk.Chunk<unknown>,
                              T,
                              "Chunk",
                              Chunk.Chunk<Transportable<B, T>>
                            >
                          : A extends HashMap.HashMap<infer K, infer V>
                            ? IfRegistered<
                                HashMap.HashMap<unknown, unknown>,
                                T,
                                "HashMap",
                                HashMap.HashMap<Transportable<K, T>, Transportable<V, T>>
                              >
                            : A extends HashSet.HashSet<infer B>
                              ? IfRegistered<
                                  HashSet.HashSet<unknown>,
                                  T,
                                  "HashSet",
                                  HashSet.HashSet<Transportable<B, T>>
                                >
                              : A extends T
                                ? A
                                : A extends Effect.Effect<any, any, any>
                                  ? NotTransportable<"an Effect is a live computation: run it in the load and return its result">
                                  : A extends Stream.Stream<any, any, any>
                                    ? NotTransportable<"a Stream is live: collect it, or serve it from an endpoint">
                                    : A extends Fiber.Fiber<any, any>
                                      ? NotTransportable<"a Fiber is live: join it and return its result">
                                      : A extends (...args: ReadonlyArray<any>) => any
                                        ? NotTransportable<"functions cannot cross to the browser (a class instance needs a registered transporter)">
                                        : A extends PromiseLike<infer B>
                                          ? PromiseLike<Transportable<B, T>>
                                          : A extends ReadonlyMap<infer K, infer V>
                                            ? ReadonlyMap<Transportable<K, T>, Transportable<V, T>>
                                            : A extends ReadonlySet<infer B>
                                              ? ReadonlySet<Transportable<B, T>>
                                              : A extends object
                                                ? { [K in keyof A]: Transportable<A[K], T> }
                                                : NotTransportable<"symbols cannot cross to the browser">;

/**
 * What the server wrappers check an output `A` against: {@link Transportable}
 * over the types of the {@link Register}ed transport hook, or `A` itself (no
 * check) when none is registered.
 */
export type CheckTransportable<A> = Register extends {
  readonly transport: infer T extends Transport;
}
  ? Transportable<A, TransportedBy<T>>
  : A;
