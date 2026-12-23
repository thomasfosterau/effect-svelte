import { describe, expectTypeOf, it } from "vite-plus/test";
import type * as Chunk from "effect/Chunk";
import type * as DateTime from "effect/DateTime";
import type * as Effect from "effect/Effect";
import type * as Exit from "effect/Exit";
import type * as HashMap from "effect/HashMap";
import type * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import type * as Stream from "effect/Stream";
import type { effectTransport } from "../src/internal/effect-transport.js";
import type { Transportable, TransportedBy } from "../src/Transportable.js";
import type { transport } from "../src/internal/transport.js";

class User extends Schema.Class<User>("User")({ id: Schema.String }) {
  greet(): string {
    return `hello ${this.id}`;
  }
}

// The transported types of `effectTransport({ User })`, and of a bare `{ User }` hook.
type Bundle = TransportedBy<ReturnType<typeof effectTransport<{ User: typeof User }>>>;
type OnlyUser = TransportedBy<ReturnType<typeof transport<{ User: typeof User }>>>;

/** Whether `A` crosses through a hook carrying `T`. */
type Crosses<A, T> = [A] extends [Transportable<A, T>] ? true : false;

describe("Transportable", () => {
  it("accepts native values, plain data and registered Effect types, inside each other", () => {
    expectTypeOf<
      Crosses<
        {
          title: string;
          at: Date;
          tags: ReadonlyArray<string>;
          byId: Map<string, { n: bigint }>;
          maybe: Option.Option<{ when: DateTime.Utc }>;
          exit: Exit.Exit<Chunk.Chunk<number>, { code: number }>;
          index: HashMap.HashMap<string, Option.Option<number>>;
          user: Option.Option<User>;
          later: Promise<{ n: number }>;
        },
        Bundle
      >
    >().toEqualTypeOf<true>();
  });

  it("rejects functions, live values, class instances and Redacted", () => {
    expectTypeOf<Crosses<{ f: () => void }, Bundle>>().toEqualTypeOf<false>();
    expectTypeOf<Crosses<{ e: Effect.Effect<number> }, Bundle>>().toEqualTypeOf<false>();
    expectTypeOf<Crosses<{ s: Stream.Stream<number> }, Bundle>>().toEqualTypeOf<false>();
    expectTypeOf<Crosses<{ secret: Redacted.Redacted }, Bundle>>().toEqualTypeOf<false>();
    expectTypeOf<Crosses<{ user: User }, OnlyUser>>().toEqualTypeOf<true>();
    expectTypeOf<Crosses<{ user: User }, never>>().toEqualTypeOf<false>();
  });

  it("checks inside a registered container", () => {
    expectTypeOf<Crosses<{ o: Option.Option<() => void> }, Bundle>>().toEqualTypeOf<false>();
    expectTypeOf<
      Crosses<{ c: Chunk.Chunk<Effect.Effect<number>> }, Bundle>
    >().toEqualTypeOf<false>();
  });

  it("rejects an Effect type whose transporter isn't registered", () => {
    expectTypeOf<Crosses<{ o: Option.Option<number> }, OnlyUser>>().toEqualTypeOf<false>();
    expectTypeOf<Crosses<{ o: Option.Option<number> }, Bundle>>().toEqualTypeOf<true>();
  });

  it("accepts null and undefined inside a union", () => {
    expectTypeOf<
      Crosses<{ name: string | null; at?: Date | undefined; o: { n: number } | null }, never>
    >().toEqualTypeOf<true>();
    expectTypeOf<Crosses<{ f: (() => void) | null }, never>>().toEqualTypeOf<false>();
  });

  it("passes any and unknown through", () => {
    expectTypeOf<Crosses<{ a: any; u: unknown }, never>>().toEqualTypeOf<true>();
  });
});
