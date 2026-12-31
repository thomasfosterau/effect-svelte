/**
 * The `@effect/atom-react` parity hooks (`useAtomSet` / `useAtomRefresh` /
 * `useAtomMount` / `useAtomSubscribe` / `useAtomInitialValues` / the `AtomRef`
 * hooks / `useAtomPromise` / `ScopedAtom`), each against a real mounted
 * component so the Svelte subscription lifecycle is exercised, not just the
 * registry calls.
 */
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import * as AtomRef from "effect/reactivity/AtomRef";
import { it } from "@effect/vitest";
import { afterEach, assert, describe, expect } from "vite-plus/test";
import { makeAtomRegistry } from "../../src/AtomHooks.svelte.js";
import ParityAtomRefProbe from "./ParityAtomRefProbe.svelte";
import ParityInitialValuesProbe from "./ParityInitialValuesProbe.svelte";
import ParityMountProbe from "./ParityMountProbe.svelte";
import ParityPromiseProbe from "./ParityPromiseProbe.svelte";
import ParityRefreshProbe from "./ParityRefreshProbe.svelte";
import ParityScopedChild from "./ParityScopedChild.svelte";
import ParityScopedParent from "./ParityScopedParent.svelte";
import ParitySetPromiseProbe from "./ParitySetPromiseProbe.svelte";
import ParitySetValueProbe from "./ParitySetValueProbe.svelte";
import ParitySubscribeProbe from "./ParitySubscribeProbe.svelte";
import { flush, makeMounter, text } from "./helpers.js";

const mounter = makeMounter();
afterEach(mounter.cleanup);

const click = (target: HTMLElement, id: string): void => {
  const button = target.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  assert(button !== null);
  button.click();
};

/** An effect atom that reports how many times it has run. */
const countingAtom = () => {
  let runs = 0;
  return {
    atom: Atom.make(Effect.sync(() => ++runs)),
    runs: () => runs,
  };
};

describe("useAtomSet", () => {
  it("writes a value and an updater in value mode", async () => {
    const registry = makeAtomRegistry();
    const atom = Atom.make(0);
    const target = mounter.mount(ParitySetValueProbe, { atom, registry });

    click(target, "set-five");
    await expect.poll(() => text(target, "value")).toEqual(Option.some("5"));

    click(target, "bump");
    await expect.poll(() => text(target, "value")).toEqual(Option.some("6"));
  });

  it("promise mode resolves with the settled success of an Atom.fn write", async () => {
    const registry = makeAtomRegistry();
    const fn = Atom.fn((input: string) => Effect.sync(() => `saved-${input}`));
    const target = mounter.mount(ParitySetPromiseProbe, { fn, registry });

    click(target, "save-promise");
    await expect.poll(() => text(target, "promise-outcome")).toEqual(Option.some("ok-saved-p"));
  });

  it("promiseExit mode resolves with the full Exit of an Atom.fn write", async () => {
    const registry = makeAtomRegistry();
    const fn = Atom.fn((input: string) => Effect.sync(() => `saved-${input}`));
    const target = mounter.mount(ParitySetPromiseProbe, { fn, registry });

    click(target, "save-exit");
    await expect.poll(() => text(target, "exit-outcome")).toEqual(Option.some("ok-saved-e"));
  });
});

describe("useAtomMount / useAtomRefresh", () => {
  it("mounts the atom for the component lifetime without reading it", async () => {
    const registry = makeAtomRegistry();
    const { atom, runs } = countingAtom();
    mounter.mount(ParityMountProbe, { atom, registry });
    await flush();

    expect(runs()).toBe(1);
  });

  it("refresh re-runs a mounted atom", async () => {
    const registry = makeAtomRegistry();
    const { atom, runs } = countingAtom();
    const target = mounter.mount(ParityRefreshProbe, { atom, registry });
    await flush();
    expect(runs()).toBe(1);

    click(target, "refresh");
    await expect.poll(() => runs()).toEqual(2);
  });
});

