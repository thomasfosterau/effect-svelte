import { describe, expect, it } from "vite-plus/test";
import { syncProps } from "../src/internal/ui.js";

interface FakeRoot {
  readonly received: Array<string>;
}

const makeRoot = (): FakeRoot => ({ received: [] });

describe("syncProps", () => {
  it("hands a change made while mounting to the root once it is live", () => {
    const sync = syncProps<string, FakeRoot>("a", (root, props) => root.received.push(props));
    const mountedWith = sync.latest();
    sync.set("b");
    const root = makeRoot();

    sync.attach(root, mountedWith);

    expect(root.received).toEqual(["b"]);
  });

  it("gives a root mounted with the latest props nothing more", () => {
    const sync = syncProps<string, FakeRoot>("a", (root, props) => root.received.push(props));
    const root = makeRoot();

    sync.attach(root, sync.latest());

    expect(root.received).toEqual([]);
  });

  it("hands later changes to the live root, and none after it detaches", () => {
    const sync = syncProps<string, FakeRoot>("a", (root, props) => root.received.push(props));
    const root = makeRoot();
    sync.attach(root, "a");

    sync.set("b");
    sync.detach();
    sync.set("c");

    expect(root.received).toEqual(["b"]);
    expect(sync.latest()).toBe("c");
  });
});
