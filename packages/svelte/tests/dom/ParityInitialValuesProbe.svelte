<script lang="ts">
  import type { Atom } from "effect/reactivity";
  import {
    provideAtomRegistry,
    useAtom,
    useAtomInitialValues,
    type AtomRegistry,
  } from "../../src/AtomHooks.svelte.js";

  let {
    atom,
    first,
    second,
    registry,
  }: {
    atom: Atom.Writable<string>;
    first: string;
    second: string;
    registry: AtomRegistry;
  } = $props();

  // svelte-ignore state_referenced_locally
  provideAtomRegistry(registry);
  // svelte-ignore state_referenced_locally
  useAtomInitialValues([[atom, first]]);
  // Already initialized by the call above: this one is ignored.
  // svelte-ignore state_referenced_locally
  useAtomInitialValues([[atom, second]]);
  const seeded = useAtom(() => atom);
</script>

<p data-testid="seeded">{seeded.current}</p>
