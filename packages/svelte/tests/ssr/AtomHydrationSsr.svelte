<script lang="ts">
  import { AsyncResult, Atom } from "effect/reactivity";
  import * as Effect from "effect/Effect";
  import * as Schema from "effect/Schema";
  import {
    // oxlint-disable-next-line effect/no-service-constructor-imports -- a test fixture building its own registry per render
    makeAtomRegistry,
    provideAtomRegistry,
    useAtom,
    useAtomResult,
  } from "../../src/AtomHooks.svelte.js";
  import * as AtomHydration from "../../src/AtomHydration.js";
  import { ForeignError } from "../fixtures/foreign-error.js";

  let {
    value,
    delayMs = 0,
    encodeInitialAs,
  }: {
    value: string;
    delayMs?: number;
    encodeInitialAs?: "ignore" | "promise" | "value-only";
  } = $props();

  // Per-request on the server: Svelte context, never module state.
  // svelte-ignore state_referenced_locally
  const registry = provideAtomRegistry(makeAtomRegistry());
  // svelte-ignore state_referenced_locally
  AtomHydration.boundary(registry, encodeInitialAs === undefined ? {} : { encodeInitialAs });

  const resultSchema = AsyncResult.Schema({ success: Schema.String, error: Schema.Never });

  // svelte-ignore state_referenced_locally
  const userAtom = Atom.make(Effect.sync(() => value)).pipe(
    Atom.serializable({ key: "test/user", schema: resultSchema, skipInitialRun: true }),
  );
  // svelte-ignore state_referenced_locally
  const pendingAtom = Atom.make(
    Effect.tryPromise({
      try: () =>
        new Promise<string>((resolve) => setTimeout(() => resolve(`${value}-pending`), delayMs)),
      catch: () => new ForeignError("pending atom failed"),
    }),
  ).pipe(Atom.serializable({ key: "test/pending", schema: resultSchema }));
  // Not serializable: keeps initial(true) during SSR.
  // svelte-ignore state_referenced_locally
  const plainAtom = Atom.make(Effect.sync(() => "plain"));
  // svelte-ignore state_referenced_locally
  const settingAtom = Atom.make(`setting-${value}`).pipe(
    Atom.serializable({ key: "test/setting", schema: Schema.String }),
  );

  const user = useAtomResult(() => userAtom);
  const pending = useAtomResult(() => pendingAtom);
  const plain = useAtomResult(() => plainAtom);
  const setting = useAtom(() => settingAtom);
</script>

<p>user:{AsyncResult.isSuccess(user.current) ? user.current.value : "loading"}</p>
<p>pending:{AsyncResult.isInitial(pending.current) ? "loading" : "settled"}</p>
<p>plain:{AsyncResult.isInitial(plain.current) ? "loading" : "settled"}</p>
<p>setting:{setting.current}</p>
