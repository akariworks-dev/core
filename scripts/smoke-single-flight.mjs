import assert from 'node:assert/strict'
import { createSingleFlight } from '@akariworks/single-flight'
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'
const users = createSingleFlight(id => id)
const first = users.run(1)
assert.equal(first, users.run(1))
await first
assert.notEqual(first, users.run(1))
const shared = createAbortableSingleFlight(id => id)
const view = new AbortController()
const closed = shared.run(1, view.signal)
const open = shared.run(1)
view.abort('closed')
await assert.rejects(closed, error => error === 'closed')
assert.equal(await open, 1)
