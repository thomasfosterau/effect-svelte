/**
 * The Svelte ↔ atom bridge (`useAtomResult` / `useAtom` / `invalidateAtomKeys`). Three properties
 * matter, and none is visible in a type:
 *
 * 1. **A read subscribes**, so the value re-renders when the registry
 *    re-evaluates the atom — not only on the first read.
 * 2. **`invalidateAtomKeys` reaches the same `Reactivity` instance the query
 *    atoms register against**, and only the atoms registered against the given
 *    keys. Build the reactivity service through a different memo map and every
 *    call still type-checks, still runs, and silently refreshes nothing.
 * 3. **The hook follows its thunk.** A query atom is identified by its request,
 *    so a paged view names a different atom per window.
 */
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import { Atom } from "effect/reactivity";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { tick } from "svelte";
import { it } from "@effect/vitest";
import { afterEach, assert, describe, expect } from "vite-plus/test";
import {
  getAtomRegistry,
  invalidateAtomKeys,
  makeAtomRegistry,
} from "../../src/AtomHooks.svelte.js";
import AtomProbe from "./AtomProbe.svelte";
import WritableAtomProbe from "./WritableAtomProbe.svelte";
import { flush, makeMounter, text } from "./helpers.js";

const mounter = makeMounter();
afterEach(mounter.cleanup);

/**
 * An atom that reports how many times it has been evaluated, refreshed by `keys`
 * — the same `withReactivity` wrapper `AtomHttpApi.query` applies to a request
 * given `reactivityKeys`.
 */
const countingAtom = (keys: ReadonlyArray<unknown>) => {
  let runs = 0;
  return Atom.withReactivity(keys)(Atom.make(Effect.sync(() => `run-${++runs}`)));
};

/** The atoms an `AtomProbe` reads. */
type ProbeAtom = Atom.Atom<AsyncResult.AsyncResult<string>>;

/** `select` for a probe that always reads one fixed atom. */
const fixed = (atom: ProbeAtom) => () => atom;

describe("useAtomResult", () => {
  it("renders the atom's settled value", async () => {
    const target = mounter.mount(AtomProbe, { select: fixed(countingAtom(["render"])) });

    await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("run-1"));
  });

  it.effect("renders loading until an async atom settles", () =>
    Effect.gen(function* () {
      // The atom settles only when the test opens the gate, so "loading" is
      // asserted while it is certainly still pending, however slow the runner.
      const gate = yield* Deferred.make<void>();
      const atom = Atom.make(Deferred.await(gate).pipe(Effect.as("late")));
      const target = mounter.mount(AtomProbe, { select: fixed(atom) });
      yield* Effect.tryPromise(() => flush());

      expect(text(target, "atom-state")).toEqual(Option.some("loading"));

      yield* Deferred.succeed(gate, undefined);
      yield* Effect.tryPromise(async () => {
        await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("late"));
      });
    }),
  );

  it("re-reads when invalidateAtomKeys invalidates the atom's keys", async () => {
    const target = mounter.mount(AtomProbe, {
      select: fixed(countingAtom(["invalidate"])),
    });
    await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("run-1"));

    invalidateAtomKeys(["invalidate"]);

    await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("run-2"));
  });

  it("leaves an atom registered against other keys alone", async () => {
    const scoped = mounter.mount(AtomProbe, { select: fixed(countingAtom(["scoped"])) });
    const sentinel = mounter.mount(AtomProbe, {
      select: fixed(countingAtom(["some-other-family"])),
    });
    await expect.poll(() => text(scoped, "atom-state")).toEqual(Option.some("run-1"));
    await expect.poll(() => text(sentinel, "atom-state")).toEqual(Option.some("run-1"));

    invalidateAtomKeys(["some-other-family"]);

    // The sentinel IS in the invalidated family: once its refresh has landed, an
    // errant refresh of the scoped atom would have landed too — no wall-clock
    // margin needed for the negative assertion.
    await expect.poll(() => text(sentinel, "atom-state")).toEqual(Option.some("run-2"));
    expect(text(scoped, "atom-state")).toEqual(Option.some("run-1"));
  });

  it("invalidates through an explicitly provided registry", async () => {
    const registry = makeAtomRegistry();
    const target = mounter.mount(AtomProbe, {
      select: fixed(countingAtom(["explicit"])),
      registry,
    });
    await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("run-1"));

    invalidateAtomKeys(["explicit"], registry);

    await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("run-2"));
    registry.dispose();
  });

  it("makes a provided registry the default for invalidateAtomKeys", async () => {
    const registry = makeAtomRegistry({ defaultIdleTTL: 1_000 });
    const target = mounter.mount(WritableAtomProbe, {
      atom: Atom.make(0),
      derived: countingAtom(["provided"]).pipe(
        Atom.map((result) => (AsyncResult.isSuccess(result) ? result.value : "loading")),
      ),
      registry,
    });
    await expect.poll(() => text(target, "label")).toEqual(Option.some("run-1"));

    invalidateAtomKeys(["provided"]);

    await expect.poll(() => text(target, "label")).toEqual(Option.some("run-2"));
    expect(getAtomRegistry()).toBe(registry);
  });

  it("follows the thunk to a new atom when the key changes", async () => {
    const atoms = {
      first: Atom.make(Effect.succeed("first")),
      second: Atom.make(Effect.succeed("second")),
    } satisfies Record<string, ProbeAtom>;
    let key = $state("first");
    const target = mounter.mount(AtomProbe, {
      select: (value: string) => {
        const atom = Option.getOrUndefined(Record.get<string, ProbeAtom>(atoms, value));
        assert.isDefined(atom);
        return atom;
      },
      get key() {
        return key;
      },
    });
    await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("first"));

    key = "second";
    await tick();

    await expect.poll(() => text(target, "atom-state")).toEqual(Option.some("second"));
  });
});

describe("useAtom", () => {
  it("reads and writes a writable atom, and re-renders its dependants", async () => {
    const registry = makeAtomRegistry();
    const count = Atom.make(1);
    const label = Atom.make((get) => `count is ${get(count)}`);
    const target = mounter.mount(WritableAtomProbe, { atom: count, derived: label, registry });
    await flush();
    expect(text(target, "increment")).toEqual(Option.some("1"));
    expect(text(target, "label")).toEqual(Option.some("count is 1"));

    const increment = target.querySelector<HTMLButtonElement>('[data-testid="increment"]');
    assert(increment !== null);
    increment.click();

    await expect.poll(() => text(target, "increment")).toEqual(Option.some("2"));
    expect(text(target, "label")).toEqual(Option.some("count is 2"));
    expect(registry.get(count)).toBe(2);
    registry.dispose();
  });

  it("reflects writes made through the registry from outside the component", async () => {
    const registry = makeAtomRegistry();
    const count = Atom.make(10);
    const target = mounter.mount(WritableAtomProbe, {
      atom: count,
      derived: Atom.make("static"),
      registry,
    });
    await flush();

    registry.set(count, 42);

    await expect.poll(() => text(target, "increment")).toEqual(Option.some("42"));
    registry.dispose();
  });
});
