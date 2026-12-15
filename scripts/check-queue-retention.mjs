import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { createKeyedQueue } from '@akariworks/queue'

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
