/**
 * `effectUi` is a standalone attachment: it reads the ambient runtime itself,
 * keeps the tree across prop changes given a getter, and remounts it when
 * props given by value change.
 */
import * as Array from "effect/Array";
import * as Context from "effect/Context";
import * as Option from "effect/Option";
import { flushSync, mount, unmount } from "svelte";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import UiAttach from "./UiAttach.svelte";
import { text } from "./helpers.js";
import { CounterMessage, watched, type CounterRoot } from "./ui-counter.js";
import { Multiplier } from "./service.js";

const setup = (byValue: boolean) => {
  const target = document.createElement("div");
  document.body.appendChild(target);
  const roots: Array<CounterRoot> = [];
  const props = $state({
    runtime: Context.make(Multiplier, { factor: 7 }),
    start: 1,
    label: "first",
    byValue,
    show: true,
    onRoot: (root: CounterRoot) => roots.push(root),
  });
  const component = mount(UiAttach, { target, props });
  onTestFinished(() => {
    void unmount(component);
    target.remove();
  });
  flushSync();
  return { target, props, roots };
};

/** Clicks the counter through the first root `onRoot` received. */
const sendFirst = (roots: ReadonlyArray<CounterRoot>) =>
  Option.map(Array.head(roots), (root) => root.send(CounterMessage.Clicked()));

const shows = (target: HTMLElement, id: string, value: string) =>
  vi.waitFor(() => expect(text(target, id)).toEqual(Option.some(value)));

beforeEach(() => {
  watched.factor = 0;
  watched.closed = 0;
});

describe("effectUi", () => {
  it("mounts on the ambient runtime and hands the root to onRoot", async () => {
    const { target, roots } = setup(false);
    await shows(target, "count", "1");
    await vi.waitFor(() => expect(watched.factor).toBe(7));
    expect(roots).toHaveLength(1);

    sendFirst(roots);

    await shows(target, "count", "2");
  });

  it("keeps the tree across prop changes given a getter", async () => {
    const { target, props, roots } = setup(false);
    await shows(target, "count", "1");
    sendFirst(roots);
    await shows(target, "count", "2");

    props.label = "second";
    flushSync();

    await shows(target, "label", "second");
    expect(text(target, "count")).toEqual(Option.some("2"));
    expect(roots).toHaveLength(1);
    expect(watched.closed).toBe(0);
  });

  it("remounts the tree when props given by value change", async () => {
    const { target, props, roots } = setup(true);
    await shows(target, "count", "1");
    sendFirst(roots);
    await shows(target, "count", "2");

    props.label = "second";
    flushSync();

    await shows(target, "label", "second");
    expect(text(target, "count")).toEqual(Option.some("1"));
    expect(roots).toHaveLength(2);
    await vi.waitFor(() => expect(watched.closed).toBe(1));
  });

  it("closes the tree when the element is detached", async () => {
    const { props } = setup(false);
    await vi.waitFor(() => expect(watched.factor).toBe(7));

    props.show = false;
    flushSync();

    await vi.waitFor(() => expect(watched.closed).toBe(1));
  });
});
