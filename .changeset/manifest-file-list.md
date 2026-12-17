---
"@thomasfosterau/effect-sveltekit": patch
---

Skip asset lookups the build can rule out (#336, #337):

- `writeBuild` captures `builder.writeClient`'s file list and emits it into `manifest.js` as `clientFiles` (URL paths, `paths.base` included); the generated `handler.js` passes it to `makeHandler`, and the Workers entry passes `{ files: clientFiles, prerendered }` to `cloudflareAssets`.
- `AssetSource.fileSystem` takes an optional `files` set: an unlisted pathname returns `None` without a `stat`, so every SSR request on Node no longer pays a failed `stat` before rendering. Omit it to keep the stat-based lookup.
- `cloudflareAssets` takes optional `{ files, prerendered }`: with both given, the ASSETS binding is only asked for listed paths, so SSR pages on Workers no longer pay a binding round trip that can only 404.
