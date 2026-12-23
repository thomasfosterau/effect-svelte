---
"@thomasfosterau/effect-sveltekit": patch
---

Remote functions now carry a handler's typed failure to the client in two cases where it was lost, and arrived as a `RemoteTransportError`:

- **A `RemoteFunction` with no `error` option.** As documented, the failure's plain fields now travel in the response body whenever the failure is translated to SvelteKit's `error()`. This includes every own field of the error, so give a function whose errors hold private details an `error` schema that omits them, or `error: false`.
- **A `RemoteFunction.form` with a validator**, which ignored its `error` option. A `formError` mapper still takes precedence.
