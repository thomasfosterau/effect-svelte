/**
 * `useEffectUi` mounts an `effect/ui` tree into the element it is attached to,
 * runs it on the Svelte runtime, hands prop changes to the live root and
 * closes the tree when the element goes or the component is destroyed.
 */
import * as Context from "effect/Context";
import * as Option from "effect/Option";
import { flushSync, mount, unmount } from "svelte";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import UiMount from "./UiMount.svelte";
import { text } from "./helpers.js";
import { CounterEvents, CounterMessage, watched, type CounterApp as App } from "./ui-counter.js";
import { Multiplier } from "./service.js";

/** Mounts `UiMount`, unmounting it when the test finishes. */
const setup = () => {
  const target = document.createElement("div");
  document.body.appendChild(target);
  const emitted: Array<typeof CounterEvents.Type> = [];
  const exposed = { app: Option.none<App>() };
  const props = $state({
    runtime: Context.make(Multiplier, { factor: 7 }),
    start: 1,
    label: "first",
    show: true,
    onEmit: (event: typeof CounterEvents.Type) => emitted.push(event),
    expose: (app: App) => {
      exposed.app = Option.some(app);
    },
  });
  const component = mount(UiMount, { target, props });
  let destroyed = false;
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    void unmount(component);
    target.remove();
  };
  onTestFinished(destroy);
  flushSync();
  const send = (message: typeof CounterMessage.Type) =>
    Option.map(exposed.app, (app) => app.send(message));
  return { target, props, emitted, send, destroy };
};

const shows = (target: HTMLElement, id: string, value: string) =>
  vi.waitFor(() => expect(text(target, id)).toEqual(Option.some(value)));

const live = (target: HTMLElement) => shows(target, "tag", "Success");

beforeEach(() => {
  watched.factor = 0;
  watched.closed = 0;
});

describe("useEffectUi", () => {
  it("mounts the tree into the attached element on the Svelte runtime", async () => {
    const { target } = setup();
    await live(target);

    const host = target.querySelector('[data-testid="host"]');
    expect(host?.querySelector('[data-testid="count"]')?.textContent).toBe("1");
    expect(text(target, "label")).toEqual(Option.some("first"));
    await vi.waitFor(() => expect(watched.factor).toBe(7));
  });

  it("hands prop changes to the live root without remounting it", async () => {
    const { target, props } = setup();
    await live(target);
    const button = target.querySelector<HTMLButtonElement>('[data-testid="increment"]');
    button?.click();
    await shows(target, "count", "2");

    props.label = "second";
    flushSync();

    await shows(target, "label", "second");
    // The Model survived: a remount would have reset it to `start`.
    expect(text(target, "count")).toEqual(Option.some("2"));
    expect(target.querySelector('[data-testid="increment"]')).toBe(button);
    expect(watched.closed).toBe(0);
  });

  it("delivers the root's events to onEmit and messages through send", async () => {
    const { target, emitted, send } = setup();
    await live(target);

    send(CounterMessage.Clicked());

    await shows(target, "count", "2");
    expect(emitted).toEqual([CounterEvents.Counted({ count: 2 })]);
  });

  it("closes the tree when the component is destroyed", async () => {
    const { target, destroy } = setup();
    await live(target);
    await vi.waitFor(() => expect(watched.factor).toBe(7));

    destroy();

    await vi.waitFor(() => expect(watched.closed).toBe(1));
  });

  it("closes the tree when the element is detached, and mounts afresh when it returns", async () => {
    const { target, props, send } = setup();
    await live(target);
    await vi.waitFor(() => expect(watched.factor).toBe(7));
    send(CounterMessage.Clicked());
    await shows(target, "count", "2");

    props.show = false;
    flushSync();
    expect(text(target, "tag")).toEqual(Option.some("Initial"));
    await vi.waitFor(() => expect(watched.closed).toBe(1));

    props.show = true;
    flushSync();
    await live(target);
    expect(text(target, "count")).toEqual(Option.some("1"));
  });

  it("ignores send while no root is live", async () => {
    const { target, props, send } = setup();
    await live(target);
    props.show = false;
    flushSync();

    expect(() => send(CounterMessage.Clicked())).not.toThrow();
    props.show = true;
    flushSync();
    await live(target);
    expect(text(target, "count")).toEqual(Option.some("1"));
  });
});
