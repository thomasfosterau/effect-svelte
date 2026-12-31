import type { RemoteResource } from "$app/server";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  decodeResourceError,
  type RemoteErrorChannel,
  remoteErrorSchemaOf,
  RemoteTransportError,
} from "../internal/remote-error.js";

/**
 * What {@link useRemoteQuery} returns: the remote resource's state as an
 * {@link AsyncResult.AsyncResult}, read reactively through `current`. `E` is the
 * remote function's typed error channel (see `RemoteFunction`'s factories); the
 * result's error type is `E | RemoteTransportError`.
 */
export interface RemoteQueryResult<T, E = unknown> {
  readonly current: AsyncResult.AsyncResult<T, E | RemoteTransportError>;
}

/**
 * Bridges a SvelteKit remote resource (`query(...)`, `query.live(...)`,
 * `prerender(...)`) into Effect's native
 * {@link AsyncResult.AsyncResult} — the same result type the Svelte hooks in
 * `@thomasfosterau/effect-svelte` expose — so remote-function data folds into
 * the same templates and combinators (`AsyncResult.match`, `isSuccess`, ...).
 *
 * Pass a thunk that names the resource (`() => getPost(id)`), as the atom hooks
 * take one: the hook derives the resource from it, so `$state` the thunk reads
 * (a prop, a search box) is tracked and the result follows the resource it
 * currently names. A resource passed directly (`useRemoteQuery(getPost(id))`)
 * is still accepted, but `id` is then read once, when the component
 * initialises. Call during component initialisation.
 *
 * A `RemoteResource<T>` is already reactive (`current` / `loading` / `error` /
 * `ready`); reading them inside the returned `current` getter tracks them, so
 * the result updates as the resource does. The `loading` flag is surfaced as
 * `AsyncResult`'s `waiting` (stale-while-revalidate): a refresh keeps the
 * previous `Success` on screen.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useRemoteQuery } from '@thomasfosterau/effect-sveltekit/client/RemoteQuery';
 *   import { AsyncResult } from '@thomasfosterau/effect-svelte';
 *   import { getTodos } from './todos.remote';
 *
 *   let { listId } = $props();
 *   const todos = useRemoteQuery(() => getTodos(listId));
 * </script>
 *
 * {#if AsyncResult.isSuccess(todos.current)}
 *   <ul>{#each todos.current.value as todo}<li>{todo.text}</li>{/each}</ul>
 * {/if}
 * ```
 */
export function useRemoteQuery<T, E = unknown>(
  query:
    | (() => RemoteResource<T> & RemoteErrorChannel<E>)
    | (RemoteResource<T> & RemoteErrorChannel<E>),
): RemoteQueryResult<T, E> {
  // Derived, so the resource is re-created only when the thunk's dependencies
  // change, and held meanwhile: SvelteKit evicts a cached query once no
  // resource for it is reachable.
  const resource = $derived(Predicate.isFunction(query) ? query() : query);
  return {
    get current() {
      const current = resource;
      // Read every reactive field so the consumer's effect tracks the resource.
      const loading = current.loading;
      const error = current.error;
      const ready = current.ready;

      if (error !== undefined && error !== null) {
        // oxlint-disable-next-line effect/casting-awareness, typescript/no-unsafe-type-assertion -- SAFETY: decoded via the resource's error carrier — the function's typed error or RemoteTransportError
        const decoded = decodeResourceError(error, remoteErrorSchemaOf(current)) as
          | E
          | RemoteTransportError;
        return AsyncResult.fail<E | RemoteTransportError, T>(decoded, { waiting: loading });
      }
      if (ready) {
        return AsyncResult.success<T, E | RemoteTransportError>(current.current, {
          waiting: loading,
        });
      }
      return AsyncResult.initial<T, E | RemoteTransportError>(loading);
    },
  };
}
