import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'

async function abandon() {
  const flights = createAbortableSingleFlight()
  const key = {}
  const other = {}
  const owner = new AbortController()
  const upstream = new Promise(() => {})
  const call = flights.run(key, () => upstream, owner.signal)
  const shared = flights.getSignal(key)
  flights.run(other, () => new Promise(() => {}))
  // Let the operation start and adopt the externally owned promise.
  await setImmediate()
  owner.abort()
  await assert.rejects(call, { name: 'AbortError' })
  assert.equal(flights.getSignal(key), undefined)
  assert.ok(shared.aborted)
  return { upstream, refs: [key, other, shared].map(value => new WeakRef(value)) }
}

const samples = await Promise.all(Array.from({ length: 100 }, abandon))
for (let i = 0; i < 5; i++) {
  await setImmediate()
  global.gc()
}
const survivors = samples[0].refs.map((_, i) => samples.filter(sample => sample.refs[i].deref()).length)
// Keep the unfinished operations reachable through the last collection.
for (const sample of samples) assert.ok(sample.upstream instanceof Promise)
console.log('Retained keys, unrelated keys and shared signals', survivors)
assert.deepEqual(survivors, [0, 0, 0])
