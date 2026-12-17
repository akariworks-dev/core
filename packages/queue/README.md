[![AKARI Works — Queue, part of Core](https://raw.githubusercontent.com/akariworks-dev/core/main/assets/queue.svg)](https://akariworks.dev/core/queue/)

[AKARI Works Core](https://akariworks.dev/core/) · [Guide](https://akariworks.dev/core/queue/) · [API reference](https://akariworks.dev/core/queue/#api) · [Source](https://github.com/akariworks-dev/core/tree/main/packages/queue) · [MIT](https://github.com/akariworks-dev/core/blob/main/LICENSE)

```sh
npm install @akariworks/queue
```

Run operations one at a time in submission order. Works in Node.js 24 and modern ES2022 browsers with no runtime dependencies.

```ts
import { createQueue } from '@akariworks/queue'

const wait = (ms: number) =>
  new Promise<void>(done => setTimeout(done, ms))
const writes = createQueue()
const saved: string[] = []
function save(edit: string, ms: number) {
  return writes.enqueue(async () => {
    await wait(ms)
    saved.push(edit)
  })
}

await Promise.all([
  save('Note v1', 200),
  save('Note v2', 100),
  save('Plan v1', 100),
])
console.log(saved.join(' → '))
// Note v1 → Note v2 → Plan v1
```

- Pass a function that takes no arguments so work begins only when it reaches the front. The first operation starts in a microtask. A non-callable input rejects with a `TypeError` at its turn. Each submission runs once, even if the same function is queued twice. Work submitted from inside another task joins the tail.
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

const wait = (ms: number) =>
  new Promise<void>(done => setTimeout(done, ms))
const writes = createKeyedQueue<string>()
const saved: string[] = []
function save(file: string, rev: number, ms: number) {
  return writes.enqueue(file, async () => {
    await wait(ms)
    saved.push(file + ' v' + rev)
  })
}

await Promise.all([
  save('Note', 1, 200),
  save('Note', 2, 100),
  save('Plan', 1, 100),
])
console.log(saved.join(' → '))
// Plan v1 → Note v1 → Note v2
```

All guarantees apply per key. Operations for other keys can progress during a slow operation or a retry delay. Keys use `Map` equality, including object identity. `hasPending(key)` becomes true immediately on submission and stays true until the last operation for that key settles. The queue then releases the key, even after a failure. There is no global concurrency limit. To share a limit across keys, acquire a slot inside the operation, as in `edits.enqueue(id, () => limit(write))`. Tasks waiting behind the same key then consume no slots.

## Share one key with another library

Use `bindQueue(owner, key)` to give a serial consumer access to one key. Bind the object that implements your final policy, including any wrapper that limits, traces or schedules work.

```ts
import { bindQueue, createKeyedQueue, type Queue } from '@akariworks/queue'

const edits = createKeyedQueue<string>()
let ticket = 0
const tracked = {
  ...edits,
  enqueue<Result>(key: string, run: () => Result) {
    return Object.assign(edits.enqueue(key, run), { ticket: ++ticket })
  },
}

function createEditor<Fields>(writes: Queue<Fields>) {
  return {
    save: (revision: number) => writes.enqueue(async () => ({ revision })),
    whenSaved: writes.drain,
  }
}

const editor = createEditor(bindQueue(tracked, 'draft'))
const first = edits.enqueue('draft', () => 1)
const saved = editor.save(2)
await editor.whenSaved()
console.log(saved.ticket, await first, (await saved).revision) // 1 1 2
```

The owner only needs keyed `enqueue` and `drain`. Both must describe the same order. The view calls them on the supplied object and returns their original promises. It adds no scheduling, error handling or storage. A custom owner must provide the ordering and settlement guarantees your consumer needs. If a consumer only submits work, you can pass `{ enqueue: run => edits.enqueue('draft', run) }` directly.

Let TypeScript infer the view to keep extra submission fields such as `ticket` and the owner's checkpoint type. Explicitly annotating a view as `Queue` exposes the basic operations. The two optional type parameters in `Queue<Fields, Checkpoint>` and `KeyedQueue<Key, Fields, Checkpoint>` describe fields common to every submission and the full checkpoint promise. Use a typed forwarding function for key-specific overloads or fields whose types depend on the result. Built-in queues provide ordinary promises.

Two views for the same key share one sequence even when their objects differ. If a delivery task must enqueue and await a local save, use different keys for delivery and storage. View methods work detached across idle periods. A retained method keeps the owner and key reachable. The built-in queue keeps no registry of views. Separate tabs or processes need external coordination.

A checkpoint includes earlier submissions from **all** producers on that key. To close one producer, stop intake and observe its own submissions. A later write can already be running when a checkpoint resumes. Enqueue a read to give it an exclusive turn. Backlogs are unbounded. Waiting functions keep captured inputs until they start.

## Migrating from 0.1.0

Existing factory calls and implementations of `KeyedQueue<Key>` still work. Binding is optional. Active drains now return independent promises and can resume one microtask later. Avoid relying on promise identity or the order of unrelated microtasks. The declarations use `NoInfer`. The oldest tested compiler is TypeScript 5.4.5.

## Recover from a failed save

Check both results even if the first write fails. The next operation can run once the first settles.

```ts
import { createQueue } from '@akariworks/queue'

const writes = createQueue()
const first = writes.enqueue(() => {
  throw new Error('Note v1 failed')
})
const second = writes.enqueue(() => 'Note v2 saved')
const results = await Promise.allSettled([first, second])
for (const result of results) {
  console.log(result.status === 'fulfilled'
    ? result.value
    : result.reason.message)
}
// Note v1 failed
// Note v2 saved
```
