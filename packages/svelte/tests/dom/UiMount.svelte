<script lang="ts">
  import type { RuntimeLike } from "../../src/internal/run.js";
  import { useEffectUi } from "../../src/ui.svelte.js";
  import { Counter, type CounterApp, type CounterEvents } from "./ui-counter.js";
  import type { Multiplier } from "./service.js";

  let {
    runtime,
    start,
    label,
    show = true,
    onEmit,
    expose,
  }: {
    runtime: RuntimeLike<Multiplier>;
    start: number;
    label: string;
    show?: boolean;
    onEmit: (event: typeof CounterEvents.Type) => void;
    expose: (app: CounterApp) => void;
  } = $props();

  const app = useEffectUi(Counter, () => ({ start, label }), {
    runtime,
    onEmit,
  });
  expose(app);
</script>

<span data-testid="tag">{app.current._tag}</span>
{#if show}
  <div data-testid="host" {@attach app.attach}></div>
{/if}
