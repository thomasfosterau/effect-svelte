import { describe, expect, it } from "vite-plus/test";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { EffectCauseRejection, matchRejection } from "../src/index.js";
import { resultToPromise } from "../src/internal/await.js";

describe("resultToPromise reject modes", () => {
  it("rejects with the typed error by default", async () => {
    const failure = AsyncResult.fail("boom" as const);
    await expect(resultToPromise(failure)).rejects.toBe("boom");
  });

  it("rejects with the squashed cause for a defect by default", async () => {
    const defect = new Error("kaput");
    const failure = AsyncResult.failure(Cause.die(defect));
    await expect(resultToPromise(failure)).rejects.toBe(defect);
  });

  it('rejects with an EffectCauseRejection carrying the Cause when reject is "cause"', async () => {
    const failure = AsyncResult.fail("boom" as const);
    const rejection = await resultToPromise(failure, "cause").then(
      () => {
        throw new Error("expected rejection");
      },
      (error: unknown) => error,
    );
    expect(rejection).toBeInstanceOf(EffectCauseRejection);
    const cause = (rejection as EffectCauseRejection<"boom">).cause;
    expect(Cause.findErrorOption(cause)).toEqual(Option.some("boom"));
    expect((rejection as Error).message).toContain("boom");
  });

  it("resolves with the value and stays pending without one", async () => {
    await expect(resultToPromise(AsyncResult.success(42))).resolves.toBe(42);
    let settled = false;
    void resultToPromise(AsyncResult.initial(true)).then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(settled).toBe(false);
  });
});

describe("matchRejection", () => {
  const cases = {
    onFailure: (error: string) => `failure:${error}` as const,
    onDefect: (defect: unknown) => `defect:${String(defect)}` as const,
    onInterrupt: () => "interrupted" as const,
    onOther: (error: unknown) => `other:${String(error)}` as const,
  };

  it("routes a bridged typed failure to onFailure", () => {
    const rejection = new EffectCauseRejection({ cause: Cause.fail("boom") });
    expect(matchRejection(rejection, cases)).toBe("failure:boom");
  });

  it("routes a bridged defect to onDefect", () => {
    const rejection = new EffectCauseRejection({ cause: Cause.die(new Error("kaput")) });
    expect(matchRejection(rejection, cases)).toBe("defect:Error: kaput");
  });

  it("routes a bridged interruption to onInterrupt", () => {
    const rejection = new EffectCauseRejection({ cause: Cause.interrupt() });
    expect(matchRejection(rejection, cases)).toBe("interrupted");
  });

  it("routes a non-bridge rejection to onOther", () => {
    expect(matchRejection("boom", cases)).toBe("other:boom");
  });
});
