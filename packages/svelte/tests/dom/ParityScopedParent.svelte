<script lang="ts">
  import { Atom } from "effect/reactivity";
  import * as ScopedAtom from "../../src/ScopedAtom.js";
  import ParityScopedChild from "./ParityScopedChild.svelte";

  const Counter = ScopedAtom.make((start: number) => Atom.make(start));

  let { start }: { start: number } = $props();

  // svelte-ignore state_referenced_locally
  Counter.provide(start);
</script>

<ParityScopedChild counter={Counter} />
