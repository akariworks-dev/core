[![AKARI Works — Queue, part of Core](https://raw.githubusercontent.com/akariworks-dev/core/main/assets/queue.svg)](https://akariworks.dev/core/queue/)

[AKARI Works Core](https://akariworks.dev/core/) · [Guide](https://akariworks.dev/core/queue/) · [API reference](https://akariworks.dev/core/queue/#api) · [Source](https://github.com/akariworks-dev/core/tree/main/packages/queue) · [MIT](https://github.com/akariworks-dev/core/blob/main/LICENSE)

```sh
npm install @akariworks/queue
```

Run operations one at a time in submission order. Works in Node.js 24 and modern ES2022 browsers with no runtime dependencies.

```ts
import { createQueue } from '@akariworks/queue'

const writes = createQueue()
const log: string[] = []
const first = writes.enqueue(async () => log.push('draft'))
const second = writes.enqueue(() => log.push('published'))
await writes.drain()
console.log(log) // ['draft', 'published']
console.log(await Promise.all([first, second])) // [1, 2]
```

- Pass a function so work begins only when it reaches the front. The first operation starts in a microtask. Each submission runs once, even if the same function is queued twice. Work submitted from inside another task joins the tail.
- `enqueue(operation)` returns a promise for that operation's own result. A synchronous throw or rejected promise rejects only that submission, preserving the original error. The next operation waits for settlement, including any asynchronous work returned by the function.
- `drain()` fulfills with `undefined` when all work submitted before the call has settled. Later submissions do not extend the wait. They may already be running when the wait ends. To read between writes, enqueue the read itself. Check each submission's promise to observe failures.
- Each instance owns an independent queue. A task that never settles blocks its successors. Inside a task, avoid awaiting a later task or a drain on the same queue because both depend on the current task finishing. The caller owns cancellation, timeouts, retries and limits on pending work.

## Stop waiting without reordering writes

Race the submission against a deadline outside the queue. Keep the full write promise in the queue so later writes wait for it.

```ts
import { createQueue } from '@akariworks/queue'

const writes = createQueue()
function save(write: () => Promise<void>, deadline: Promise<void>) {
  const saved = writes.enqueue(write)
  const status = Promise.race([
    saved.then(() => 'saved' as const),
    deadline.then(() => 'still pending' as const),
  ])
  return { status, saved }
}
```

Observe `saved` for the final outcome, including late failures. A timeout inside the operation can let writes overlap.

## Independent keys

Use `createKeyedQueue<Key>()` when ordering matters within each group.

```ts
import { createKeyedQueue } from '@akariworks/queue'

const edits = createKeyedQueue<number>()
const log: string[] = []
const a = edits.enqueue(1, () => log.push('A'))
const b = edits.enqueue(1, () => log.push('B'))
const c = edits.enqueue(2, () => log.push('C'))
await edits.drain(1) // A and B have finished, in that order.
await Promise.all([a, b, c])
```

All guarantees apply per key. Operations for other keys can progress during a slow operation or a retry delay. Keys use `Map` equality, including object identity. `hasPending(key)` becomes true immediately on submission and stays true until the last operation for that key settles. The queue then releases the key, even after a failure. There is no global concurrency limit. To share a limit across keys, acquire a slot inside the operation, as in `edits.enqueue(id, () => limit(write))`. Tasks waiting behind the same key then consume no slots.

The package exports `Queue` and `KeyedQueue<Key>`.
