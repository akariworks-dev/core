import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { createSubscription } from '@akariworks/subscription'
import { createScope } from '@akariworks/subscription/scope'
import { createSnapshotReader } from '@akariworks/subscription/reader'
import { waitFor } from '@akariworks/subscription/wait-for'

assert.ok(global.gc, 'Use node --expose-gc')
async function retained(refs) {
  for (let i = 0; i < 4; i++) {
    await setImmediate()
    global.gc()
  }
  return refs.filter(ref => ref.deref()).length
}

function detached(api, kind, refs) {
  const owner = kind === 'events' ? api.createSubscription() : api.createScope()
  const register = owner.subscribe ?? owner.defer
  const stop = register(() => {})
  const sibling = () => {}
  refs.push(new WeakRef(sibling))
  register(sibling)
  stop()
  return stop
}

for (const kind of ['events', 'scope']) {
  const refs = []
  const handles = Array.from({ length: 1000 }, () => detached({ createSubscription, createScope }, kind, refs))
  assert.equal(await retained(refs), 0)
  for (const stop of handles) stop()
}

const refs = []
const source = createSubscription()
function churn() {
  const stops = Array.from({ length: 100_000 }, (_, i) => {
    const listener = () => i
    if (i % 100 === 0) refs.push(new WeakRef(listener))
    return source.subscribe(listener)
  })
  source.emit()
  for (const stop of stops) stop()
}
churn()
assert.equal(await retained(refs), 0)
source.emit()
console.log('released listeners retained', 0, 'of', refs.length)

let state = {}
const reader = createSnapshotReader({ ...source, getSnapshot: () => state, select: value => ({ value }) })
const selections = []
for (let i = 0; i < 1000; i++) {
  state = { i }
  selections.push(new WeakRef(reader.getSnapshot()))
}
assert.equal(await retained(selections), 1)
assert.equal(reader.getSnapshot().value, state)

const waits = []
const controllers = Array.from({ length: 1000 }, () => new AbortController())
let checks = 0
function cancel(controller) {
  const ready = () => { checks++; return false }
  waits.push(new WeakRef(ready))
  const pending = waitFor({ ready, subscribe: source.subscribe, signal: controller.signal })
  assert.equal(getEventListeners(controller.signal, 'abort').length, 1)
  controller.abort('stop')
  return assert.rejects(pending, error => error === 'stop')
}
await Promise.all(controllers.map(cancel))
assert.equal(await retained(waits), 0)
for (const { signal } of controllers) assert.equal(getEventListeners(signal, 'abort').length, 0)
source.emit()
assert.equal(checks, 2000)
console.log('one cached selection, no cancelled predicates or abort handlers retained')
