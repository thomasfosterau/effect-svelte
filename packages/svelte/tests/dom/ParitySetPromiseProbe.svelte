<script lang="ts">
  import { Atom, type AsyncResult } from "effect/reactivity";
  import * as Exit from "effect/Exit";
  import {
    provideAtomRegistry,
    useAtomSet,
    type AtomRegistry,
  } from "../../src/AtomHooks.svelte.js";

  type SaveFn = Atom.Writable<AsyncResult.AsyncResult<string, never>, string>;

  let { fn, registry }: { fn: SaveFn; registry: AtomRegistry } = $props();

  // svelte-ignore state_referenced_locally
  provideAtomRegistry(registry);
  // svelte-ignore state_referenced_locally
  const savePromise = useAtomSet(fn, { mode: "promise" });
  // svelte-ignore state_referenced_locally
  const saveExit = useAtomSet(fn, { mode: "promiseExit" });

  let promiseOutcome = $state("idle");
  let exitOutcome = $state("idle");
</script>

<button
  data-testid="save-promise"
  onclick={async () => {
    try {
      const success = await savePromise("p");
      promiseOutcome = `ok-${success.value}`;
    } catch {
      promiseOutcome = "rejected";
    }
  }}
>
  save-promise
</button>
<button
  data-testid="save-exit"
  onclick={async () => {
    const exit = await saveExit("e");
    exitOutcome = Exit.isSuccess(exit) ? `ok-${exit.value.value}` : "failed";
  }}
>
  save-exit
</button>
<p data-testid="promise-outcome">{promiseOutcome}</p>
<p data-testid="exit-outcome">{exitOutcome}</p>
