import * as Predicate from "effect/Predicate";

/** Whether this code runs in a browser rather than in a server render. */
export const isBrowser = (): boolean => !Predicate.isUndefined(globalThis.window);
