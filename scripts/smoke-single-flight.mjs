import assert from 'node:assert/strict'
import { createSingleFlight } from '@akariworks/single-flight'
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'
const users = createSingleFlight(id => id)
const first = users.run(1)
assert.equal(first, users.run(1))
await first
assert.notEqual(first, users.run(1))
// The verify workflow can also be run for a historical archive.
const modern = typeof createAbortableSingleFlight().join === 'function'
const shared = createAbortableSingleFlight(modern ? ({ key }) => key : id => id)
const view = new AbortController()
const closed = shared.run(1, view.signal)
const open = shared.run(1)
view.abort('closed')
await assert.rejects(closed, error => error === 'closed')
assert.equal(await open, 1)
if (modern) {
  const request = shared.join(2)
  assert.equal(request.shared.aborted, false)
  assert.equal(await request.result, 2)
  assert.equal(await request, 2)
}
