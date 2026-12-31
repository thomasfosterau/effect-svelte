import { it } from "@effect/vitest";
import { afterEach, assert, describe, expect, vi } from "vite-plus/test";
import {
  error,
  isActionFailure,
  isHttpError,
  isRedirect,
  redirect,
  type HttpError,
} from "@sveltejs/kit";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as SvelteKit from "../src/SvelteKit.js";
import { KitActionFailure, KitError, KitRedirect } from "../src/SvelteKit.js";
import * as RequestRuntime from "../src/server/RequestRuntime.js";
import { makeRuntimeAdapter } from "../src/server/RequestRuntime.js";
import { mockEvent } from "./fixtures/request-event.js";

// The app-level `App.Error` field these suites pass through `KitError` bodies.
declare global {
  namespace App {
    interface Error {
      code?: string;
    }
  }
}

/** The out-of-type bodies the suites below pass. */
interface UntypedBody {
  readonly status?: number;
  readonly message?: string | number;
  readonly code: string;
}

/**
 * A `KitError` carrying a body an untyped (JavaScript) caller could pass,
 * outside `KitErrorBody` (no `message`, or a non-string one): the translator
 * must still produce Kit's `HttpError` for it. The body is assigned over the
 * instance's own, as plain JavaScript would leave it.
 */
const untypedKitError = (status: number, body: UntypedBody): KitError =>
  Object.assign(new KitError({ status }), { body });

// ─── Tagged error classes ────────────────────────────────────────────────────

describe("KitRedirect", () => {
  it("has the KitRedirect _tag", () => {
    const kitRedirect = new KitRedirect({ status: 302, location: "/home" });
    expect(kitRedirect._tag).toBe("KitRedirect");
    expect(kitRedirect).toBeInstanceOf(Error);
    expect(kitRedirect.status).toBe(302);
    expect(kitRedirect.location).toBe("/home");
  });
});

describe("KitError", () => {
  it("has the KitError _tag", () => {
    const kitError = new KitError({ status: 404, body: "Not found" });
    expect(kitError._tag).toBe("KitError");
    expect(kitError).toBeInstanceOf(Error);
    expect(kitError.status).toBe(404);
    expect(kitError.body).toBe("Not found");
  });

  it("body is optional", () => {
    const kitError = new KitError({ status: 500 });
    expect(kitError.body).toBeUndefined();
  });
});

describe("KitActionFailure", () => {
  it("has the KitActionFailure _tag", () => {
    const kitActionFailure = new KitActionFailure({ status: 422, data: { email: "taken" } });
    expect(kitActionFailure._tag).toBe("KitActionFailure");
    expect(kitActionFailure).toBeInstanceOf(Error);
    expect(kitActionFailure.status).toBe(422);
    expect(kitActionFailure.data).toEqual({ email: "taken" });
  });
});

describe("the tagged errors", () => {
  it.effect("fail the Effect when yielded, and are caught by tag", () =>
    Effect.gen(function* () {
      const data = yield* new KitActionFailure({ status: 422, data: { email: "taken" } }).pipe(
        Effect.catchTag("KitActionFailure", (failure) => Effect.succeed(failure.data)),
      );
      expect(data).toEqual({ email: "taken" });
    }),
  );

  it("describe themselves in their message", () => {
    expect(new KitRedirect({ status: 303, location: "/login" }).message).toBe("Redirect to /login");
    expect(new KitError({ status: 404, body: "Not found" }).message).toBe("HTTP 404");
    expect(new KitActionFailure({ status: 422, data: {} }).message).toBe("Action failure 422");
  });
});

// ─── SvelteKit.redirect / error / fail helpers ───────────────────────────────

describe("SvelteKit helper effects", () => {
  it.effect("redirect produces a KitRedirect failure", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(SvelteKit.redirect(302, "/home"));
      assert(Exit.isFailure(exit), "expected a failure");
      const squashed = Cause.squash(exit.cause);
      assert.instanceOf(squashed, KitRedirect);
      expect(squashed.status).toBe(302);
      expect(squashed.location).toBe("/home");
    }),
  );

  it.effect("error produces a KitError failure", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(SvelteKit.error(404, "Not found"));
      assert(Exit.isFailure(exit), "expected a failure");
      const squashed = Cause.squash(exit.cause);
      assert.instanceOf(squashed, KitError);
      expect(squashed.status).toBe(404);
      expect(squashed.body).toBe("Not found");
    }),
  );

  it.effect("fail produces a KitActionFailure", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(SvelteKit.fail(422, { email: "taken" }));
      assert(Exit.isFailure(exit), "expected a failure");
      const squashed = Cause.squash(exit.cause);
      assert.instanceOf(squashed, KitActionFailure);
      expect(squashed.status).toBe(422);
      expect(squashed.data).toEqual({ email: "taken" });
    }),
  );

  it.effect("redirect is usable with Effect.catchTag", () =>
    Effect.gen(function* () {
      const redirectStatus = yield* SvelteKit.redirect(303, "/login").pipe(
        Effect.catchTag("KitRedirect", (kitRedirect) => Effect.succeed(kitRedirect.status)),
      );
      expect(redirectStatus).toBe(303);
    }),
  );
});

