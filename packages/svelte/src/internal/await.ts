import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";

/**
 * The rejection value of a `{#await}` / `<svelte:boundary>` promise bridged
 * with `reject: "cause"`: the failure's whole `Cause`, tagged so a `failed`
 * snippet can tell a typed failure from a defect (and render
 * `Cause.pretty`) — the same shape `effect-sveltekit`'s server side wraps
 * causes in (`EffectCauseError`).
 */
export class EffectCauseRejection<E> extends Schema.TaggedError<EffectCauseRejection<never>>()(
  "EffectCauseRejection",
  { cause: Schema.declare<Cause.Cause<unknown>>(Cause.isCause) },
) {
  declare readonly cause: Cause.Cause<E>;
  override get message(): string {
    return Cause.pretty(this.cause);
  }
}

/**
 * Match a rejection coming out of the `{#await}` / `<svelte:boundary>`
 * bridge: `onFailure` for the typed error, `onDefect` for a defect,
 * `onInterrupt` for interruption, `onOther` for anything not from this bridge
 * (e.g. the default `reject: "error"` mode rejecting with the bare error).
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- E types onFailure's parameter; both are inferred from the cases object
export const matchRejection = <E, A>(
  // oxlint-disable-next-line effect/no-unknown-parameters -- a rejection value is untyped by design; this matcher inspects arbitrary unknowns
  error: unknown,
  cases: {
    readonly onFailure: (error: E) => A;
    // oxlint-disable-next-line effect/no-unknown-parameters -- a defect is untyped by design
    readonly onDefect: (defect: unknown) => A;
    readonly onInterrupt?: () => A;
    // oxlint-disable-next-line effect/no-unknown-parameters -- foreign rejections are untyped by design
    readonly onOther: (error: unknown) => A;
  },
): A => {
  if (error instanceof EffectCauseRejection) {
    const cause = error.cause;
    const typed = Cause.findErrorOption(cause);
    if (Option.isSome(typed)) return cases.onFailure(typed.value);
    if (Cause.hasInterruptsOnly(cause)) {
      return cases.onInterrupt !== undefined ? cases.onInterrupt() : cases.onOther(error);
    }
    if (Cause.hasDies(cause)) return cases.onDefect(Cause.squash(cause));
    return cases.onOther(error);
  }
  return cases.onOther(error);
};

/**
 * Convert an {@link AsyncResult.AsyncResult} into a `Promise`, so Effect-backed
 * state can drive Svelte 5's native async (`{#await}` blocks and
 * `<svelte:boundary>` suspense), which both consume a real thenable.
 *
 * Mapping:
 * - **Failure** → a rejected promise. With `reject: "error"` (the default)
 *   the rejection is the typed error `E` when present, otherwise the squashed
 *   cause; with `reject: "cause"` it is an {@link EffectCauseRejection}
 *   carrying the whole `Cause`. Checked first, so a failure that carries a
 *   previous success still surfaces the error in the `{:catch}` block.
 * - **Holds a value** (a `Success`, including a waiting one during
 *   stale-while-revalidate) → a resolved promise, so the UI keeps showing data
 *   while a refresh is in flight.
 * - **Initial / waiting with no value** → a perpetually-pending promise, so the
 *   `{#await}` loading branch (or the boundary's `pending` snippet) shows.
 *
 * Callers should memoise the result (e.g. via `$derived`) so a fresh pending
 * promise is not produced on unrelated re-renders — a new promise identity is
 * only wanted when the underlying result transitions.
 */
export function resultToPromise<A, E>(
  result: AsyncResult.AsyncResult<A, E>,
  reject: "error" | "cause" = "error",
): Promise<A> {
  if (AsyncResult.isFailure(result)) {
    const reason =
      reject === "cause"
        ? new EffectCauseRejection<E>({ cause: result.cause })
        : Option.match(Cause.findErrorOption(result.cause), {
            onNone: () => Cause.squash(result.cause),
            onSome: (error) => error,
          });
    return observed(Promise.reject<A>(reason));
  }

  const value = AsyncResult.value(result);
  if (Option.isSome(value)) return Promise.resolve(value.value);

  // Initial / waiting with no value yet: stay pending.
  return new Promise<A>(() => {});
}

/**
 * `promise`, a rejected one, with its rejection pre-observed by a no-op handler.
 *
 * Failures are surfaced as rejected promises from a `$derived`; a reactive
 * re-render can produce (and then discard) such a promise before anything
 * `await`s it. The no-op `catch` keeps that discarded value from tripping
 * Node's `unhandledRejection` warning, while the returned promise still rejects
 * for every real consumer (the `catch` runs on a separate branch).
 */
function observed<A>(promise: Promise<A>): Promise<A> {
  promise.catch(() => {});
  return promise;
}
