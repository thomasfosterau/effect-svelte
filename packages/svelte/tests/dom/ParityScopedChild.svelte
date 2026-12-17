<script lang="ts">
  import type { Atom } from "effect/reactivity";
  import { useAtom, type ScopedAtom } from "../../src/atom.svelte.js";

  let { counter }: { counter: ScopedAtom<Atom.Writable<number>, number> } = $props();

  // svelte-ignore state_referenced_locally
  const atom = counter.use();
  const count = useAtom(() => atom);
</script>

<p data-testid="scoped">{count.current}</p>
<button data-testid="inc" onclick={() => count.set(count.current + 1)}>+</button>
