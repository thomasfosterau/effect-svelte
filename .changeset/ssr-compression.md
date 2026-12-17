---
"@thomasfosterau/effect-sveltekit": minor
---

Add an opt-in `compression` option to the adapter's `serve` / `layer` (#339): `compression: true` (or an options object) wraps the app with effect 4.2's `HttpMiddleware.compression`, giving br/gzip negotiation with `Vary: Accept-Encoding` on SSR responses. Off by default (BREACH caution, double compression behind a CDN); precompressed static files carry `Content-Encoding` and are skipped.
