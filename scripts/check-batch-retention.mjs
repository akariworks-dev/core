import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { createBatcher } from '@akariworks/batch'

function noop() {}
function sample(createBatcher, kind) {
  let retained
  const batcher = createBatcher({ schedule(job) {
    if (retained) return
    retained = job
    if (kind === 'failed flush') throw Error('host')
  } })
  if (kind === 'failed registration') {
    assert.throws(() => batcher.subscribe(signal => {
      retained = signal
      throw Error('source')
    }, noop), /source/)
  } else if (kind === 'spent flush') {
    batcher.schedule(noop)
    retained()
  } else if (kind === 'failed flush') {
    assert.throws(() => batcher.schedule(noop), /host/)
  } else {
    const stop = batcher.subscribe(() => noop, noop)
    stop()
    retained = kind === 'stop' ? stop : stop.cancelPending
  }
  const sibling = () => {}
  batcher.schedule(sibling)
  return { retained, ref: new WeakRef(sibling) }
}

for (const kind of ['stop', 'cancelPending', 'failed registration', 'spent flush', 'failed flush']) {
  const samples = Array.from({ length: 1000 }, () => sample(createBatcher, kind))
  for (let i = 0; i < 5; i++) {
    await setImmediate()
    global.gc()
  }
  const live = samples.filter(sample => sample.ref.deref()).length
  console.log(kind, 'retained', live)
  for (const sample of samples) sample.retained()
  assert.equal(live, 0)
}
