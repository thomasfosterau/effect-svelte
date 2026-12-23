import * as P from "effect/Predicate";

/** Whether this code runs in a browser rather than in a server render. */
export const isBrowser = (): boolean => !P.isUndefined(globalThis.window);
