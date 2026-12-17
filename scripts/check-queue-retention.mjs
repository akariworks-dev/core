import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { bindQueue, createKeyedQueue } from '@akariworks/queue'

const queue = createKeyedQueue()
async function submit(fail) {
  const key = {}
  const value = {}
  const result = queue.enqueue(key, () => {
    if (fail) throw value
    return value
  })
  const [outcome] = await Promise.allSettled([result])
  assert.equal(outcome.status, fail ? 'rejected' : 'fulfilled')
  assert.equal(queue.hasPending(key), false)
  return [new WeakRef(key), new WeakRef(value)]
}

const samples = await Promise.all(Array.from({ length: 100 }, (_, i) => submit(i % 2)))
for (let i = 0; i < 5; i++) {
  await setImmediate()
  global.gc()
}
for (const ref of samples.flat()) assert.equal(ref.deref(), undefined)
assert.equal(await queue.enqueue({}, () => 42), 42)

const first = Promise.withResolvers()
const second = Promise.withResolvers()
const checkpoints = []
const control = {}
const sample = new WeakRef(control)

function submitPending(key, gate) {
  const payload = { gate }
  const operation = () => payload.gate.promise
  queue.enqueue(key, operation)
  checkpoints.push(queue.drain(key))
  return new WeakRef(payload)
}

function pair() {
  const key = {}
  return [new WeakRef(key), submitPending(key, first), submitPending(key, second)]
}

const pairs = Array.from({ length: 100 }, pair)
async function survivors() {
  for (let i = 0; i < 5; i++) {
    await setImmediate()
    global.gc()
  }
  assert.equal(sample.deref(), control)
  return [0, 1, 2].map(index => pairs.filter(pair => pair[index].deref()).length)
}

const active = await survivors()
first.resolve()
const next = await survivors()
second.reject(Error('offline'))
await Promise.all(checkpoints)
const finished = await survivors()
console.log(process.version, { active, next, finished })
assert.deepEqual(active, [100, 0, 100])
assert.deepEqual(next, [100, 0, 0])
assert.deepEqual(finished, [0, 0, 0])

// An escaped method owns the key until the consumer drops it.
function keepView() {
  const key = {}
  return { ref: new WeakRef(key), drain: bindQueue(queue, key).drain }
}
const views = Array.from({ length: 100 }, keepView)
await survivors()
for (const view of views) {
  assert.ok(view.ref.deref())
  checkpoints.push(view.drain())
  view.drain = undefined
}
await survivors()
for (const view of views) assert.equal(view.ref.deref(), undefined)
