import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'

async function abandonFlight() {
  const flights = createAbortableSingleFlight()
  const key = {}
  const otherKey = {}
  const owner = new AbortController()
  const upstream = new Promise(() => {})
  let started = false
  const call = flights.run(key, () => {
    started = true
    return upstream
  }, owner.signal)
  const sharedSignal = flights.getSignal(key)
  flights.run(otherKey, () => new Promise(() => {}))

  // Cancelling before the operation starts would bypass the retention bug.
  await setImmediate()
  assert.ok(started)
  owner.abort()
  await assert.rejects(call, { name: 'AbortError' })
  assert.equal(flights.getSignal(key), undefined)
  assert.ok(sharedSignal.aborted)
  assert.ok(flights.getSignal(otherKey))

  return {
    upstream,
    key: new WeakRef(key),
    otherKey: new WeakRef(otherKey),
    sharedSignal: new WeakRef(sharedSignal),
  }
}

async function leaveSharedFlight() {
  const flights = createAbortableSingleFlight()
  const owner = new AbortController()
  const first = flights.run('shared', () => new Promise(() => {}), owner.signal)
  const remaining = flights.run('shared', assert.fail)
  await setImmediate()
  owner.abort()
  await assert.rejects(first, { name: 'AbortError' })
  return { flights, remaining, callerSignal: new WeakRef(owner.signal) }
}

const shared = await Promise.all(Array.from({ length: 100 }, leaveSharedFlight))
const samples = await Promise.all(Array.from({ length: 100 }, abandonFlight))
for (let i = 0; i < 5; i++) {
  await setImmediate()
  global.gc()
}

function retained(samples, field) {
  return samples.filter(sample => sample[field].deref() !== undefined).length
}

const survivors = {
  callerSignals: retained(shared, 'callerSignal'),
  keys: retained(samples, 'key'),
  unrelatedKeys: retained(samples, 'otherKey'),
  sharedSignals: retained(samples, 'sharedSignal'),
}
// Keep the unfinished operations reachable through the last collection.
for (const sample of samples) assert.ok(sample.upstream instanceof Promise)
for (const sample of shared) {
  assert.equal(sample.flights.getSignal('shared').aborted, false)
  assert.ok(sample.remaining instanceof Promise)
}
console.log('Retained after cancellation', survivors)
assert.deepEqual(survivors, { callerSignals: 0, keys: 0, unrelatedKeys: 0, sharedSignals: 0 })
