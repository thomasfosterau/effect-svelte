<script lang="ts">
  import type { Atom } from "effect/reactivity";
  import {
    provideAtomRegistry,
    useAtomSet,
    useAtomSubscribe,
    type AtomRegistry,
  } from "../../src/AtomHooks.svelte.js";

  let {
    atom,
    onValue,
    immediate,
    registry,
  }: {
    atom: Atom.Writable<number>;
    onValue: (value: number) => void;
    immediate: boolean;
    registry: AtomRegistry;
  } = $props();

  // svelte-ignore state_referenced_locally
  provideAtomRegistry(registry);
  // svelte-ignore state_referenced_locally
  useAtomSubscribe(atom, onValue, { immediate });
  // svelte-ignore state_referenced_locally
  const set = useAtomSet(atom);
</script>

<button data-testid="set" onclick={() => set(42)}>set</button>
