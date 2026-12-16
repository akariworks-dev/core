import assert from 'node:assert/strict'
import fc from 'fast-check'
import { test } from 'node:test'
import { createSubscription } from '@akariworks/subscription'

test('snapshot delivery reads once per emit and shares the captured value during nested changes', () => {
  let state = { price: 42 }
  let calls = 0
  const { getSnapshot, emit, subscribe } = createSubscription({
    getSnapshot() { calls++; return state },
  })
  const seen = []
  subscribe(value => {
    seen.push(value)
    if (value.price === 42) {
      state = { price: 30 }
      emit()
    }
  })
  subscribe(value => seen.push(value))
  assert.equal(calls, 0)
  emit()
  assert.equal(calls, 2)
  assert.deepEqual(seen.map(item => item.price), [42, 30, 30, 42])
  assert.equal(seen[0], seen[3])
  assert.equal(getSnapshot(), state)
})

test('a snapshot read can fail during startup without retaining the listener', () => {
  assert.throws(() => createSubscription({ getSnapshot: 42 }), TypeError)
  let ready = false
  const events = createSubscription({
    getSnapshot() {
      if (!ready) throw new Error('not ready')
      return undefined
    },
    onFirstSubscribe() { events.emit() },
  })
  assert.throws(() => events.subscribe(assert.fail), /not ready/)
  ready = true
  const values = []
  events.subscribe(value => values.push(value))
  events.emit()
  assert.deepEqual(values, [undefined, undefined])
})

test('first and last registrations delimit a lifetime, even for the same listener', () => {
  const calls = []
  const { subscribe, emit } = createSubscription({
    onFirstSubscribe() { calls.push('start'); emit('ready') },
    onLastUnsubscribe() { calls.push('stop') },
  })
  const listener = value => calls.push(value)
  const a = subscribe(listener)
  const b = subscribe(listener)
  emit('both')
  a()
  a()
  emit('one')
  b()
  b()
  emit('none')
  subscribe(listener)()
  assert.deepEqual(calls, ['start', 'ready', 'both', 'both', 'one', 'stop', 'start', 'ready', 'stop'])
})

test('removal takes effect immediately, additions start at the next (even nested) emit', () => {
  const events = createSubscription()
  const calls = []
  events.subscribe(value => {
    calls.push('first ' + value)
    if (value === 1) {
      remove()
      events.subscribe(next => calls.push('added ' + next))
      events.emit(2)
    }
  })
  const remove = events.subscribe(() => assert.fail('removed'))
  events.subscribe(value => calls.push('last ' + value))
  events.emit(1)
  assert.deepEqual(calls, ['first 1', 'first 2', 'last 2', 'added 2', 'last 1'])
})

test('all listeners run before reporting one or more failures in order', () => {
  const events = createSubscription()
  const a = new Error('a')
  const b = new Error('b')
  let calls = 0
  events.subscribe(() => { throw a })
  events.subscribe(() => { calls++ })
  const off = events.subscribe(() => { throw b })
  assert.throws(() => events.emit(1), error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [a, b])
    return true
  })
  off()
  assert.throws(() => events.emit(2), error => error === a)
  assert.equal(calls, 2)
})

test('a failed start rolls back registration and a failed stop leaves no listeners', () => {
  let starts = 0
  let stops = 0
  const events = createSubscription({
    onFirstSubscribe() {
      if (++starts === 1) events.subscribe(() => {})
    },
    onLastUnsubscribe() {
      if (++stops === 1) throw new Error('stop')
    },
  })
  const listener = () => assert.fail('leaked listener')
  assert.throws(() => events.subscribe(listener), /during onFirstSubscribe/)
  events.emit()
  const off = events.subscribe(listener)
  assert.throws(off, /stop/)
  off()
  events.emit()
  events.subscribe(listener)()
  assert.equal(starts, 3)
  assert.equal(stops, 2)
})

