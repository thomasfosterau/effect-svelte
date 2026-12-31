import type { RemoteResource } from "$app/server";
import { assert, describe, expect, it } from "vite-plus/test";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRemoteQuery } from "../../src/client/RemoteQuery.svelte.js";
import { reactiveBox } from "./fixtures/reactive-box.svelte.js";

// Minimal stand-ins for SvelteKit's reactive RemoteResource shape.

/** A resource whose value has arrived (`loading` while it refreshes). */
const readyResource = <T>(current: T, loading: boolean): RemoteResource<T> =>
  Object.assign(Promise.resolve(current), {
    error: undefined,
    loading,
    current,
    ready: true as const,
  });

/** A resource still waiting for its first value, optionally with an error. */
const pendingResource = <T>(loading: boolean, error?: App.Error): RemoteResource<T> =>
  Object.assign(new Promise<T>(() => {}), {
    error,
    loading,
    current: undefined,
    ready: false as const,
  });

describe("useRemoteQuery", () => {
  it("maps a ready resource to a Success", () => {
    const remoteQuery = useRemoteQuery<number>(readyResource(42, false));
    const current = remoteQuery.current;
    assert(AsyncResult.isSuccess(current), "expected a Success");
    expect(current.value).toBe(42);
    expect(current.waiting).toBe(false);
  });

  it("maps a not-yet-ready resource to a waiting Initial", () => {
    const remoteQuery = useRemoteQuery<number>(pendingResource(true));
    expect(AsyncResult.isInitial(remoteQuery.current)).toBe(true);
    expect(remoteQuery.current.waiting).toBe(true);
  });

  it("surfaces an error as a Failure, carrying the loading flag as waiting", () => {
    const remoteQuery = useRemoteQuery<number>(
      pendingResource(true, { status: 500, message: "boom" }),
    );
    expect(AsyncResult.isFailure(remoteQuery.current)).toBe(true);
    expect(remoteQuery.current.waiting).toBe(true);
  });

  it("keeps a refreshing success as a waiting Success (stale-while-revalidate)", () => {
    const remoteQuery = useRemoteQuery<number>(readyResource(7, true));
    const current = remoteQuery.current;
    assert(AsyncResult.isSuccess(current), "expected a Success");
    expect(current.value).toBe(7);
    expect(current.waiting).toBe(true);
  });

  it("follows the resource a thunk names as the state it reads changes", () => {
    const id = reactiveBox(1);
    const named: Array<number> = [];
    const remoteQuery = useRemoteQuery(() => {
      named.push(id.value);
      return readyResource(id.value * 10, false);
    });

    const first = remoteQuery.current;
    assert(AsyncResult.isSuccess(first), "expected a Success");
    expect(first.value).toBe(10);
    // Reading again without a change reuses the derived resource.
    expect(AsyncResult.isSuccess(remoteQuery.current)).toBe(true);
    expect(named).toEqual([1]);

    id.value = 2;
    const second = remoteQuery.current;
    assert(AsyncResult.isSuccess(second), "expected a Success");
    expect(second.value).toBe(20);
    expect(named).toEqual([1, 2]);
  });
});
