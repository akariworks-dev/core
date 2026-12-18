[![AKARI Works — Batch, part of Core](https://raw.githubusercontent.com/akariworks-dev/core/main/assets/batch.svg)](https://akariworks.dev/core/batch/)

[AKARI Works Core](https://akariworks.dev/core/) · [Guide](https://akariworks.dev/core/batch/) · [API reference](https://akariworks.dev/core/batch/#api) · [Source](https://github.com/akariworks-dev/core/tree/main/packages/batch) · [MIT](https://github.com/akariworks-dev/core/blob/main/LICENSE)

```sh
npm install @akariworks/batch
```

Group ordered notifications across nested synchronous updates. Runs in Node.js 24 and modern ES2022 browsers with no dependencies.

```ts
import { createBatcher } from '@akariworks/batch'

const { batch, schedule } = createBatcher()
const events: string[] = []
const notify = () => events.push('cart')
batch(() => {
  schedule(notify)
  batch(() => schedule(() => events.push('price')))
  schedule(notify)
})
console.log(events) // ['cart', 'price']
```

- `batch(work)` runs immediately and returns its result. Delivery waits for the outermost synchronous group to exit, even if the result is a pending promise.
- `schedule(callback)` queues each pending function once in first-seen order. A running function can rejoin at the tail. Avoid infinite feedback loops.
- Notifications run synchronously. Handle async errors inside the callback.
- A body failure still triggers delivery without rollback. All callbacks run. One delivery error propagates directly, several form an ordered `AggregateError`. If both body and delivery fail, an outer `AggregateError` contains those errors in that order. If delivery hides a returned native promise, Batch observes its rejection.

## Scheduling a flush

Delivery is immediate by default. To defer it, use `createBatcher({ schedule: queueMicrotask })`. Updates across an `await` can coalesce if they precede the flush.

Register synchronously or throw. Invoke the flush once, now or later. Dropping it blocks delivery. Deferred errors surface at invocation. Timer handles are fine.

Use `queueMicrotask` instead of `flush => Promise.resolve().then(flush)`. A returned native promise triggers TypeError and rejection handling. Failed or repeated flushes are inert. The next schedule or group exit retries pending work.

## Batching a subscription

Use `subscribe(register, listener)` to read current data at delivery. Other observers retain their own delivery policy.

```ts
import { createBatcher } from '@akariworks/batch'

const views = createBatcher({ schedule: queueMicrotask })
function observe(source: {
  getSnapshot(): number
  subscribe(notify: () => void): () => void
}) {
  const render = () => console.log(source.getSnapshot())
  const stop = views.subscribe(source.subscribe, render)
  return {
    refresh() {
      stop.cancelPending()
      render()
    },
    stop,
  }
}
```

- Register and clean up synchronously. Bind methods that need a receiver. Each registration has its own queue position even for the same listener. Signals coalesce and carry no payload. Subscribe directly for every intermediate value.
- `stop.cancelPending()` returns true if it removed this registration's pending signal. The host job can still run. A later signal rejoins at the tail.
- `stop()` also detaches once. It returns the same pending flag, then false on later calls. Cleanup errors propagate after detachment. Closed handles and expired flushes release the queue.
- Immediate delivery can precede the return from registration. A failed registration discards pending delivery and ignores late signals. The source owns partial cleanup.
- TypeScript rejects visible promise-like scheduler and cleanup results. Void annotations can hide them. Native promises from registration or cleanup trigger TypeError and rejection handling. Cleanup may finish later. Batch never calls custom thenables. For async cleanup, own the registration and group checks with `schedule`.

Exported types include `Batcher`, `BatchOptions` and `BatchUnsubscribe`.
