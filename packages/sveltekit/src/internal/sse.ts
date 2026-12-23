/**
 * Server-Sent Events framing helpers, factored out of the endpoint wrapper so
 * the wire format can be unit-tested in isolation.
 *
 * See the [SSE specification](https://html.spec.whatwg.org/multipage/server-sent-events.html).
 */

import * as Duration from "effect/Duration";
import * as Sse from "effect/encoding/Sse";

/** The response headers required for a `text/event-stream` body. */
export const SSE_HEADERS = {
  "Content-Type": "text/event-stream",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
} as const satisfies Readonly<Record<string, string>>;

/** The fields of a single SSE event. */
export interface SseFrame {
  /** The event payload. Multi-line strings are split into multiple `data:` lines. */
  readonly data: string;
  /** Optional event name (`event:` field); omit the key for an unnamed event. */
  readonly event?: string;
  /** Optional event id (`id:` field), which the browser echoes on reconnect; omit the key for none. */
  readonly id?: string;
}

/**
 * Encode a single SSE event as its wire representation, terminated by the
 * blank line that dispatches it.
 *
 * `data` is split on line breaks (`\n`, `\r\n` or `\r`) into one `data:` line
 * each. `event` / `id` are emitted only when present, without the line breaks
 * in them, so a value cannot add fields or events of its own. An event named
 * `message` is written unnamed, which a client dispatches the same way.
 */
export const encodeSseFrame = (frame: SseFrame): string =>
  Sse.encoder.write({
    _tag: "Event",
    id: frame.id,
    event: frame.event ?? "message",
    data: frame.data,
  });

/** Encode the one-shot `retry:` field that sets the client reconnection delay. */
export const encodeRetry = (milliseconds: number): string =>
  Sse.encoder.write(
    new Sse.Retry({ duration: Duration.millis(milliseconds), lastEventId: undefined }),
  );

/** A comment line used as a heartbeat/keepalive (ignored by the client). */
export const HEARTBEAT_FRAME = ": heartbeat\n\n";
