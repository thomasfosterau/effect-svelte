/**
 * The `RemoteFunction` factories against a stand-in for `$app/server` that
 * records the handler SvelteKit would call. A handler's typed failure has to
 * reach the response body from every factory, whether or not it was given an
 * `error` option.
 */
import { error as kitError, type HttpError } from "@sveltejs/kit";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { remoteErrorBodyKey } from "../src/internal/remote-error.js";
import * as RequestRuntime from "../src/server/RequestRuntime.js";
import * as RemoteFunction from "../src/server/RemoteFunction.js";
import * as SvelteKit from "../src/SvelteKit.js";
import { TestRequestEvent } from "../src/Testing.js";

type Handler = (...args: ReadonlyArray<object>) => Promise<object>;

/** The handlers the factories handed to `$app/server`, oldest first, and what records them. */
const { handlers, record } = vi.hoisted(() => {
  const recorded: Array<Handler> = [];
  return {
    handlers: recorded,
    // A validator or "unchecked" comes before the handler, and options after it.
    record: (...args: ReadonlyArray<Handler | string>) => {
      recorded.push(...args.filter((arg) => Predicate.isFunction(arg)));
      return {};
    },
  };
});

vi.mock("$app/server", () => ({
  getRequestEvent: () => TestRequestEvent(),
  query: Object.assign(record.bind(undefined), { batch: record, live: record }),
  form: record,
  command: record,
  prerender: record,
  requested: () => [],
}));

afterEach(() => {
  handlers.length = 0;
});

class NotFound extends Schema.TaggedError<NotFound>()("NotFound", { id: Schema.String }) {}

/** Helpers whose boundary maps every failure to a 404. */
const { query, form, command, prerender } = RemoteFunction.withRuntime(
  RequestRuntime.fromLayer(Layer.empty),
  { translateError: SvelteKit.makeTranslator([() => kitError(404, "Not found")]) },
);

const failing = () => Effect.fail(new NotFound({ id: "7" }));

/** Calls the last recorded handler, and gives what it rejected with. */
const rejection = () =>
  handlers
    .at(-1)?.({ id: "7" }, {})
    .then(
      () => expect.fail("expected the handler to reject"),
      (reason: HttpError) => reason,
    );

const carried = { body: { [remoteErrorBodyKey]: { _tag: "NotFound", id: "7" } } };

describe("typed failures", () => {
  it.each([
    ["query", () => query(failing)],
    ["query with a validator", () => query("unchecked", failing)],
    ["query.batch", () => query.batch("unchecked", failing)],
    ["query.live", () => query.live("unchecked", failing)],
    ["command", () => command(failing)],
    ["command with a validator", () => command("unchecked", failing)],
    ["prerender", () => prerender(failing)],
    ["form", () => form(failing)],
    ["form with a validator", () => form("unchecked", failing)],
  ])("%s carries the failure by default", async (_, define) => {
    define();
    expect(await rejection()).toMatchObject(carried);
  });

  it("a validated form encodes the failure with its `error` schema", async () => {
    form("unchecked", failing, { error: NotFound });
    expect(await rejection()).toMatchObject(carried);
  });

  it("a validated form carries nothing with `error: false`", async () => {
    form("unchecked", failing, { error: false });
    expect(await rejection()).toMatchObject({ status: 404, body: { message: "Not found" } });
    expect(await rejection()).not.toHaveProperty(["body", remoteErrorBodyKey]);
  });
});
