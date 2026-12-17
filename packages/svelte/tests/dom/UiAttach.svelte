<script lang="ts">
  import { untrack } from "svelte";
  import { provideRuntime } from "../../src/context.svelte.js";
  import type { RuntimeLike } from "../../src/internal/run.js";
  import { effectUi } from "../../src/ui.svelte.js";
  import { Counter, type CounterRoot } from "./ui-counter.js";
  import type { Multiplier } from "./service.js";

  let {
    runtime,
    start,
    label,
    byValue = false,
    show = true,
    onRoot,
  }: {
    runtime: RuntimeLike<Multiplier>;
    start: number;
    label: string;
    byValue?: boolean;
    show?: boolean;
    onRoot: (root: CounterRoot) => void;
  } = $props();

  // The attachment reads the ambient runtime: nothing is passed to it.
  provideRuntime(untrack(() => runtime));
</script>

{#if show}
  {#if byValue}
    <div data-testid="host" {@attach effectUi(Counter, { start, label }, { onRoot })}></div>
  {:else}
    <div data-testid="host" {@attach effectUi(Counter, () => ({ start, label }), { onRoot })}></div>
  {/if}
{/if}
