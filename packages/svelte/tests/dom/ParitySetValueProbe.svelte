<script lang="ts">
  import type { Atom } from "effect/reactivity";
  import {
    provideAtomRegistry,
    useAtom,
    useAtomSet,
    type AtomRegistry,
  } from "../../src/AtomHooks.svelte.js";

  let { atom, registry }: { atom: Atom.Writable<number>; registry: AtomRegistry } = $props();

  // svelte-ignore state_referenced_locally
  provideAtomRegistry(registry);
  // svelte-ignore state_referenced_locally
  const set = useAtomSet(atom);
  const count = useAtom(() => atom);
</script>

<button data-testid="set-five" onclick={() => set(5)}>set5</button>
<button data-testid="bump" onclick={() => set((n) => n + 1)}>bump</button>
<p data-testid="value">{count.current}</p>
