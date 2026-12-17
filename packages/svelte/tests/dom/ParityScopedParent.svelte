<script lang="ts">
  import { Atom } from "effect/reactivity";
  import { ScopedAtom } from "../../src/atom.svelte.js";
  import ParityScopedChild from "./ParityScopedChild.svelte";

  const Counter = ScopedAtom.make((start: number) => Atom.make(start));

  let { start }: { start: number } = $props();

  // svelte-ignore state_referenced_locally
  Counter.provide(start);
</script>

<ParityScopedChild counter={Counter} />
