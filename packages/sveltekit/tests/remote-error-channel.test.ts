import { it } from "@effect/vitest";
import { assert, describe, expect, expectTypeOf } from "vite-plus/test";
import type { RemoteQueryFunction } from "$app/server";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { callQuery, RemoteTransportError } from "../src/Remote.js";
import { makeRunHelpers } from "../src/internal/remote-run.js";
import {
  type RemoteErrorChannel,
  remoteErrorBodyKey,
  withRemoteError,
} from "../src/internal/remote-error.js";
import { throwKitError } from "../src/internal/error.js";
import { ForeignError } from "./fixtures/foreign-error.js";
import { remoteFunction, remoteResult, type RemoteResult } from "./fixtures/remote.js";

class PostNotFound extends Schema.TaggedError<PostNotFound>()("PostNotFound", {
  id: Schema.String,
}) {}
class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  reason: Schema.String,
}) {}
const ErrorSchema = Schema.Union([PostNotFound, Forbidden]);

/** Runs `effect` and returns the single error it failed with on the error channel. */
const failureOf = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<E> =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(effect);
    assert(Exit.isFailure(exit), "expected the effect to fail");
    const reason = Cause.findErrorOption(exit.cause);
    assert(reason._tag === "Some", "expected a typed failure, not a defect");
    return reason.value;
  });

/** A rejection shaped like SvelteKit's client-side `HttpError`. */
const httpError = (status: number, body: unknown) => ({ status, body });

describe("client: typed error channel", () => {
  it.effect("decodes the reserved key with the default plain-value protocol", () =>
    Effect.gen(function* () {
      const notFound = { _tag: "PostNotFound", id: "42", message: "Post 42 not found" };
      const remote = withRemoteError(
        remoteFunction(() =>
          remoteResult(
            Promise.reject(
              httpError(404, {
                message: "Post 42 not found",
                [remoteErrorBodyKey]: notFound,
              }),
            ),
            () => Promise.reject(),
          ),
        ),
        true,
      );
      const error = yield* failureOf(callQuery(remote));
      expect(error).toEqual(notFound);
    }),
  );

  it.effect("decodes with the error schema when one is attached", () =>
    Effect.gen(function* () {
      const encoded = Schema.encodeUnknownSync(ErrorSchema)(new PostNotFound({ id: "42" }));
      const remote = withRemoteError(
        remoteFunction(() =>
          remoteResult(
            Promise.reject(httpError(404, { message: "nope", [remoteErrorBodyKey]: encoded })),
            () => Promise.reject(),
          ),
        ),
        ErrorSchema,
      );
      const error = yield* failureOf(callQuery(remote));
      assert(error instanceof PostNotFound, "expected a decoded PostNotFound");
      expect(error.id).toBe("42");
    }),
  );

  it.effect("an undecodable body becomes a RemoteTransportError, never a defect", () =>
    Effect.gen(function* () {
      const remote = withRemoteError(
        remoteFunction(() =>
          remoteResult(
            Promise.reject(httpError(500, { message: "boom", [remoteErrorBodyKey]: { nope: 1 } })),
            () => Promise.reject(),
          ),
        ),
        ErrorSchema,
      );
      const error = yield* failureOf(callQuery(remote));
      assert(error instanceof RemoteTransportError, "expected a RemoteTransportError");
      expect(error.status).toBe(500);
      expect(error.body).toEqual({ message: "boom", [remoteErrorBodyKey]: { nope: 1 } });
    }),
  );

  it.effect("a body without the reserved key becomes a RemoteTransportError", () =>
    Effect.gen(function* () {
      const remote = withRemoteError(
        remoteFunction(() =>
          remoteResult(Promise.reject(httpError(403, { message: "Forbidden" })), () =>
            Promise.reject(),
          ),
        ),
        true,
      );
      const error = yield* failureOf(callQuery(remote));
      assert(error instanceof RemoteTransportError, "expected a RemoteTransportError");
      expect(error.status).toBe(403);
      expect(error.body).toEqual({ message: "Forbidden" });
    }),
  );

  it.effect("a non-HTTP rejection becomes a RemoteTransportError with status 0", () =>
    Effect.gen(function* () {
      const boom = new ForeignError("network down");
      const remote = withRemoteError(
        remoteFunction(() => remoteResult(Promise.reject(boom), () => Promise.reject(boom))),
        true,
      );
      const error = yield* failureOf(callQuery(remote));
      assert(error instanceof RemoteTransportError, "expected a RemoteTransportError");
      expect(error.status).toBe(0);
      expect(error.body).toBe(boom);
    }),
  );

  it.effect("error: false and plain kit functions pass the rejection through unchanged", () =>
    Effect.gen(function* () {
      const boom = new ForeignError("raw");
      const optedOut = withRemoteError(
        remoteFunction(() => remoteResult(Promise.reject(boom), () => Promise.reject(boom))),
        false,
      );
      expect(yield* failureOf(callQuery(optedOut))).toBe(boom);
      expect(yield* failureOf(callQuery(remoteFunction(() => rejecting(boom))))).toBe(boom);
    }),
  );

  it("types the call's error channel from the phantom", () => {
    const typed = null as unknown as RemoteQueryFunction<void, string> &
      RemoteErrorChannel<PostNotFound | Forbidden>;
    expectTypeOf(callQuery(typed)).toEqualTypeOf<
      Effect.Effect<string, PostNotFound | Forbidden | RemoteTransportError>
    >();
    const plain = null as unknown as RemoteQueryFunction<void, string>;
    expectTypeOf(callQuery(plain)).toEqualTypeOf<Effect.Effect<string, unknown>>();
  });
});

