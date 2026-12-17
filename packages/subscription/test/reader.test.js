import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSubscription } from '@akariworks/subscription'
import { createSnapshotReader } from '@akariworks/subscription/reader'

test('selection caches undefined, compares with Object.is and retains only one input', () => {
  let state
  const source = createSubscription({ getSnapshot: () => state })
  let calls = 0
  const { getSnapshot } = createSnapshotReader({
    ...source, select(value) { calls++; return value === undefined ? undefined : { value } },
  })
  for (state of [undefined, NaN, 0, -0, 0, undefined]) {
    const first = getSnapshot()
    assert.equal(getSnapshot(), first)
    assert.equal(first?.value, state)
  }
  assert.equal(calls, 6)
})

test('selector errors belong to one reader and are stable until the input changes', () => {
  let state = 0
  const source = createSubscription({ getSnapshot: () => state })
  const a = createSnapshotReader({
    ...source, select(value) {
      if (value === 0) throw new Error('incomplete')
      return value
    },
  })
  const b = createSnapshotReader({ ...source, select: value => value + 1 })
  let reason
  assert.throws(a.getSnapshot, error => { reason = error; return true })
  assert.throws(a.getSnapshot, error => error === reason)
  assert.equal(b.getSnapshot(), 1)
  state = 1
  assert.equal(a.getSnapshot(), 1)
  state = 0
  assert.throws(a.getSnapshot, error => error !== reason)
})

test('forward signals without computing, replaying or passing source event payloads', () => {
  const calls = []
  const events = createSubscription({
    onFirstSubscribe() { calls.push('start') },
    onLastUnsubscribe() { calls.push('stop') },
  })
  const { subscribe } = createSnapshotReader({
    getSnapshot: assert.fail, subscribe: events.subscribe, select: assert.fail,
  })
  const notify = (...args) => calls.push(args)
  const a = subscribe(notify)
  const b = subscribe(notify)
  events.emit('x')
  a()
  events.emit('y')
  b()
  b()
  events.emit('z')
  assert.deepEqual(calls, ['start', [], [], [], 'stop'])
  assert.throws(() => subscribe(null), TypeError)
})

test('a transient source failure leaves the cached selection intact', () => {
  let available = true
  const state = {}
  const source = createSubscription({
    getSnapshot() {
      if (!available) throw new Error('unavailable')
      return state
    },
  })
  const { getSnapshot } = createSnapshotReader({ ...source, select: value => ({ value }) })
  const first = getSnapshot()
  available = false
  assert.throws(getSnapshot, /unavailable/)
  available = true
  assert.equal(getSnapshot(), first)
})

test('a selector can throw the same falsy value it later returns', () => {
  for (const reason of [undefined, null, false, 0, '']) {
    let fail = true
    let calls = 0
    const { getSnapshot } = createSnapshotReader({
      getSnapshot: () => fail,
      subscribe: assert.fail,
      select(reject) {
        calls++
        if (reject) throw reason
        return reason
      },
    })
    for (let i = 0; i < 2; i++) assert.throws(getSnapshot, error => Object.is(error, reason))
    fail = false
    assert.equal(getSnapshot(), reason)
    assert.equal(getSnapshot(), reason)
    fail = true
    assert.throws(getSnapshot, error => Object.is(error, reason))
    assert.equal(calls, 3)
  }
})

test('detached methods keep independent registration and read semantics across a failed source read', () => {
  const events = createSubscription()
  const failure = {}
  let index = 0
  let calls = 0
  const { getSnapshot, subscribe } = createSnapshotReader({
    subscribe: events.subscribe,
    getSnapshot() {
      if (index === 1) throw new Error('offline')
      return index
    },
    select(value) {
      calls++
      if (!value) throw failure
      return { value }
    },
  })
  let notices = 0
  const stop = subscribe(() => { notices++ })
  assert.throws(getSnapshot, error => error === failure)
  index = 1
  events.emit()
  assert.throws(getSnapshot, /offline/)
  index = 0
  assert.throws(getSnapshot, error => error === failure)
  stop()
  events.emit()
  assert.equal(notices, 1)
  assert.equal(calls, 1)
  index = 2
  assert.deepEqual(getSnapshot(), { value: 2 })
  assert.equal(calls, 2)
})

test('a nested selection cannot pair the outer result with the inner input', () => {
  let state = 0
  let calls = 0
  const { getSnapshot } = createSnapshotReader({
    subscribe: createSubscription().subscribe,
    getSnapshot: () => state,
    select(value) {
      calls++
      if (value === 0) {
        state = 1
        assert.throws(getSnapshot, error => error === undefined)
        state = 0
      } else throw undefined
      return undefined
    },
  })
  assert.equal(getSnapshot(), undefined)
  assert.equal(getSnapshot(), undefined)
  assert.equal(calls, 2)
  state = 1
  assert.throws(getSnapshot, error => error === undefined)
  assert.equal(calls, 3)
})

test('a reader forwards each original handle, including its identity and cleanup result', () => {
  const handles = new Set()
  const { subscribe } = createSnapshotReader({
    getSnapshot: assert.fail,
    select: assert.fail,
    subscribe() {
      const stop = () => handles.delete(stop)
      handles.add(stop)
      return stop
    },
  })
  const a = subscribe(assert.fail)
  const b = subscribe(assert.fail)
  assert.ok(handles.has(a))
  assert.ok(handles.has(b))
  assert.equal(a(), true)
  assert.equal(a(), false)
  assert.deepEqual([...handles], [b])
  assert.equal(b(), true)
  assert.equal(handles.size, 0)
})
