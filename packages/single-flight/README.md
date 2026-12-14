[![AKARI Works — SingleFlight, part of Core](https://raw.githubusercontent.com/akariworks-dev/core/main/assets/single-flight.svg)](https://akariworks.dev/core/single-flight/)

[Core](https://akariworks.dev/core/) · [Interactive guide](https://akariworks.dev/core/single-flight/) · [API reference](https://akariworks.dev/core/single-flight/#api) · [AI & Agents](https://akariworks.dev/ai/#singleflight-integration) · [Source](https://github.com/akariworks-dev/core/tree/main/packages/single-flight) · [MIT](https://github.com/akariworks-dev/core/blob/main/LICENSE)

Share one pending operation per key in a single instance. Runs on ES2022 in Node.js 24 and modern browsers.

```sh
npm install @akariworks/single-flight
```

```ts
import { createSingleFlight } from '@akariworks/single-flight'

const loadUser = async (id: number) => ({ id, name: 'Ada' })
const users = createSingleFlight(loadUser)
const first = users.run(1)
console.log(first === users.run(1)) // true
console.log((await first).name) // Ada
console.log(first === users.run(1)) // false
```

- The first operation starts in a microtask. Overlapping calls return the exact same promise, including calls from inside the operation. Do not await the same flight from itself.
- Keys follow `Map` equality. Object keys use identity. Include every input affecting the result or access rights in the key, or scope instances per user.
- Only the first callback runs. It owns retry and cancellation policy for everyone sharing the result. A synchronous throw becomes a rejection. Either outcome releases the key before callers resume.
- There is no settled-result cache, timeout or deduplication window. A never-settling operation retains its key. Supply a timeout at the operation boundary if needed.

## Choosing the operation

Pass a function to `createSingleFlight` to infer its parameter and resolved result. A function without arguments gives you `run()`. A function with a required or optional key gives you `run(key)` with the same parameter. Passing more than one argument to this method rejects with `TypeError`. Combine multiple inputs into one key.

The supplied key identifies the flight before JavaScript applies parameter defaults. With `createSingleFlight((page = 1) => page)`, `run()` and `run(undefined)` share a flight. Passing `run(1)` starts a separate flight.

```ts
import { createSingleFlight } from '@akariworks/single-flight'

const sync = createSingleFlight(async () => 3)
const flush = () => sync.run()
console.log(await flush()) // 3
```

Use the wrapper when a callback source passes extra arguments, such as a browser event or a Web Lock.

If different callers supply the work, use `createSingleFlight<Key, Value>()` and `run(key, operation)`. Specify one result type per instance because a caller can join an earlier operation. Without a result type or a bound operation TypeScript can only promise `unknown`.

The package exports `SingleFlight<Key, Value>` and `BoundSingleFlight<Args, Value>`.

## Independent cancellation

Import `createAbortableSingleFlight` from `@akariworks/single-flight/abortable` for operations with several owners. It requires the standard AbortController and AbortSignal APIs, including `throwIfAborted()`. The bound operation receives the key and an internal signal. Each call to `run(key, signal?)` returns its own promise.

```ts
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'

const profiles = createAbortableSingleFlight(async (id: number, signal) => {
  const response = await fetch('/profiles/' + id, { signal })
  return response.text()
})
const view = new AbortController()
const first = profiles.run(1, view.signal)
const second = profiles.run(1)
view.abort()
const [closed, open] = await Promise.allSettled([first, second])
console.log(closed.status, open.status) // rejected, fulfilled on a successful GET
```

Normalize default keys before calling `run` and `getSignal`. A parameter default inside the operation applies after lookup. Here both calls share page 1. For a single stream without a meaningful key, use `run(undefined, signal)` with a key typed as `undefined`.

```ts
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'

const pages = createAbortableSingleFlight((page: number, signal) => {
  signal.throwIfAborted()
  return { page }
})
const load = (page = 1, signal?: AbortSignal) => pages.run(page, signal)
const [first, explicit] = await Promise.all([load(), load(1)])
console.log(first === explicit, first.page.toFixed()) // true 1
```

- A pre-aborted input rejects with its reason without starting or joining work. Aborting a pending call removes just that caller. A caller without a signal stays until settlement.
- The last cancellation releases the key synchronously and aborts the shared signal with the last reason. If everyone leaves before the first microtask, the operation never runs. Forward the shared signal to interrupt work that has already started. Ignored aborts can leave old and new work running concurrently. A late outcome cannot reach a new flight.
- `getSignal(key)` exposes the current transport signal from registration to release, or `undefined` when idle. Normal completion releases the key and detaches caller listeners without aborting that signal. A completed side effect cannot be undone by cancellation.
- For work supplied at call time, use `createAbortableSingleFlight<Key, Value>()` and `run(key, start, signal?)`. Only the first `start(sharedSignal)` executes. The subpath exports `AbortableSingleFlight` and `BoundAbortableSingleFlight`.

Cancellation requires delivery of the native abort event. Do not suppress it with `stopImmediatePropagation()`. Dispatching a synthetic event without aborting the signal does not cancel a call.
