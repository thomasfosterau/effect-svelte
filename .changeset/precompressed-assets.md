---
"@thomasfosterau/effect-sveltekit": patch
---

Fix static-asset serving in the SvelteKit adapter (#331):

- `AssetSource.fileSystem` now negotiates `Accept-Encoding` and serves the precompressed `.br` / `.gz` sibling that `precompress` writes (brotli preferred, `Content-Encoding` + `Vary: Accept-Encoding` on the response), instead of always serving the uncompressed file.
- The immutable cache prefix is built from `paths.base` too (`${base}/${appPath}/immutable/`), so hashed assets keep `cache-control: immutable` under a configured base. `fileSystem` takes an optional `base` (default `""`); `makeHandler` passes its `base` through.
