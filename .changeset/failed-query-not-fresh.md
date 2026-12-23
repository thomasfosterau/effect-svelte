---
"@thomasfosterau/effect-svelte": patch
---

A failed fetch no longer makes a keyed `useQuery` or `useInfiniteQuery` entry fresh. A component that mounts within `staleTime` of the failure, or a window focus or reconnect, now retries it instead of showing the failure until `staleTime` passes.
