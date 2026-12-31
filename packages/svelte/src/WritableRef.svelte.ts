import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { ambientRuntime } from "./internal/context.js";
import { interruptFiber, runFork, runSync, type RuntimeLike } from "./internal/run.js";
import { refWriter } from "./internal/writable.js";

/** Options for {@link useWritableRef}. */
export interface UseWritableRefOptions<R> {
  /** Run against this runtime instead of the ambient context. */
  readonly runtime?: RuntimeLike<R>;
}

/** The handle {@link useWritableRef} returns. */
export interface UseWritableRefReturn<A> {
  /**
   * The current value of the `SubscriptionRef`. Reading tracks it reactively;
   * assigning writes back to the ref, so this property is usable directly with
   * Svelte's `bind:` directive (e.g. `bind:value={name.current}`).
   *
   * The value is not deeply reactive: mutating it in place
   * (`settings.current.items.push(x)`, `bind:value={settings.current.name}`)
   * neither re-renders nor reaches the ref. Replace it instead
   * (`settings.update((s) => ({ ...s, name }))`).
   */
  current: A;

  /** Replace the ref's value. */
  readonly set: (value: A) => void;

  /**
   * Apply a function to the ref's current value, atomically on the ref (a
   * write made elsewhere that has not reached `current` yet is not lost).
   * `f` also runs on `current` for an immediate local update, so it may run
   * twice and should be pure.
   */
  readonly update: (f: (current: A) => A) => void;
}

/**
 * Two-way binding between an Effect `SubscriptionRef` and Svelte runes.
 *
 * Unlike {@link useSubscriptionRef} (read-only `{ current }`), this hook exposes
 * a writable `current` — reading tracks the ref reactively and assigning writes
 * back — so Effect-managed state can drive `bind:value` for shared form / app
 * state. `set` and `update` are also provided for imperative writes.
 *
 * Local writes update `current` optimistically (so `bind:` does not glitch) and
 * are reconciled by the ref's `changes` stream, which also delivers updates
 * made elsewhere in the application.
 *
 * A `SubscriptionRef` is required (not a plain `Ref`): only a `SubscriptionRef`
 * exposes the `changes` stream needed to observe external updates reactively.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useWritableRef } from '@thomasfosterau/effect-svelte/WritableRef';
 *   import { SubscriptionRef } from 'effect';
 *
 *   // Assume nameRef is a SubscriptionRef<string> from shared app state
 *   const name = useWritableRef(nameRef);
 * </script>
 *
 * <input bind:value={name.current} />
 * <button onclick={() => name.set("")}>Clear</button>
 * ```
 */
export function useWritableRef<A, R = never>(
  ref: SubscriptionRef.SubscriptionRef<A>,
  options: UseWritableRefOptions<R> = {},
): UseWritableRefReturn<A> {
  const runtime = options.runtime ?? ambientRuntime<R>();

  // Read the initial value synchronously so it is available before (and during
  // SSR, instead of) the subscription.
  // `$state.raw`, not deep `$state`: the ref's value is replaced, never
  // mutated in place, and an in-place edit of a deep proxy would re-render
  // without ever reaching the ref.
  let value = $state.raw(runSync(runtime)(SubscriptionRef.get(ref)));

  const writer = refWriter(runtime, ref);

  const set = (next: A): void => {
    // Optimistic local update so `bind:value` reflects the change immediately,
    // then persist to the ref (whose `changes` stream reconciles the value).
    value = next;
    writer.set(next);
  };

  const update = (transform: (current: A) => A): void => {
    // Optimistic locally, atomic on the ref: `f` runs again on the ref's own
    // current value, so a write that has not reached `value` yet is kept.
    value = transform(value);
    writer.update(transform);
  };

  // Keep `value` in sync with updates made anywhere else in the app. The
  // `changes` stream re-emits the current value on subscribe, so no update is
  // missed between the synchronous initial read and the subscription starting.
  $effect(() => {
    const fiber = runFork(runtime)(
      Stream.runForEach(SubscriptionRef.changes(ref), (next) =>
        Effect.sync(() => {
          value = next;
        }),
      ),
    );
    return () => interruptFiber(fiber);
  });

  return {
    get current() {
      return value;
    },
    set current(next: A) {
      set(next);
    },
    set,
    update,
  };
}
