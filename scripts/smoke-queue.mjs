import assert from 'node:assert/strict'
import * as queue from '@akariworks/queue'

const { createKeyedQueue, createQueue } = queue

const serial = createQueue()
const log = []
const first = serial.enqueue(() => log.push('draft'))
const second = serial.enqueue(() => log.push('published'))
await serial.drain()
assert.deepEqual(log, ['draft', 'published'])
assert.deepEqual(await Promise.all([first, second]), [1, 2])

const edits = createKeyedQueue()
const gate = Promise.withResolvers()
const pending = edits.enqueue('a', () => gate.promise)
assert.equal(edits.hasPending('a'), true)
assert.equal(await edits.enqueue('b', () => 42), 42)
gate.resolve()
await pending
assert.equal(edits.hasPending('a'), false)

// The verification workflow can also install the original release.
if (process.env.VERSION !== '0.1.0') {
  const draft = queue.bindQueue(edits, 'draft')
  const order = []
  const before = edits.enqueue('draft', () => order.push('first'))
  const after = draft.enqueue(() => order.push('second'))
  await draft.drain()
  assert.deepEqual(order, ['first', 'second'])
  assert.deepEqual(await Promise.all([before, after]), [1, 2])
  assert.equal(edits.hasPending('draft'), false)
}
