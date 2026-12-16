# SingleFlight

## 0.1.4

- Pass arguments directly to the bound operation in the basic SingleFlight API. This avoids creating a wrapper function for each new flight and preserves the difference between an omitted key and an explicit `undefined`.

## 0.1.3

- Release the basic operation callback after it returns, so a long-running promise can release data captured by the callback.
- Use one callback per Abortable observer for both cancellation and completion. Each caller still gets an independent promise.

## 0.1.2

- Delay allocating the listener set until the first caller with an abort signal joins. Each call still gets its own promise.

## 0.1.1

- When the last caller cancels an abortable flight, detach its completion callback so an externally held, pending promise no longer keeps the key and other flights alive. Late rejections are still handled.

## 0.1.0

- Share one pending operation per key. A settled operation releases its key on success or failure.
- Import the abortable entry for independent cancellation. Forward its shared signal to stop the transport when the last caller leaves.
- Ship ES2022 modules and TypeScript declarations with no runtime dependencies.
- The API matches 0.1.0-rc.3. Users of earlier candidates can follow the migration note below.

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
