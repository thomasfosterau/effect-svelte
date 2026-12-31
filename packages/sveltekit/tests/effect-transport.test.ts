import { assert, describe, expect, it } from "vite-plus/test";
import type { Transport } from "@sveltejs/kit/hooks";
import * as devalue from "devalue";
import * as BigDecimal from "effect/BigDecimal";
import * as Cause from "effect/Cause";
import * as Chunk from "effect/Chunk";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { effectTransport, effectTransporters } from "../src/internal/effect-transport.js";

/** A value sent the way SvelteKit sends `load` data: devalue with the hook's reducers and revivers. */
const roundTrip = <A>(hooks: Transport, value: A): A =>
  devalue.parse(
    devalue.stringify(
      value,
      Record.map(hooks, (entry) => entry.encode),
    ),
    Record.map(hooks, (entry) => entry.decode),
  );

const hooks = effectTransport();

/** Round-trips `value`, checks the result is `Equal` to it, and returns it. */
const expectRoundTrip = <A>(value: A): A => {
  const back = roundTrip(hooks, value);
  expect(Equal.equals(back, value)).toBe(true);
  return back;
};

class User extends Schema.Class<User>("User")({
  id: Schema.String,
  joined: Schema.DateTimeUtcFromMillis,
}) {
  get label(): string {
    return `user ${this.id}`;
  }
}

describe("effectTransport", () => {
  it("round-trips Result and Exit, including their contents", () => {
    expectRoundTrip(Result.succeed(1));
    expectRoundTrip(Result.fail("nope"));
    expectRoundTrip(Result.succeed(Option.some(Chunk.make(1, 2))));
    expectRoundTrip(Exit.succeed(Option.none()));
    expectRoundTrip(Exit.fail({ code: 404 }));
    expectRoundTrip(Exit.interrupt(7));
  });

  it("keeps a Cause's reasons in order", () => {
    const cause = Cause.fromReasons([
      Cause.makeFailReason("a"),
      Cause.makeInterruptReason(),
      Cause.makeDieReason({ odd: true }),
    ]);
    const back = roundTrip(hooks, cause);

    expect(Cause.isCause(back)).toBe(true);
    expect(back.reasons.map((reason) => reason._tag)).toEqual(["Fail", "Interrupt", "Die"]);
    expect(Equal.equals(back, cause)).toBe(true);
  });

  it("sends an Error defect's name and message, never its stack", () => {
    const error = new TypeError("bad input");
    const sent = devalue.stringify(
      Exit.die(error),
      Record.map(hooks, (entry) => entry.encode),
    );
    const back = roundTrip(hooks, Exit.die(error));

    expect(sent).not.toContain("effect-transport.test");
    assert(Exit.isFailure(back), "expected a failure");
    expect(back.cause.reasons.filter(Cause.isDieReason).map((reason) => reason.defect)).toEqual([
      expect.objectContaining({ name: "TypeError", message: "bad input" }),
    ]);
  });

  it("round-trips DateTime in UTC and in a named or offset zone", () => {
    const utc = DateTime.makeUnsafe("2026-12-17T01:02:03.456Z");
    const named = DateTime.makeZonedUnsafe(utc, { timeZone: "Australia/Melbourne" });
    const offset = DateTime.makeZonedUnsafe(utc, { timeZone: 10 * 60 * 60 * 1000 });

    expectRoundTrip(utc);
    expectRoundTrip(named);
    expectRoundTrip(offset);
    const back = roundTrip(hooks, named);
    expect(
      DateTime.isDateTime(back) && DateTime.isZoned(back) && DateTime.zoneToString(back.zone),
    ).toBe("Australia/Melbourne");
  });

  it("round-trips Duration exactly, and infinity", () => {
    expectRoundTrip(Duration.millis(1500));
    expectRoundTrip(Duration.nanos(1n));
    expectRoundTrip(Duration.infinity);
  });

  it("round-trips BigDecimal beyond a double's precision", () => {
    expectRoundTrip(BigDecimal.make(123456789012345678901234567890n, 12));
  });

  it("round-trips Chunk, HashMap and HashSet with Effect values inside", () => {
    expectRoundTrip(Chunk.empty());
    expectRoundTrip(Chunk.make(Option.some(1), Option.none()));
    expectRoundTrip(HashMap.make(["a", Option.some(1)], ["b", Option.none()]));
    expectRoundTrip(HashSet.make(1, 2, 3));
  });

  it("strips a Redacted to its label", () => {
    const secret = Redacted.make("hunter2", { label: "password" });
    const sent = devalue.stringify(
      { secret },
      Record.map(hooks, (entry) => entry.encode),
    );
    const back = roundTrip(hooks, secret);

    expect(sent).not.toContain("hunter2");
    expect(back.label).toBe("password");
    expect(Redacted.value(back)).toBeUndefined();
  });

  it("adds the app's own schema-backed types", () => {
    const withUser = effectTransport({ User });
    const user = new User({ id: "u1", joined: DateTime.makeUnsafe(0) });
    const back = roundTrip(withUser, { user: Option.some(user) });

    expect(back).toEqual({ user: Option.some(user) });
    expect(Option.map(back.user, (decoded) => decoded instanceof User)).toEqual(Option.some(true));
  });

  it("lets an extra replace a built-in under its key", () => {
    const replaced = effectTransport({ "Effect.Duration": Schema.Duration });

    expect(Record.keys(replaced)).toEqual(Record.keys(effectTransporters));
    expect(replaced["Effect.Duration"]).not.toBe(effectTransporters["Effect.Duration"]);
  });
});
