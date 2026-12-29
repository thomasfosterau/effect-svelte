<!--
  Minimal harness for `useQuery` / `useInfiniteQuery`: `use` calls the hook
  during component initialisation, the result renders as text, and the handle
  is exposed to the test so it can call `refetch` / `invalidate` /
  `fetchNextPage`.
-->
<script lang="ts" generics="A, E, H extends { readonly current: AsyncResult.AsyncResult<A, E> }">
  import * as AsyncResult from "effect/reactivity/AsyncResult";

  interface Props {
    use: () => H;
    // oxlint-disable-next-line effect/no-unknown-parameters -- the handle type is the caller's generic
    expose?: (handle: unknown) => void;
  }

  let { use, expose }: Props = $props();

  // svelte-ignore state_referenced_locally
  const handle = use();

  $effect(() => {
    expose?.(handle);
  });
</script>

<span data-testid="tag">{handle.current._tag}</span>
<span data-testid="waiting">{String(handle.current.waiting)}</span>
<span data-testid="value">
  {AsyncResult.isSuccess(handle.current) ? JSON.stringify(handle.current.value) : ""}
</span>
