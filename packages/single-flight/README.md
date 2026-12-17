[![AKARI Works — SingleFlight, part of Core](https://raw.githubusercontent.com/akariworks-dev/core/main/assets/single-flight.svg)](https://akariworks.dev/core/single-flight/)

[Core](https://akariworks.dev/core/) · [Interactive guide](https://akariworks.dev/core/single-flight/) · [API reference](https://akariworks.dev/core/single-flight/#api) · [AI & Agents](https://akariworks.dev/ai/#singleflight-integration) · [Source](https://github.com/akariworks-dev/core/tree/main/packages/single-flight) · [MIT](https://github.com/akariworks-dev/core/blob/main/LICENSE)

Share pending work by key within one instance. Runs on ES2022 in Node.js 24 and modern browsers. Upgrading from 0.1.4? See [migration](#migration-from-014).

```sh
npm install @akariworks/single-flight
```

## Share a promise

Create the instance once, outside the function that handles each request.

```ts
import { createSingleFlight } from '@akariworks/single-flight'

let requests = 0
const products = createSingleFlight(async (sku: string) => {
  requests++
  return { sku, cents: 350 }
})

const card = products.run('tea')
const chart = products.run('tea')
console.log(card === chart) // => true
console.log((await card).cents, requests) // => 350 1

await products.run('tea')
console.log(requests) // => 2
```

| What the caller needs | Entry | Call |
| --- | --- | --- |
| The exact same pending promise | Root | `run(key)` |
| A way to stop waiting independently | `/abortable` | `run(key, signal)` |
| The transport signal immediately, even before work starts | `/abortable` | `const { result, shared } = join(key, signal)` |

For a single operation with no key, use `createSingleFlight(flush).run` where `flush` takes no arguments. Wrap the method as `() => run()` when an event source supplies extra arguments. A bound root method rejects more than one argument with TypeError. An async wrapper also changes promise identity.

## Choose a key

Keys follow Map equality. Two objects with the same fields are different keys. Include every input that changes the result or permission to see it, or create separate instances per user. Lookups happen before parameter defaults. With `(page = 1) => page`, omitted and explicit undefined share a flight. An explicit 1 starts another. Normalize the page before calling run to combine those requests.

The first loader runs in a microtask. Capture mutable inputs before calling run if the operation needs their current values. A synchronous throw rejects the promise. Keep the loader independent of its own pending result. Waiting for that result, even through another key, can stall every caller.

## Independent cancellation

Pass the caller's signal to run. Forward the loader's shared signal to the transport. Closing the card leaves the chart's request active.

```ts
import { createAbortableSingleFlight, type FlightContext } from '@akariworks/single-flight/abortable'

const products = createAbortableSingleFlight(
  async ({ key, shared }: FlightContext<string>) => {
    shared.throwIfAborted()
    return { sku: key, cents: 350 }
  },
)

const view = new AbortController()
const card = products.run('tea', view.signal)
const chart = products.run('tea')
view.abort('closed')
console.log(await card.catch(reason => reason)) // => closed
console.log((await chart).cents) // => 350
```

Each call has its own promise. A caller without a signal stays until settlement. When the last caller leaves, the key becomes available immediately and the shared signal aborts with the last reason. If everyone leaves before start, the loader never runs. A transport that ignores cancellation can overlap its replacement. Guard writes to your cache against stale results. A timeout on the wait alone leaves the underlying work active.

## Choose the loader per call

When callers supply different loaders, give the instance a common key and value type. Only the first accepted loader runs. A later loader cannot change the pending outcome. Retry after settlement.

Use `number` to accept a price or a promise of one. If your loader always returns a promise, you can also use `ReturnType<typeof loadPrice>`. In either case the fulfillment callback receives the price.

```ts
import { createSingleFlight } from '@akariworks/single-flight'

const reads = createSingleFlight<string, number>()
const first = reads.run('tea', () => { throw Error('offline') })
const second = reads.run('tea', () => 350)
console.log(first === second) // => true
console.log(await second.catch(error => error.message)) // => offline
console.log(await reads.run('tea', () => 350)) // => 350
```

## Observe a particular operation

Use join when diagnostics or cleanup need the transport identity. It starts work on a miss. Read shared immediately. Await the handle for the value, or return its result field to forward a native promise without retaining the signal.

```ts
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'

const reads = createAbortableSingleFlight<string, number>()
const first = reads.join('tea', ({ shared }) => {
  shared.throwIfAborted()
  return 350
})
const next = reads.join('tea', () => 400)
console.log(first.shared === next.shared) // => true
console.log(first.result === next.result) // => false
console.log(await first, await next.result) // => 350 350
```

For a group of reads, pass the result promises to `Promise.all`. Use `ticket.result` in a race with a deadline too. Awaiting a handle adds a promise adoption step. Even a completed handle can lose a race against a ready deadline that its native result would win.

The handle implements PromiseLike. Call `ticket.then(...)` with its receiver. Use result for catch and finally. Returning a handle from an async function delivers the value. To preserve both fields, return the handle synchronously or wrap it in an object such as `{ ticket }`. Copying its fields with object spread drops the prototype method that makes it awaitable.

Both abortable methods take the optional caller signal last. A pre-aborted input rejects with its reason. Reusing the active operation's own signal to join itself rejects with TypeError. In either case join returns an undefined shared field and a rejected result. Other callers keep their original signals. Normal completion removes listeners without aborting the shared signal. Allow native abort events to reach the listeners.

## Composition

Use a plain promise when all consumers already have the same operation. Use a cache to reuse completed results or a queue to limit concurrency across keys. To count one queue slot per shared request, enqueue inside the loader. To share retries, put retry inside the loader too. Place per-view projections after run so one view's failure stays local.

## Migration from 0.1.4

- The root keeps its runtime behavior. If you choose a loader at runtime, pass a key accepted by every possible loader or narrow the choice first.
- Change a bound abortable loader from `(key, signal) => load(key, signal)` to `({ key, shared }: FlightContext<string>) => load(key, shared)`. Substitute your key type.
- Change an abortable per-call loader from `signal => load(signal)` to `({ shared }) => load(shared)`. Check broadly typed callbacks even if they still compile.
- Replace a run followed by `getSignal(key)` with a single join. There is no passive lookup. Keep only the result promise when you no longer need the signal.

ES2022 modules with no runtime dependencies. The abortable entry requires native AbortController and AbortSignal with reason and throwIfAborted.
