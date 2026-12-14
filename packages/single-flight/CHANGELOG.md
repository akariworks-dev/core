# SingleFlight

## 0.1.0-rc.3 (unpublished)

- Breaking change from RC2. The abortable factory rejects extra arguments. Remove the second argument `{ defaultKey: 1 }` and use a wrapper such as `const load = (page = 1, signal?: AbortSignal) => pages.run(page, signal)`. Annotate the bound operation's key as `number` if previously inferred from the option. Pass the resolved key to `pages.getSignal(1)`.
- Replace `DefaultedAbortableSingleFlight` with `BoundAbortableSingleFlight` for the underlying instance. Infer the wrapper type with `typeof load`.

## 0.1.0-rc.2 (unpublished)

- Skip callback creation when joining a bound operation. Release keys in an async finally block.
- A synchronous throw now releases the key in the operation's microtask. Code queued immediately after run may already start a new attempt.
- Check sharing and restart with custom thenables on both outcomes.

## 0.1.0-rc.1 (unpublished)

- Share one pending promise per key and release it on success or failure.
- Use the abortable entry for independent cancellation and immediate restart.
- Ignore synthetic abort events while the caller signal is still active.