// ─── SvelteKit.translate ─────────────────────────────────────────────────────

describe("SvelteKit.translate", () => {
  it("translates KitRedirect → redirect() throw", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError: SvelteKit.translate,
    });
    const load = serverLoad(() => SvelteKit.redirect(302, "/elsewhere"));
    await expect(load(mockEvent())).rejects.toSatisfy(
      (entry) => isRedirect(entry) && entry.location === "/elsewhere",
    );
  });

  it("translates KitError → error() throw", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError: SvelteKit.translate,
    });
    const load = serverLoad(() => SvelteKit.error(403, "Forbidden"));
    await expect(load(mockEvent())).rejects.toSatisfy(
      (entry) => isHttpError(entry) && entry.status === 403,
    );
  });

  it("translates KitActionFailure → fail() return (action path)", async () => {
    const { action } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError: SvelteKit.translate,
    });
    const act = action(() => SvelteKit.fail(422, { email: "taken" }));
    const result: unknown = await act(mockEvent());
    // fail() returns an ActionFailure with status and data
    assert(isActionFailure(result), "expected an ActionFailure");
    expect(result.status).toBe(422);
    expect(result.data).toEqual({ email: "taken" });
  });

  it("translates plain SvelteKit redirect/error through unchanged", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError: SvelteKit.translate,
    });

    const redirecting = serverLoad(() =>
      Effect.sync(() => {
        redirect(302, "/other");
      }),
    );
    await expect(redirecting(mockEvent())).rejects.toSatisfy(isRedirect);

    const erroring = serverLoad(() =>
      Effect.sync(() => {
        error(404, "nope");
      }),
    );
    await expect(erroring(mockEvent())).rejects.toSatisfy(isHttpError);
  });

  it("wraps unrecognised errors in EffectCauseError", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError: SvelteKit.translate,
    });
    const load = serverLoad(() => Effect.fail("unexpected"));
    await expect(load(mockEvent())).rejects.toMatchObject({ name: "EffectCauseError" });
  });
});

// ─── SvelteKit.translate is the default ──────────────────────────────────────

describe("SvelteKit.translate is the default translateError", () => {
  it("makeRuntimeAdapter defaults to SvelteKit.translate", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));
    const load = serverLoad(() => SvelteKit.redirect(302, "/default"));
    await expect(load(mockEvent())).rejects.toSatisfy(
      (entry) => isRedirect(entry) && entry.location === "/default",
    );
  });

  it("makeRuntimeAdapter default translates KitError", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));
    const load = serverLoad(() => SvelteKit.error(401, "Unauthorized"));
    await expect(load(mockEvent())).rejects.toSatisfy(
      (entry) => isHttpError(entry) && entry.status === 401,
    );
  });
});

// ─── SvelteKit.makeTranslator ─────────────────────────────────────────────────

class NotFound {
  readonly _tag = "NotFound" as const;
}
class Forbidden {
  readonly _tag = "Forbidden" as const;
  constructor(readonly reason: string) {}
}

