import { assert, describe, expect, it } from "vite-plus/test";
import { render } from "svelte/server";
import { AsyncResult, Atom, Hydration } from "effect/reactivity";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { makeAtomRegistry } from "../../src/AtomHooks.svelte.js";
import AtomHydrationSsr from "./AtomHydrationSsr.svelte";

describe("atom SSR hydration", () => {
  it("renders a serializable atom's success value in the SSR HTML", async () => {
    const out = await render(AtomHydrationSsr, { props: { value: "ada" } });

    expect(out.body).toContain("user:ada");
    expect(out.body).toContain("setting:setting-ada");
  });

  it("keeps initial(true) on the server for non-serializable atoms", async () => {
    const out = await render(AtomHydrationSsr, { props: { value: "ada" } });

    expect(out.body).toContain("plain:loading");
  });

  it("dehydrates the registry under the prefixed effect-svelte/ key", async () => {
    const out = await render(AtomHydrationSsr, { props: { value: "ada" } });

    expect(out.head).toContain("effect-svelte/atoms");
    // The serializable atom's encoded success value is in the payload.
    expect(out.head).toContain("ada");
  });

  it('streams a pending atom with encodeInitialAs: "promise" and resolves it without a refetch', async () => {
    const out = await render(AtomHydrationSsr, {
      props: { value: "ada", delayMs: 5, encodeInitialAs: "promise" },
    });

    // Still pending at the end of render, so the body renders the loading state…
    expect(out.body).toContain("pending:loading");
    // …while the streamed promise resolves into the head payload.
    expect(out.head).toContain("ada-pending");
  });

  it("never shares a registry between two concurrent SSR requests", async () => {
    const [first, second] = await Promise.all([
      render(AtomHydrationSsr, { props: { value: "ada" } }),
      render(AtomHydrationSsr, { props: { value: "grace" } }),
    ]);

    expect(first.body).toContain("user:ada");
    expect(first.body).not.toContain("user:grace");
    expect(second.body).toContain("user:grace");
    expect(second.body).not.toContain("user:ada");
  });

  it("hydrate keeps a skipInitialRun atom's value instead of re-running its effect", () => {
    let evaluations = 0;
    const atom = Atom.make(
      Effect.sync(() => {
        evaluations += 1;
        return "server-value";
      }),
    ).pipe(
      Atom.serializable({
        key: "test/skip-initial-run",
        schema: AsyncResult.Schema({ success: Schema.String, error: Schema.Never }),
        skipInitialRun: true,
      }),
    );

    const server = makeAtomRegistry();
    const rendered = server.get(atom);
    expect(AsyncResult.isSuccess(rendered)).toBe(true);
    expect(evaluations).toBe(1);

    // The exact payload shape AtomHydration.boundary serialises.
    const payload = Hydration.toValues(Hydration.dehydrate(server));

    const browser = makeAtomRegistry();
    Hydration.hydrate(browser, payload);
    const hydrated = browser.get(atom);

    expect(AsyncResult.isSuccess(hydrated)).toBe(true);
    assert(AsyncResult.isSuccess(hydrated));
    expect(hydrated.value).toBe("server-value");
    expect(evaluations).toBe(1);
  });
});
