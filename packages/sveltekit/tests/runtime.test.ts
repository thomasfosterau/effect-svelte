import { describe, expect, it, vi } from "vite-plus/test";
import * as Effect from "effect/Effect";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as HttpClient from "effect/http/HttpClient";
import { runWithSvelteKitRuntime, SvelteKitRequestEvent } from "../src/SvelteKitRuntime.js";
import { mockEvent } from "./fixtures/request-event.js";

vi.mock("effect/ManagedRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("effect/ManagedRuntime")>();
  return { ...actual, make: vi.fn<typeof actual.make>(actual.make) };
});

describe("runWithSvelteKitRuntime", () => {
  it("provides request services without allocating a ManagedRuntime", async () => {
    const make = vi.mocked(ManagedRuntime.make);
    make.mockClear();

    const result = await runWithSvelteKitRuntime(
      mockEvent(),
      Effect.gen(function* () {
        const event = yield* SvelteKitRequestEvent;
        const client = yield* HttpClient.HttpClient;

        return { url: event.url.toString(), hasClient: client !== undefined };
      }),
    );

    expect(result).toEqual({ url: "http://localhost/", hasClient: true });
    expect(make).not.toHaveBeenCalled();
  });
});
