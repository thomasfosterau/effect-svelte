---
"@thomasfosterau/effect-sveltekit": patch
---

Answer 304 for revalidating static files and prerendered pages in the SvelteKit adapter (#335): `AssetSource.fileSystem` now evaluates `If-None-Match` (weak comparison, RFC 9110 §13.1.2) and falls back to `If-Modified-Since`, returning a body-less 304 carrying `cache-control`, `etag`, `last-modified` and `vary`. The ETag is the served file's own, so once precompressed siblings are served (#331) each encoding is a distinct representation.
