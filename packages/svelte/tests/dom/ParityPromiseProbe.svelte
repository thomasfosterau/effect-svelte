<script lang="ts">
  import { AsyncResult, type Atom } from "effect/reactivity";
  import { useAtomPromise } from "../../src/AtomHooks.svelte.js";

  let { atom }: { atom: Atom.Atom<AsyncResult.AsyncResult<string>> } = $props();

  const post = useAtomPromise(() => atom);
</script>

<svelte:boundary>
  <p data-testid="post">{await post.promise}</p>
  {#snippet pending()}<p data-testid="post">loading</p>{/snippet}
</svelte:boundary>