/** A remote-call result that rejects with `reason`. */
const rejecting = (reason: unknown): RemoteResult<never> => {
  const base = Promise.reject(reason);
  base.catch(() => {});
  return remoteResult(base, () => Promise.reject(reason));
};

describe("server: encode the typed failure into the HttpError body", () => {
  const resolver = () => ({ runExit: Effect.runPromiseExit });
  const translateTo404 = () => throwKitError(404, "Not found");

  it("attaches the plain fields under the reserved key by default", async () => {
    const { run } = makeRunHelpers(resolver, translateTo404);
    const notFound = new PostNotFound({ id: "42" });
    const rejection = await run(Effect.fail(notFound), { error: true }).catch((e: unknown) => e);
    assert(typeof rejection === "object" && rejection !== null && "body" in rejection);
    const body = (rejection as { body: Record<string, unknown> }).body;
    expect(body["message"]).toBe("Not found");
    expect(body[remoteErrorBodyKey]).toEqual({ ...notFound });
  });

  it("attaches the schema-encoded error when an error schema is given", async () => {
    const { run } = makeRunHelpers(resolver, translateTo404);
    const notFound = new PostNotFound({ id: "7" });
    const rejection = await run(Effect.fail(notFound), { error: ErrorSchema }).catch(
      (e: unknown) => e,
    );
    const body = (rejection as { body: Record<string, unknown> }).body;
    expect(body[remoteErrorBodyKey]).toEqual(Schema.encodeUnknownSync(ErrorSchema)(notFound));
  });

  it("attaches nothing for a defect or when opted out", async () => {
    const { run } = makeRunHelpers(resolver, translateTo404);
    const defectRejection = await run(Effect.die(new ForeignError("kaput")), { error: true }).catch(
      (e: unknown) => e,
    );
    const defectBody = (defectRejection as { body: Record<string, unknown> }).body;
    expect(remoteErrorBodyKey in defectBody).toBe(false);

    const optedOut = await run(Effect.fail(new PostNotFound({ id: "1" })), { error: false }).catch(
      (e: unknown) => e,
    );
    const optedOutBody = (optedOut as { body: Record<string, unknown> }).body;
    expect(remoteErrorBodyKey in optedOutBody).toBe(false);
  });
});
