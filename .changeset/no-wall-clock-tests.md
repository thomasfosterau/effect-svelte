---
"@thomasfosterau/effect-svelte": patch
"@thomasfosterau/effect-sveltekit": patch
---

Remove wall-clock synchronization from tests (#354), the pattern behind the #110/#196/#199 flakes:

- `mutation.test.ts`: the supersede test gates each run on a `Deferred` the test completes in its chosen order instead of racing 40 ms vs 5 ms delays and waiting a fixed 80 ms.
- `live-stream.test.ts` / `dom/live-stream.test.ts`: `flush`/`settle` yield a macrotask (`setTimeout 0`) instead of sleeping 5 ms per round; the `waitFor` poll iterates on a macrotask yield (the timeout stays only as the failure bound).
- `dom/debounced-search.test.ts`: the async search yields via a resolved promise instead of `Effect.sleep(5 ms)`.
- `streamed-load.test.ts`: the in-flight and concurrency tests gate deferred tasks on `Deferred`s the test completes in order.
- `realtime.test.ts`: `FakeSocket` exposes a `Deferred` completed by its constructor; `awaitSocket` awaits it plus one macrotask (listener registration), replacing the 5 ms polling loop.
