<script lang="ts">
  import type { Atom } from "effect/reactivity";
  import {
    provideAtomRegistry,
    useAtomMount,
    type AtomRegistry,
  } from "../../src/AtomHooks.svelte.js";

  let { atom, registry }: { atom: Atom.Atom<unknown>; registry: AtomRegistry } = $props();

  // svelte-ignore state_referenced_locally
  provideAtomRegistry(registry);
  // svelte-ignore state_referenced_locally
  useAtomMount(atom);
</script>

<p data-testid="mounted">mounted</p>
