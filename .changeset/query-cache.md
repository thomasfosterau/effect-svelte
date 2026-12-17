---
"@thomasfosterau/effect-svelte": minor
---

Shared query cache for `useQuery` (#322). Passing a `key` joins a module-level, keyed cache: components with the same key share one fetch (in-flight requests de-duplicate), one result, and invalidation. New options on `UseQueryOptions`: `key`, `staleTime`, `idleTimeToLive` (GC of unsubscribed entries), `refetchInterval` (on the runtime clock), `refetchOnWindowFocus`, `refetchOnReconnect`; the handle gains `invalidate()`, and `invalidateQuery(key)` invalidates by key. New `useInfiniteQuery(fetchPage, { key })` accumulates pages with `fetchNextPage()` / `hasNextPage`. Unkeyed `useQuery` call sites are unchanged.
