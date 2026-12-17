import assert from 'node:assert/strict'
import { createSubscription } from '@akariworks/subscription'
import { createSnapshotReader } from '@akariworks/subscription/reader'
import { createScope } from '@akariworks/subscription/scope'
import { waitFor } from '@akariworks/subscription/wait-for'

let snapshot = { online: false }
let stops = 0
const source = createSubscription({
  getSnapshot: () => snapshot,
  onLastUnsubscribe: () => { stops++ },
})
const reader = createSnapshotReader({ ...source, select: state => state.online })
const seen = []
const group = createScope(({ defer }) => {
  defer(reader.subscribe(() => seen.push(reader.getSnapshot())))
})
const done = waitFor({ subscribe: reader.subscribe, ready: reader.getSnapshot })
snapshot = { online: true }
source.emit()
await done
assert.equal(stops, 0)
group.dispose()
group.dispose()
source.emit()
assert.deepEqual(seen, [true])
assert.equal(stops, 1)
