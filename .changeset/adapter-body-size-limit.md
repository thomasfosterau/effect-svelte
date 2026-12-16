---
"@thomasfosterau/effect-sveltekit": minor
---

The adapter now limits request bodies, as `@sveltejs/adapter-node` does: `BODY_SIZE_LIMIT` (behind `envPrefix`, default `512K`, `Infinity` to turn it off) or the new `bodySizeLimit` option of `makeHandler` / `makeHandlerWith`. A request whose `Content-Length` is over the limit, or whose body streams past it, gets a 413. Apps that accept larger uploads must raise the limit.