test('a sole listener can replace itself before a nested emission and still throw', () => {
  const events = createSubscription()
  const seen = []
  const failure = new Error('listener failed')
  const stop = events.subscribe(value => {
    seen.push(value)
    stop()
    events.subscribe(next => seen.push(next))
    events.emit(2)
    throw failure
  })
  assert.throws(() => events.emit(1), error => error === failure)
  events.emit(3)
  assert.deepEqual(seen, [1, 2, 3])
})

test('shrinking then expanding during delivery preserves the outer snapshot', () => {
  const { subscribe, emit } = createSubscription()
  const seen = []
  function listener(value) {
    assert.equal(this, undefined)
    seen.push('a' + value)
    if (value !== 1) return
    remove()
    const duplicate = subscribe(listener)
    remove()
    emit(2)
    duplicate()
  }
  subscribe(listener)
  const remove = subscribe(() => assert.fail('removed before its turn'))
  emit(1)
  emit(3)
  assert.deepEqual(seen, ['a1', 'a2', 'a2', 'a3'])
})

test('restarting from the last unsubscribe isolates previous removal handles', () => {
  const seen = []
  let restart = true
  const { subscribe, emit } = createSubscription({
    onLastUnsubscribe() {
      if (!restart) return
      restart = false
      subscribe(value => seen.push(value))
    },
  })
  const a = subscribe(assert.fail)
  const b = subscribe(assert.fail)
  b()
  a()
  a()
  b()
  emit(1)
  assert.deepEqual(seen, [1])
})

test('a cached delivery order survives nested replacement of its middle registration', () => {
  const { subscribe, emit } = createSubscription()
  const seen = []
  subscribe(value => {
    seen.push('a' + value)
    if (value === 1) {
      middle()
      subscribe(next => seen.push('d' + next))
      emit(2)
    }
  })
  const middle = subscribe(value => seen.push('b' + value))
  const last = subscribe(value => seen.push('c' + value))
  emit(0)
  emit(1)
  last()
  emit(3)
  assert.deepEqual(seen, ['a0', 'b0', 'c0', 'a1', 'a2', 'c2', 'd2', 'c1', 'a3', 'd3'])
})

test('nested failures remain grouped and even falsy thrown values reach the caller', () => {
  const { emit, subscribe } = createSubscription()
  const seen = []
  subscribe(depth => {
    if (!depth) emit(1)
    else throw undefined
  })
  subscribe(depth => { throw depth ? null : false })
  subscribe(depth => seen.push(depth))
  assert.throws(() => emit(0), error => {
    assert.ok(error instanceof AggregateError)
    assert.equal(error.errors.length, 2)
    assert.ok(error.errors[0] instanceof AggregateError)
    assert.deepEqual(error.errors[0].errors, [undefined, null])
    assert.equal(error.errors[1], false)
    return true
  })
  assert.deepEqual(seen, [1, 0])
})

test('a last listener can restart and reuse the spent handle inside the hook', () => {
  let off
  const seen = []
  const events = createSubscription({
    onLastUnsubscribe() {
      events.subscribe(value => seen.push(value))
      off()
      events.emit('nested')
      throw new Error('stop')
    },
  })
  off = events.subscribe(assert.fail)
  assert.throws(off, /stop/)
  off()
  events.emit('later')
  assert.deepEqual(seen, ['nested', 'later'])
})

test('mixed subscriptions and repeated removals follow an ordered registration model', () => {
  const operation = fc.record({
    add: fc.boolean(),
    index: fc.nat(1000),
    listener: fc.nat(4),
  })
  fc.assert(fc.property(fc.array(operation, { minLength: 10, maxLength: 100 }), steps => {
    const actual = []
    const listeners = Array.from({ length: 5 }, (_, i) => () => actual.push(i))
    const events = createSubscription()
    const stops = []
    const active = new Map()
    for (const { add, index, listener } of steps) {
      if (add || !stops.length) {
        active.set(stops.length, listener)
        stops.push(events.subscribe(listeners[listener]))
      } else {
        const id = index % stops.length
        active.delete(id)
        stops[id]()
      }
      actual.length = 0
      events.emit()
      assert.deepEqual(actual, [...active.values()])
    }
  }))
})
