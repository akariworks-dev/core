import assert from 'node:assert/strict'
import { createBatcher } from '@akariworks/batch'

const jobs = []
const { batch, schedule, subscribe } = createBatcher({ schedule: job => jobs.push(job) })
const seen = []
const render = () => seen.push('render')
let signal
const stop = subscribe(notify => {
  signal = notify
  return () => seen.push('stop')
}, () => seen.push('view'))
batch(() => {
  schedule(render)
  signal()
  batch(() => schedule(render))
  assert.equal(stop.cancelPending(), true)
  signal()
})
assert.equal(jobs.length, 1)
jobs[0]()
assert.equal(stop(), false)
assert.deepEqual(seen, ['render', 'view', 'stop'])

// A failed scheduler must leave the work available without letting its stale
// flush deliver a later request. The earlier candidate stranded this queue.
const requests = []
const delivered = []
const views = createBatcher({
  schedule(flush) {
    requests.push(flush)
    if (requests.length === 1) return Promise.resolve()
  },
})
assert.throws(() => views.schedule(() => delivered.push(1)), TypeError)
views.schedule(() => delivered.push(2))
requests[0]()
assert.deepEqual(delivered, [])
requests[1]()
assert.deepEqual(delivered, [1, 2])

const detach = views.subscribe(() => () => Promise.resolve(), render)
assert.throws(detach, TypeError)
assert.equal(detach(), false)
