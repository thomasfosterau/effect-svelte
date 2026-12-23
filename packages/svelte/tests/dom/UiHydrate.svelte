<script lang="ts">
  import { untrack } from "svelte";
  import type { RuntimeLike } from "../../src/internal/run.js";
  import { useEffectUiHydrate, type ServerRendered } from "../../src/EffectUi.svelte.js";
  import { Counter } from "./ui-counter.js";
  import type { Multiplier } from "./service.js";

  let {
    runtime,
    rendered,
    start,
    label,
  }: {
    runtime: RuntimeLike<Multiplier>;
    rendered: ServerRendered;
    start: number;
    label: string;
  } = $props();

  const app = useEffectUiHydrate(
    Counter,
    () => rendered,
    () => ({ start, label }),
    { runtime: untrack(() => runtime) },
  );
</script>

<span data-testid="tag">{app.current._tag}</span>
{@render app.view()}