describe("useAtomSubscribe", () => {
  it("calls the subscriber on change, and immediately with immediate: true", async () => {
    const registry = makeAtomRegistry();
    const atom = Atom.make(0);
    const seen: Array<number> = [];
    const target = mounter.mount(ParitySubscribeProbe, {
      atom,
      onValue: (count: number) => seen.push(count),
      immediate: true,
      registry,
    });
    await flush();

    expect(seen).toEqual([0]);

    click(target, "set");
    await expect.poll(() => seen).toEqual([0, 42]);
  });

  it("does not call the subscriber immediately without the option", async () => {
    const registry = makeAtomRegistry();
    const atom = Atom.make(0);
    const seen: Array<number> = [];
    const target = mounter.mount(ParitySubscribeProbe, {
      atom,
      onValue: (count: number) => seen.push(count),
      immediate: false,
      registry,
    });
    await flush();

    expect(seen).toEqual([]);

    click(target, "set");
    await expect.poll(() => seen).toEqual([42]);
  });
});

describe("useAtomInitialValues", () => {
  it("seeds the atom once: later calls for the same atom are ignored", async () => {
    const registry = makeAtomRegistry();
    const atom = Atom.make("unset");
    const target = mounter.mount(ParityInitialValuesProbe, {
      atom,
      first: "seeded",
      second: "ignored",
      registry,
    });

    await expect.poll(() => text(target, "seeded")).toEqual(Option.some("seeded"));
  });
});

describe("AtomRef hooks", () => {
  it("reads and writes a ref and its props reactively", async () => {
    const ref = AtomRef.make({ title: "hello", count: 0 });
    const target = mounter.mount(ParityAtomRefProbe, { ref });

    await expect.poll(() => text(target, "title-text")).toEqual(Option.some("hello"));
    expect(text(target, "count-text")).toEqual(Option.some("0"));

    click(target, "bump");
    await expect.poll(() => text(target, "count-text")).toEqual(Option.some("1"));

    const input = target.querySelector<HTMLInputElement>('[data-testid="title-input"]');
    assert(input !== null);
    input.value = "edited";
    input.dispatchEvent(new Event("input"));
    await expect.poll(() => text(target, "title-text")).toEqual(Option.some("edited"));
  });
});

describe("useAtomPromise", () => {
  it("renders a settled atom without a pending flash", async () => {
    const atom = Atom.make(Effect.sync(() => "ready"));
    const target = mounter.mount(ParityPromiseProbe, { atom });

    await expect.poll(() => text(target, "post")).toEqual(Option.some("ready"));
  });

  it.effect("suspends while pending, then resolves", () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>();
      const atom = Atom.make(Deferred.await(gate).pipe(Effect.as("late")));
      const target = mounter.mount(ParityPromiseProbe, { atom });
      yield* Effect.tryPromise(() => flush());

      expect(text(target, "post")).toEqual(Option.some("loading"));

      yield* Deferred.succeed(gate, undefined);
      yield* Effect.tryPromise(async () => {
        await expect.poll(() => text(target, "post")).toEqual(Option.some("late"));
      });
    }),
  );
});

describe("ScopedAtom", () => {
  it("gives each providing subtree its own instance", async () => {
    const first = mounter.mount(ParityScopedParent, { start: 1 });
    const second = mounter.mount(ParityScopedParent, { start: 2 });

    await expect.poll(() => text(first, "scoped")).toEqual(Option.some("1"));
    await expect.poll(() => text(second, "scoped")).toEqual(Option.some("2"));

    click(first, "inc");
    await expect.poll(() => text(first, "scoped")).toEqual(Option.some("2"));
    expect(text(second, "scoped")).toEqual(Option.some("2"));

    click(second, "inc");
    await expect.poll(() => text(second, "scoped")).toEqual(Option.some("3"));
    expect(text(first, "scoped")).toEqual(Option.some("2"));
  });

  it("use() outside provide() throws ScopedAtomUnavailable", async () => {
    const { Atom: atom } = await import("effect/reactivity");
    const ScopedAtom = await import("../../src/ScopedAtom.js");
    const Counter = ScopedAtom.make((start: number) => atom.make(start));

    expect(() => mounter.mount(ParityScopedChild, { counter: Counter })).toThrow(
      /no ancestor provide/,
    );
  });
});