describe("SvelteKit.makeTranslator", () => {
  const translateError = SvelteKit.makeTranslator([
    (entry) => {
      if (entry instanceof NotFound) error(404, "not found");
    },
    (entry) => {
      if (entry instanceof Forbidden) error(403, entry.reason);
    },
  ]);

  it("consumer case runs before the Kit base cases", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError,
    });

    const notFound = serverLoad(() => Effect.fail(new NotFound()));
    await expect(notFound(mockEvent())).rejects.toSatisfy(
      (entry) => isHttpError(entry) && entry.status === 404,
    );

    const forbidden = serverLoad(() => Effect.fail(new Forbidden("access denied")));
    await expect(forbidden(mockEvent())).rejects.toSatisfy(
      (entry) => isHttpError(entry) && entry.body.message === "access denied",
    );
  });

  it("Kit base cases still work when no consumer case matches", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError,
    });
    const load = serverLoad(() => SvelteKit.redirect(302, "/kit-redirect"));
    await expect(load(mockEvent())).rejects.toSatisfy(
      (entry) => isRedirect(entry) && entry.location === "/kit-redirect",
    );
  });

  it("unrecognised errors still produce EffectCauseError", async () => {
    const { serverLoad } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty), {
      translateError,
    });
    const load = serverLoad(() => Effect.fail("totally unknown"));
    await expect(load(mockEvent())).rejects.toMatchObject({ name: "EffectCauseError" });
  });

  it("multiple cases are tried in order", async () => {
    const order: string[] = [];
    const translator = SvelteKit.makeTranslator([
      (entry) => {
        order.push("first");
        if (entry instanceof NotFound) error(404, "not found");
      },
      (entry) => {
        order.push("second");
        if (entry instanceof Forbidden) error(403, "forbidden");
      },
    ]);

    const cause = Cause.fail(new NotFound());
    expect(() => translator(cause)).toThrow(expect.objectContaining({ status: 404 }));
    expect(order).toEqual(["first"]);
  });
});

// ─── endpoint integration ────────────────────────────────────────────────────

describe("endpoint with Kit errors", () => {
  it("KitRedirect in endpoint throws for SvelteKit to handle", async () => {
    const { endpoint } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));
    const handler = endpoint(() => SvelteKit.redirect(302, "/redirected"));
    await expect(handler(mockEvent())).rejects.toSatisfy(isRedirect);
  });

  it("KitError in endpoint throws for SvelteKit to handle", async () => {
    const { endpoint } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));
    const handler = endpoint(() => SvelteKit.error(404, "not found"));
    await expect(handler(mockEvent())).rejects.toSatisfy(isHttpError);
  });

  it("unrecognised endpoint error still returns 500 Response", async () => {
    const { endpoint } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));
    const handler = endpoint(() => Effect.fail("boom"));
    const response = await handler(mockEvent());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal server error" });
  });

  it("exposeErrors still works on unrecognised endpoint error", async () => {
    const { endpoint } = makeRuntimeAdapter(RequestRuntime.fromLayer(Layer.empty));
    const handler = endpoint(() => Effect.fail("boom"), { exposeErrors: true });
    const response = await handler(mockEvent());
    expect(response.status).toBe(500);
    expect((await response.json()).error).toContain("boom");
  });
});

// ─── SvelteKit.translate → error(status, message, properties) ────────────────

/** The `HttpError` that `SvelteKit.translate` throws for `failure`. */
const translated = (failure: KitError): HttpError => {
  const result = Result.try(() => SvelteKit.translate(Cause.fail(failure)));
  assert(Result.isFailure(result), "SvelteKit.translate did not throw");
  const thrown = result.failure;
  assert(isHttpError(thrown), "expected an HttpError");
  return thrown;
};

describe("SvelteKit.translate KitError bodies", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes a string body as the message", () => {
    expect(translated(new KitError({ status: 404, body: "Not found" })).body).toEqual({
      status: 404,
      message: "Not found",
    });
  });

  it("uses Kit's default message when there is no body", () => {
    expect(translated(new KitError({ status: 500 })).body).toEqual({
      status: 500,
      message: "Error: 500",
    });
  });

  it("splits an object body into the message and the extra App.Error properties", () => {
    const thrown = translated(
      new KitError({ status: 409, body: { message: "Taken", code: "EMAIL_TAKEN" } }),
    );
    expect(thrown.status).toBe(409);
    expect(thrown.body).toEqual({ status: 409, message: "Taken", code: "EMAIL_TAKEN" });
  });

  it("keeps the KitError status over a status field in the body, and defaults the message", () => {
    const thrown = translated(untypedKitError(422, { status: 400, code: "INVALID" }));
    expect(thrown.status).toBe(422);
    expect(thrown.body).toEqual({ status: 422, message: "Error: 422", code: "INVALID" });
  });

  it("drops a non-string message field in favour of Kit's default message", () => {
    expect(translated(untypedKitError(500, { message: 42, code: "X" })).body).toEqual({
      status: 500,
      message: "Error: 500",
      code: "X",
    });
  });

  it("never reaches the deprecated error(status, body) overload", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    translated(new KitError({ status: 409, body: { message: "Taken", code: "EMAIL_TAKEN" } }));
    expect(warn).not.toHaveBeenCalled();
  });
});
