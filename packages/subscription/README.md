[![AKARI Works — Subscription, part of Core](https://raw.githubusercontent.com/akariworks-dev/core/main/assets/subscription.svg)](https://akariworks.dev/core/subscription/)

[AKARI Works Core](https://akariworks.dev/core/) · [Guide](https://akariworks.dev/core/subscription/) · [API reference](https://akariworks.dev/core/subscription/#api) · [Source](https://github.com/akariworks-dev/core/tree/main/packages/subscription) · [MIT](https://github.com/akariworks-dev/core/blob/main/LICENSE)

```sh
npm install @akariworks/subscription
```

Deliver events synchronously to listeners in registration order. Runs on ES2022 in Node.js 24 and modern browsers.

```ts
import { createSubscription } from '@akariworks/subscription'

const totals = createSubscription<number>()
const header = totals.subscribe(n => console.log('Header', n))
const drawer = () => totals.subscribe(n => console.log('Drawer', n))
const close = drawer()
const checkout = totals.subscribe(n => console.log('Checkout', n))

close()
totals.emit(42) // Header 42, Checkout 42
const closeAgain = drawer() // waits for the next update
totals.emit(54) // Header 54, Checkout 54, Drawer 54

closeAgain()
checkout()
header()
```

- Each `subscribe` registers independently, even for the same callback. The returned function removes just that registration, once. After removal the handle releases its references to the source and the listener. Methods can be passed around without binding.
- Each `emit` takes a snapshot. It skips registrations removed before their turn. New registrations participate from the next emission, including a nested one. If A emits 11 while handling 10, B receives 11 before 10. There is no replay, batching or scheduling.
- A throwing listener does not prevent delivery to others. After delivery, `emit` rethrows a single error unchanged or an `AggregateError` in delivery order for several errors.
- Delivery during `onFirstSubscribe` can precede the return of `off`. Subscribing again during this hook throws. If startup throws, the registration is undone. The last registration is already removed when `onLastUnsubscribe` runs, even if cleanup throws. Hooks own any external resources and their cleanup.
- Hooks and listeners are synchronous. Returned promises are ignored. Handle asynchronous errors in the callback.

## Publishing the latest snapshot

```ts
import { createSubscription } from '@akariworks/subscription'

let state = { price: 30 }
const prices = createSubscription({ getSnapshot: () => state })
const stop = prices.subscribe(item => console.log(item.price.toFixed(2)))
state = { price: 42 }
prices.emit() // 42.00
stop()
```

With a `getSnapshot` source, TypeScript infers the event type and `emit()` takes no payload. Each call reads once and delivers the same value to every listener in that emission. A throwing getter stops that emission before delivery. Neither creating the subscription nor registering a listener reads the source by default. Use `getSnapshot()` directly for a current value.


## Reading a stable selection

```ts
import { createSubscription } from '@akariworks/subscription'
import { createSnapshotReader } from '@akariworks/subscription/reader'

let state = { price: 30 }
const source = createSubscription({ getSnapshot: () => state })
const view = createSnapshotReader({
  ...source,
  select: item => ({ label: item.price.toFixed(2) }),
})
const first = view.getSnapshot()
console.log(first === view.getSnapshot()) // true
const stop = view.subscribe(() => console.log(view.getSnapshot().label))
state = { price: 42 }
source.emit() // 42.00
stop()
```

Pass standalone `getSnapshot` and `subscribe` functions. Wrap methods that need `this`. Use immutable inputs and a pure selector.

Only a read runs the selector. Each reader caches one input by `Object.is` and its result (including `undefined` or a promise) or thrown error. A new input replaces both. A failed source read leaves the cache intact.

`subscribe` forwards every notification without its payload, even for equal results. The source controls timing and delivery errors. A detached `subscribe` retains the source registration function. The cache belongs to `getSnapshot`.

The source handle passes through unchanged. Let TypeScript infer it to keep `cancelPending()` or an async result. Prefer `satisfies SnapshotReader<string>` for a label. Annotating it as `SnapshotReader<string>` or supplying only input and output types defaults the handle to `() => void`, which can hide a promise.

Scope requires synchronous cleanup. Pass `subscribe` directly to `waitFor` to await cleanup. The `@akariworks/subscription/reader` types `SnapshotReader<Value, Stop>` and `ReaderOptions<Input, Output, Stop>` accept an optional handle type.

To skip unchanged selections, filter in the consumer.

## Releasing a group of registrations

```ts
import { createSubscription } from '@akariworks/subscription'
import { createScope } from '@akariworks/subscription/scope'

const changes = createSubscription<string>()
const view = createScope(({ defer }) => {
  defer(changes.subscribe(value => console.log(value)))
  const timer = setInterval(() => changes.emit('refresh'), 5000)
  defer(() => clearInterval(timer))
})
changes.emit('ready')
view.dispose()
```

`createScope(setup?)` rolls back acquired registrations if setup throws. Each `scope.defer(cleanup)` registers independently, even for the same callback. Call the returned function for early release or let `scope.dispose()` release it once. Repeated calls do nothing. Used release handles no longer retain the group.

Disposal sets `scope.closed` first, then runs remaining cleanups in reverse order. Late registrations run immediately. All cleanups run despite failures. One error propagates directly. Several produce an `AggregateError` in execution order. If setup and rollback both fail, the setup error comes first.

Setup and cleanup must be synchronous. Returning a thenable raises `TypeError`. Await async work separately. The subpath exports `Scope`.

## Waiting for a condition

```ts
import { createSubscription } from '@akariworks/subscription'
import { waitFor } from '@akariworks/subscription/wait-for'

const changes = createSubscription<void>()
let connected = false
const controller = new AbortController()
const waiting = waitFor({
  subscribe: changes.subscribe,
  ready: () => connected,
  signal: controller.signal,
})
connected = true
changes.emit()
await waiting
```

`waitFor({ ready, subscribe, signal })` resolves with `undefined` when `ready()` is true. It checks before subscribing, again after registration and on every later notification. Initial readiness skips registration. The second check catches changes during setup. Supply any `subscribe(notify)` returning a cleanup function.

Use a pure synchronous boolean predicate. A transient state between checks can be missed. Subscribe directly for event payloads.

Return cleanup immediately. Async registration rejects with `TypeError`. If a native promise later supplies cleanup, it still runs once. The helper never calls a custom `then` to start a lazy registration.

Cleanup may return a promise. Before cleanup, the wait removes its abort handler and detaches queued callbacks from the predicate and signal. The source must remove its listener. Later notifications and aborts are ignored. The wait settles after cleanup. A cleanup failure rejects the wait. If both fail, an `AggregateError` preserves the wait error first.

A failed check rejects the wait without interrupting delivery. A pre-aborted signal skips the initial check. Aborting rejects with the signal’s reason even if an earlier abort listener publishes a change. Synthetic abort events alone have no effect. This entry exports `WaitForOptions` and uses `AbortSignal.throwIfAborted()` when given a signal.

The main entry exports `Subscription<Event>`, `SubscriptionOptions`, `SnapshotOptions<Value>` and `SnapshotSubscription<Value>`.
