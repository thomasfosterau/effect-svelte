<script lang="ts">
  import { AtomRef } from "effect/reactivity";
  import { useAtomRef, useAtomRefProp, useAtomRefPropValue } from "../../src/AtomHooks.svelte.js";

  interface Doc {
    title: string;
    count: number;
  }

  let { ref }: { ref: AtomRef.AtomRef<Doc> } = $props();

  // svelte-ignore state_referenced_locally
  const doc = useAtomRef(ref);
  // svelte-ignore state_referenced_locally
  const title = useAtomRefProp(ref, "title");
  // svelte-ignore state_referenced_locally
  const count = useAtomRefPropValue(ref, "count");
</script>

<input data-testid="title-input" bind:value={title.current} />
<button
  data-testid="bump"
  onclick={() => doc.set({ title: title.current, count: count.current + 1 })}
>
  bump
</button>
<p data-testid="title-text">{title.current}</p>
<p data-testid="count-text">{count.current}</p>
