import { describe, expect, it } from "vite-plus/test";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { EffectCauseRejection, matchRejection } from "../src/QueryPromise.svelte.js";
import { resultToPromise } from "../src/internal/await.js";
import { ForeignError } from "./fixtures/foreign-error.js";

describe("resultToPromise reject modes", () => {
  it("rejects with the typed error by default", async () => {
    const failure = AsyncResult.fail("boom" as const);
    await expect(resultToPromise(failure)).rejects.toBe("boom");
  });

  it("rejects with the squashed cause for a defect by default", async () => {
    const defect = new ForeignError("kaput");
    const failure = AsyncResult.failure(Cause.die(defect));
    await expect(resultToPromise(failure)).rejects.toBe(defect);
  });

  it('rejects with an EffectCauseRejection carrying the Cause when reject is "cause"', async () => {
    const failure = AsyncResult.fail("boom" as const);
    const rejection = await resultToPromise(failure, "cause").then(
      () => {
        throw new ForeignError("expected rejection");
      },
      // oxlint-disable-next-line effect/no-unknown-parameters -- the rejection value is untyped by design
      (error: unknown) => error,
    );
    expect(rejection).toBeInstanceOf(EffectCauseRejection);
    if (!(rejection instanceof EffectCauseRejection))
      throw new ForeignError("expected EffectCauseRejection");
    const cause = rejection.cause;
    expect(Cause.findErrorOption(cause)).toEqual(Option.some("boom"));
    expect(rejection.message).toContain("boom");
  });

  it("resolves with the value and stays pending without one", async () => {
    await expect(resultToPromise(AsyncResult.success(42))).resolves.toBe(42);
    let settled = false;
    void resultToPromise(AsyncResult.initial(true)).then(
      () => (settled = true),
      () => (settled = true),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(settled).toBe(false);
  });
});

describe("matchRejection", () => {
  const cases = {
    onFailure: (error: string) => `failure:${error}` as const,
    // oxlint-disable-next-line effect/no-unknown-parameters -- defects are untyped by design
    onDefect: (defect: unknown) => `defect:${String(defect)}` as const,
    onInterrupt: () => "interrupted" as const,
    // oxlint-disable-next-line effect/no-unknown-parameters -- foreign rejections are untyped by design
    onOther: (error: unknown) => `other:${String(error)}` as const,
  };

  it("routes a bridged typed failure to onFailure", () => {
    const rejection = new EffectCauseRejection({ cause: Cause.fail("boom") });
    expect(matchRejection(rejection, cases)).toBe("failure:boom");
  });

  it("routes a bridged defect to onDefect", () => {
    const rejection = new EffectCauseRejection({ cause: Cause.die(new ForeignError("kaput")) });
    expect(matchRejection(rejection, cases)).toBe("defect:ForeignError: kaput");
  });

  it("routes a bridged interruption to onInterrupt", () => {
    const rejection = new EffectCauseRejection({ cause: Cause.interrupt() });
    expect(matchRejection(rejection, cases)).toBe("interrupted");
  });

  it("routes a non-bridge rejection to onOther", () => {
    expect(matchRejection("boom", cases)).toBe("other:boom");
  });
});
