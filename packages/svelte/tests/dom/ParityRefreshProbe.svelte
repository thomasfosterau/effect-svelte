<script lang="ts">
  import type { Atom } from "effect/reactivity";
  import {
    provideAtomRegistry,
    useAtomRefresh,
    type AtomRegistry,
  } from "../../src/AtomHooks.svelte.js";

  let { atom, registry }: { atom: Atom.Atom<unknown>; registry: AtomRegistry } = $props();

  // svelte-ignore state_referenced_locally
  provideAtomRegistry(registry);
  // svelte-ignore state_referenced_locally
  const refresh = useAtomRefresh(atom);
</script>

<button data-testid="refresh" onclick={() => refresh()}>refresh</button>
