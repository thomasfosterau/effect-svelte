import { describe, expect, it } from "vite-plus/test";
import type { NavigationEvent } from "@sveltejs/kit";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import { handleError, init } from "../src/client/Hooks.js";
import { EffectCauseError } from "../src/internal/error.js";
import { ForeignError } from "./fixtures/foreign-error.js";

const navigationEvent = (pathname = "/"): NavigationEvent => ({
  url: new URL(`http://localhost${pathname}`),
  params: {},
  route: { id: null },
});

describe("client Hooks.handleError", () => {
  it("runs an effect and returns the App.Error shape", async () => {
    const hook = handleError(({ error, event }) =>
      Effect.succeed({
        message: `${Predicate.isError(error) ? error.message : String(error)} @ ${event.url.pathname}`,
      }),
    );
    const result = await hook({
      kind: "unknown",
      error: new ForeignError("boom"),
      event: navigationEvent("/items"),
    });
    expect(result).toEqual({ message: "boom @ /items" });
  });

  it("allows returning nothing (void)", async () => {
    const hook = handleError(() => Effect.void);
    const result = await hook({
      kind: "unknown",
      error: new ForeignError("boom"),
      event: navigationEvent(),
    });
    expect(result).toBeUndefined();
  });

  it("throws when the effect fails", async () => {
    const hook = handleError(() => Effect.fail("nope"));
    await expect(
      hook({
        kind: "unknown",
        error: new ForeignError("boom"),
        event: navigationEvent(),
      }),
    ).rejects.toThrow(EffectCauseError);
  });
});

describe("client Hooks.init", () => {
  it("runs the effect once", async () => {
    let started = 0;
    const hook = init(
      Effect.sync(() => {
        started++;
      }),
    );
    await hook();
    expect(started).toBe(1);
  });

  it("throws when the init effect fails", async () => {
    const hook = init(Effect.fail("startup failed"));
    await expect(hook()).rejects.toThrow(EffectCauseError);
  });
});
