import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import * as String from "effect/String";
import { ambientRuntime } from "./internal/context.js";
import { runSync, type RuntimeLike } from "./internal/run.js";
import { useStream } from "./StreamHooks.svelte.js";

/** The reactive state a debounced search exposes to the template. */
export interface DebouncedSearchState<T, E = unknown> {
  /** A (debounced) search is in flight. Prior `results` are kept meanwhile. */
  readonly pending: boolean;
  /** Latest results (or the prior results while `pending`). */
  readonly results: ReadonlyArray<T>;
  /** Message for a failed search, else `""`. */
  readonly error: string;
  /**
   * The failed search's whole `Cause` (its typed error, or a defect), else
   * `None`: for telling failures apart beyond `error`'s message.
   */
  readonly failure: Option.Option<Cause.Cause<E>>;
}

/** Options for {@link useDebouncedSearch}. */
export interface UseDebouncedSearchOptions<T, E, R> {
  /**
   * Run one search. Must be *interruptible*: when a newer query supersedes it,
   * the in-flight Effect is interrupted, so an Effect `HttpClient` request is
   * aborted rather than merely ignored.
   */
  readonly search: (query: string) => Effect.Effect<ReadonlyArray<T>, E, R>;
  /** Quiet period after the last query change before searching. Defaults to 150 ms. */
  readonly debounce?: Duration.Input;
  /**
   * Turn a failure into the `error` message. Defaults to an `Error`'s `message`,
   * else `"Search failed."`. A defect (or an `errorMessage` that throws) gets
   * `"Search failed."`, and the defect is logged.
   */
  readonly errorMessage?: (error: E) => string;
  /**
   * Run against this runtime instead of the ambient context. When provided, the
   * search's `R` is constrained to what the runtime provides.
   */
  readonly runtime?: RuntimeLike<R>;
}

/** The controller returned by {@link useDebouncedSearch}. */
export interface UseDebouncedSearchReturn<T, E = unknown> {
  /** Push the current query. Call from a `$effect` tracking the input, or an `oninput`. */
  readonly emit: (query: string) => void;
  /** Current search state — the stream's latest emission (empty before the first). */
  readonly current: DebouncedSearchState<T, E>;
}

/** One phase emitted per query before `scan` folds it into a {@link DebouncedSearchState}. */
type Phase<T, E> =
  | { readonly kind: "empty" }
  | { readonly kind: "pending" }
  | { readonly kind: "done"; readonly results: ReadonlyArray<T> }
  | { readonly kind: "error"; readonly error: string; readonly cause: Cause.Cause<E> };

const fallbackMessage = "Search failed.";

/**
 * The default `errorMessage`. It is typed as the option itself, for an error of
 * any type, so it serves every `E`.
 */
const defaultErrorMessage: NonNullable<
  UseDebouncedSearchOptions<never, unknown, never>["errorMessage"]
> = (error) => (Predicate.isError(error) ? error.message : fallbackMessage);

/**
 * Debounced, latest-wins typeahead search on {@link useStream}.
 *
 * Query changes are pushed into an Effect `Stream`, `debounce`d, and
 * `switchMap`ped into the interruptible `search` Effect — so a superseded request
 * is aborted and its late result can never clobber a newer one. A `scan` keeps
 * the previous results while a new search is in flight
 * (stale-while-revalidate), and an empty (or whitespace-only) query resets the
 * state without searching. A failed search, defects included, is reported in
 * `error` / `failure` and the next query searches again.
 *
 * Queries are buffered through an Effect `Queue` (`Stream.fromQueue`), which
 * keeps every query emitted before the stream has connected (connection is
 * asynchronous), so the initial query is never lost; the queue is shut down
 * when the component unmounts. The stream has exactly
 * one consumer, so it needs neither {@link SignalEmitter}'s multicast nor its
 * bounded pre-connect buffer.
 *
 * Call during component initialisation; the component must be a descendant of
 * `provideRuntime()` unless `runtime` is given.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useDebouncedSearch } from "@thomasfosterau/effect-svelte/DebouncedSearch";
 *   import { searchUsers } from "#lib/api";
 *
 *   let query = $state("");
 *   const search = useDebouncedSearch({ search: searchUsers, debounce: "200 millis" });
 *   $effect(() => search.emit(query));
 * </script>
 *
 * <input bind:value={query} />
 * <ul aria-busy={search.current.pending}>
 *   {#each search.current.results as user (user.id)}<li>{user.name}</li>{/each}
 * </ul>
 * {#if search.current.error}<p role="alert">{search.current.error}</p>{/if}
 * ```
 */
