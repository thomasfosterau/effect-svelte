/**
 * The shared default server runtime (no application layer) behind the standalone
 * route wrappers, the server `Hooks` and `RemoteFunction`. It has a module of
 * its own so that they share one instance without importing one another.
 */

import type { ServerRuntime } from "../server/ServerRuntime.js";
import * as AppRuntime from "../server/ServerRuntime.js";
import { lazy } from "./lazy.js";

/** The shared default server runtime, created on first use. */
export const defaultServerRuntime: () => ServerRuntime = lazy(() => AppRuntime.makeServerRuntime());
