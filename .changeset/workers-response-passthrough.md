---
"@thomasfosterau/effect-sveltekit": patch
---

Workers `fetch` target: pass web `Response`s through instead of converting them to Effect streams and back (~75–80 µs per response, and a JS-pumped body keeps the workerd isolate running instead of being passed through natively). `makeHandlerWith` and `AssetSource.cloudflareAssets` gain a `webResponses: "passthrough"` option that returns the original `Response` via `HttpServerResponse.raw` (which `toWeb` hands back unchanged); the generated Workers fetch entry sets it. Node output is unchanged — the option is web-only because the Node server cannot write a raw `Response` body.
