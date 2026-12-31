/** Atoms owned by a component subtree, provided through Svelte context. */

import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type * as Atom from "effect/reactivity/Atom";
import { getContext, setContext } from "svelte";

/**
 * Raised when a {@link ScopedAtom}'s `use()` runs outside its `provide()`.
 */
export class ScopedAtomUnavailable extends Schema.TaggedError<ScopedAtomUnavailable>()(
  "ScopedAtomUnavailable",
  { message: Schema.String },
) {}

/**
 * An atom instance owned by a component subtree, provided through Svelte context
 * — `@effect/atom-react`'s `ScopedAtom` translated to `provide` / `use` (there
 * is no Provider component in Svelte; call `provide` in the subtree's root
 * component and `use` in any descendant).
 */
export interface ScopedAtom<A extends Atom.Atom<any>, Input = never> {
  /** The atom instance of the nearest ancestor's `provide`. During component init. */
  readonly use: () => A;
  /** Create the atom and provide it to this component's subtree. During component init. */
  readonly provide: [Input] extends [never] ? () => A : (input: Input) => A;
}

/**
 * Create a scoped atom: one instance per providing component subtree.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { ScopedAtom } from "@thomasfosterau/effect-svelte";
 *   import { Atom } from "effect/reactivity";
 *
 *   const Counter = ScopedAtom.make(() => Atom.make(0));
 *   Counter.provide(); // in the subtree's root component
 * </script>
 * ```
 */
export const make = <A extends Atom.Atom<any>, Input = never>(
  transform: (input: Input) => A,
): ScopedAtom<A, Input> => {
  const key = Symbol("@thomasfosterau/effect-svelte/scoped-atom");
  const provide = (input?: Input): A => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion, effect/casting-awareness, effect/require-safety-comment-for-type-assertion -- SAFETY: with `Input = never` the factory is a zero-arg lambda (assignable to `(input: never) => A`) and ignores the argument; otherwise `provide` requires the input
    const atom = Predicate.isUndefined(input) ? (transform as () => A)() : transform(input);
    setContext(key, atom);
    return atom;
  };
  return {
    use: () => {
      const attempt = Result.try(() => getContext<A>(key));
      if (Result.isFailure(attempt)) throw attempt.failure;
      // `getContext` returns `undefined` for a key no ancestor set.
      if (Predicate.isUndefined(attempt.success)) {
        throw new ScopedAtomUnavailable({
          message:
            "effect-svelte: ScopedAtom.use() called with no ancestor provide() — call provide() in the subtree's root component",
        });
      }
      return attempt.success;
    },
    provide,
  };
};
