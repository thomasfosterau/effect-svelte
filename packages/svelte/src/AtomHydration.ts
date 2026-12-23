/** Carries server-rendered atoms to the browser. */

import * as Hydration from "effect/reactivity/Hydration";
import { hydratable } from "svelte";
import type { AtomRegistry } from "./AtomHooks.svelte.js";
import { isBrowser } from "./internal/browser.js";

/**
 * The `hydratable` key the atom dehydration payload is stored under. Prefixed
 * per Svelte's library-author convention.
 */
const atomHydrationKey = "effect-svelte/atoms";

/**
 * What crosses the wire: the dehydrated registry state. On the server it is a
 * promise (resolved after the render pass, so pending atoms stream through it
 * with `encodeInitialAs: "promise"`); during hydration the browser receives the
 * same promise revived from the page, outside hydration the fallback is an
 * empty array.
 */
type AtomHydrationPayload =
  | ReadonlyArray<Hydration.DehydratedAtomValue>
  | Promise<ReadonlyArray<Hydration.DehydratedAtomValue>>;

/** Options for {@link boundary}. */
export interface AtomHydrationBoundaryOptions {
  /**
   * How `Hydration.dehydrate` encodes atoms still in `AsyncResult.Initial` at
   * the end of the server render. `"promise"` (recommended) streams them: the
   * browser receives a promise that resolves when the atom settles, without a
   * refetch. Default `"ignore"`.
   */
  readonly encodeInitialAs?: "ignore" | "promise" | "value-only";
}

/**
 * Carries a server-rendered registry's serializable atoms to the browser.
 *
 * Call `boundary` once in a root component, right after
 * `provideAtomRegistry`, with the same (per-request, on the server)
 * registry the hooks read from:
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   // +layout.svelte — on the server this runs per request, so the registry
 *   // is request-scoped; in the browser it is the app-wide implicit registry.
 *   import { AtomHydration } from "@thomasfosterau/effect-svelte";
 *   import { makeAtomRegistry, provideAtomRegistry } from "@thomasfosterau/effect-svelte/AtomHooks";
 *
 *   const registry = provideAtomRegistry(makeAtomRegistry());
 *   AtomHydration.boundary(registry, { encodeInitialAs: "promise" });
 * </script>
 * ```
 *
 * Server: after the render pass, `Hydration.dehydrate(registry, options)` is
 * serialised into the SSR `head` through Svelte's `hydratable("effect-svelte/atoms", …)`.
 * Browser: the same key is read during hydration and `Hydration.hydrate`
 * preloads the values into `registry` before the first atom read, so an
 * `Atom.serializable` atom with `skipInitialRun` keeps its server value
 * instead of re-running its effect.
 */
export const boundary = (
  registry: AtomRegistry,
  options: AtomHydrationBoundaryOptions = {},
): void => {
  if (isBrowser()) {
    const payload = hydratable(atomHydrationKey, (): AtomHydrationPayload => []);
    if (payload instanceof Promise) {
      void payload.then((values) => Hydration.hydrate(registry, values));
    } else {
      Hydration.hydrate(registry, payload);
    }
    return;
  }
  void hydratable(
    atomHydrationKey,
    (): AtomHydrationPayload =>
      new Promise((resolve) => {
        // Dehydrate after the render pass: every atom read during SSR has
        // mounted in the request registry by the time this microtask runs, and
        // atoms still pending stream through the promise placeholder.
        queueMicrotask(() => {
          resolve(Hydration.toValues(Hydration.dehydrate(registry, options)));
        });
      }),
  );
};
