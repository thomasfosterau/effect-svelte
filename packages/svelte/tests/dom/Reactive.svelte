<script lang="ts" generics="A">
  import { untrack } from "svelte";
  import type * as Stream from "effect/Stream";
  import type * as SubscriptionRef from "effect/SubscriptionRef";
  import type { RuntimeLike } from "../../src/internal/run.js";
  import { useLiveStream } from "../../src/LiveStream.svelte.js";
  import { useSubscriptionRef } from "../../src/Subscription.svelte.js";

  let {
    runtime,
    cursorRef,
    makeFor,
  }: {
    runtime: RuntimeLike<never>;
    cursorRef: SubscriptionRef.SubscriptionRef<number>;
    makeFor: (cursor: number) => Stream.Stream<A, string, never>;
  } = $props();

  // Read the cursor reactively; changing it re-runs the stream thunk below and
  // so re-subscribes `useLiveStream`.
  // Mount-once fixture: `cursorRef` / `runtime` are read for their initial
  // value only (the cursor changes through the ref, not the prop).
  const cursor = useSubscriptionRef(
    untrack(() => cursorRef),
    { runtime: untrack(() => runtime) },
  );
  const live = useLiveStream<A, string, never>(() => makeFor(cursor.current), {
    runtime: untrack(() => runtime),
  });
</script>

<span data-testid="waiting">{String(live.current.waiting)}</span>
<svelte:boundary>
  {#snippet pending()}
    <span data-testid="status">pending</span>
  {/snippet}
  <span data-testid="value">value:{JSON.stringify(await live.promise)}</span>
</svelte:boundary>
