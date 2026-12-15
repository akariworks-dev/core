import assert from 'node:assert/strict'
import { createKeyedQueue, createQueue } from '@akariworks/queue'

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
