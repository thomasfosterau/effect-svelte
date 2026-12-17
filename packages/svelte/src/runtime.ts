import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

/**
 * Default runtime instance for convenience.
 * This is the recommended runtime for most Svelte applications.
 *
 * To run Effects with your own services, build the runtime with
 * `ManagedRuntime.make(layer)` directly and pass it to `provideRuntime()`.
 */
export const defaultSvelteRuntime = ManagedRuntime.make(Layer.empty);
