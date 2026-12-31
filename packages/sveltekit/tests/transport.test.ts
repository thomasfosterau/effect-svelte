import { assert, describe, expect, it } from "vite-plus/test";
import type { Transport, Transporter } from "@sveltejs/kit/hooks";
import * as Array from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import { markerTransporter, transport, transporter } from "../src/internal/transport.js";

/** Narrow away the `false` branch of an `encode` result (asserting it matched). */
const encoded = <U>(value: false | U): U => {
  assert(value !== false, "expected the transporter to encode the value");
  return value;
};

/** A fixed instant, as a JS `Date` (what `Schema.Date` encodes). */
const dateAt = (iso: string): Date => DateTime.toDateUtc(DateTime.makeUnsafe(iso));

/** The transporter `target` holds under `label`, asserting it has one. */
const entry = (target: Transport, label: string): Transporter => {
  const found = target[label];
  assert(found !== undefined, `expected a transporter labelled ${label}`);
  return found;
};

/** The labels of `target`, sorted. */
const labels = (target: Transport): ReadonlyArray<string> =>
  Array.sort(Record.keys(target), Order.String);

describe("transporter", () => {
  it("encodes a matching value to a truthy tuple and decodes it back", () => {
    const transporterResult = transporter(Schema.Date);
    const date = dateAt("2026-06-19T00:00:00.000Z");

    const out = encoded(transporterResult.encode(date));
    // Wrapped in a single-element tuple so the encoding is always truthy.
    expect(globalThis.Array.isArray(out)).toBe(true);

    const decoded = transporterResult.decode(out);
    expect(decoded).toBeInstanceOf(Date);
    expect(decoded.toISOString()).toBe(date.toISOString());
  });

  it("returns false for values it does not handle", () => {
    // Widened to Kit's untyped `Transporter`: the hook hands `encode` any value.
    const transporterResult: Transporter = transporter(Schema.Date);
    expect(transporterResult.encode("not a date")).toBe(false);
    expect(transporterResult.encode(42)).toBe(false);
  });

  it("round-trips an Option (whose encoding can be falsy)", () => {
    const transporterResult = transporter(Schema.Option(Schema.Number));

    const some = encoded(transporterResult.encode(Option.some(0)));
    expect(transporterResult.decode(some)).toStrictEqual(Option.some(0));

    const none = encoded(transporterResult.encode(Option.none()));
    expect(transporterResult.decode(none)).toStrictEqual(Option.none());
  });
});

class LiveHandle {
  readonly _tag = "LiveHandle";
}

describe("markerTransporter", () => {
  it("emits a truthy marker for matching values and reconstructs a fresh one", () => {
    const markerTransporterResult = markerTransporter({
      guard: (value): value is LiveHandle => value instanceof LiveHandle,
      make: () => new LiveHandle(),
    });

    const original = new LiveHandle();
    const out = encoded(markerTransporterResult.encode(original));
    expect(out).toBe(1); // default truthy marker

    const decoded = markerTransporterResult.decode(out);
    expect(decoded).toBeInstanceOf(LiveHandle);
    // A *fresh* value, not the original (contents do not round-trip).
    expect(decoded).not.toBe(original);
  });

  it("returns false for values it does not handle", () => {
    // Widened to Kit's untyped `Transporter`: the hook hands `encode` any value.
    const markerTransporterResult: Transporter = markerTransporter({
      guard: (value): value is LiveHandle => value instanceof LiveHandle,
      make: () => new LiveHandle(),
    });
    expect(markerTransporterResult.encode("x")).toBe(false);
  });

  it("honours a custom marker", () => {
    const markerTransporterResult = markerTransporter({
      guard: (value): value is LiveHandle => value instanceof LiveHandle,
      make: () => new LiveHandle(),
      marker: "live",
    });
    expect(markerTransporterResult.encode(new LiveHandle())).toBe("live");
  });
});

describe("transport", () => {
  it("builds a Transport record keyed by label", () => {
    const transportOf = transport({
      Date: Schema.Date,
      Option: Schema.Option(Schema.String),
    });

    expect(labels(transportOf)).toStrictEqual(["Date", "Option"]);

    const date = dateAt("2026-01-01T00:00:00.000Z");
    expect(entry(transportOf, "Date").encode(date)).not.toBe(false);
    // The Option transporter rejects a Date and vice versa.
    expect(entry(transportOf, "Option").encode(date)).toBe(false);
    expect(entry(transportOf, "Date").encode(Option.some("x"))).toBe(false);
  });

  it("mixes schema codecs and ready transporters (e.g. markerTransporter)", () => {
    const transportOf = transport({
      Date: Schema.Date,
      Live: markerTransporter({
        guard: (value): value is LiveHandle => value instanceof LiveHandle,
        make: () => new LiveHandle(),
      }),
    });

    expect(labels(transportOf)).toStrictEqual(["Date", "Live"]);
    expect(entry(transportOf, "Live").encode(new LiveHandle())).toBe(1);
    expect(entry(transportOf, "Live").encode(dateAt("2026-01-01T00:00:00.000Z"))).toBe(false);
    expect(entry(transportOf, "Date").encode(new LiveHandle())).toBe(false);
  });
});
