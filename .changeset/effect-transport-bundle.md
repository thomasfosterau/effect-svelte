---
"@thomasfosterau/effect-sveltekit": minor
---

Add `effectTransport()`, a ready universal `transport` hook for Effect's data types (`Option`, `Result`, `Exit`, `Cause`, `DateTime`, `Duration`, `BigDecimal`, `Chunk`, `HashMap`, `HashSet`, and `Redacted`, which is stripped to its label), extended with the app's own schemas or transporters: `export const transport = effectTransport({ User })`. Each transporter is also exported on its own (`resultTransporter`, `dateTimeTransporter`, …, and the `effectTransporters` record).

Register the hook (`declare module "@thomasfosterau/effect-sveltekit" { interface Register { transport: typeof transport } }`) and `serverLoad`, `action` and `actions` (the defaults, a server runtime's and a runtime adapter's) reject at compile time any output that can't cross to the browser: functions, live `Effect`s, `Stream`s and `Fiber`s, `Redacted`, and Effect types the hook doesn't carry. Nothing is checked until an app registers its hook.

`transport()` now keeps each entry's type (`TransportOf`); code that called an entry's `encode` with a value of another type needs to read the hook as SvelteKit's `Transport`.