export function useDebouncedSearch<T, E = never, R = never>(
  options: UseDebouncedSearchOptions<T, E, R>,
): UseDebouncedSearchReturn<T, E> {
  const runtime = options.runtime ?? ambientRuntime<R>();
  const debounce = options.debounce ?? Duration.millis(150);
  const errorMessage: (error: E) => string = options.errorMessage ?? defaultErrorMessage;
  const empty: DebouncedSearchState<T, E> = {
    pending: false,
    results: [],
    error: "",
    failure: Option.none(),
  };

  // Folds each phase into the view state; stale-while-revalidate on `pending`.
  const step = (
    previous: DebouncedSearchState<T, E>,
    phase: Phase<T, E>,
  ): DebouncedSearchState<T, E> =>
    Match.value(phase).pipe(
      Match.discriminatorsExhaustive("kind")({
        empty: () => empty,
        pending: () => ({ ...empty, pending: true, results: previous.results }),
        done: (done) => ({ ...empty, results: done.results }),
        error: (failed) => ({ ...empty, error: failed.error, failure: Option.some(failed.cause) }),
      }),
    );

  // The `error` message for a failed search: `errorMessage` of its typed
  // error, or the fallback for a defect or a throwing `errorMessage`.
  const describe = (cause: Cause.Cause<E>): string =>
    Option.match(Cause.findErrorOption(cause), {
      onNone: () => fallbackMessage,
      onSome: (error) =>
        Result.getOrElse(
          Result.try(() => errorMessage(error)),
          () => fallbackMessage,
        ),
    });

  // One query's outcome as a phase. Every failure but an interruption (a newer
  // query superseding this one) is caught here, so it cannot end the stream.
  const outcome = (query: string): Effect.Effect<Phase<T, E>, never, R> =>
    options.search(query).pipe(
      Effect.matchCauseEffect({
        onSuccess: (results) => Effect.succeed<Phase<T, E>>({ kind: "done", results }),
        onFailure: (cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.interrupt
            : Effect.as(
                Cause.hasDies(cause) ? Effect.logError("useDebouncedSearch", cause) : Effect.void,
                { kind: "error", error: describe(cause), cause },
              ),
      }),
    );

  // Created synchronously so `emit` can offer into it immediately; `unbounded`
  // is pure allocation, so `runSync` cannot suspend.
  const queries = runSync(runtime)(Queue.unbounded<string>());

  // Shut the queue down on unmount: `shutdown` is a pure synchronous
  // operation (`Effect.sync`), so the unsafe form needs no runtime — the
  // provided runtime may already be disposed by the time a teardown runs.
  $effect(() => () => {
    Queue.shutdownUnsafe(queries);
  });

  const stream = Stream.fromQueue(queries).pipe(
    Stream.debounce(debounce),
    Stream.switchMap((raw): Stream.Stream<Phase<T, E>, never, R> => {
      const query = raw.trim();
      if (String.isEmpty(query)) return Stream.succeed<Phase<T, E>>({ kind: "empty" });
      return Stream.concat(
        Stream.succeed<Phase<T, E>>({ kind: "pending" }),
        Stream.fromEffect(outcome(query)),
      );
    }),
    Stream.scan(() => empty, step),
  );

  const view = useStream(stream, { runtime });

  return {
    emit: (query) => {
      Queue.offerUnsafe(queries, query);
    },
    get current() {
      return Option.getOrElse(view.latest, () => empty);
    },
  };
}
