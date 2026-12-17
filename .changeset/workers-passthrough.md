---
"@thomasfosterau/effect-sveltekit": patch
---

Workers (`target: "fetch"`) responses pass through as the original web `Response` (#338): `makeHandlerWith` gains `webResponses: "passthrough"`, which wraps the SSR result with `HttpServerResponse.raw` so `toWeb` returns it unchanged, and `cloudflareAssets` gains `{ passthrough: true }` for the same on asset responses. The generated fetch entry sets both, removing the per-chunk Effect-stream round trip on Workers; the Node server output is unchanged.
