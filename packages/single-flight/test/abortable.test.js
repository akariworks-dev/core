import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import fc from 'fast-check'
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'

const { AbortController, AbortSignal } = globalThis

test('default parameters apply after joining by the supplied key', async () => {
  let calls = 0
  const { run } = createAbortableSingleFlight((page = 1, signal) => {
    calls++
    return { page, signal }
  })
  const [first, repeated, explicit] = await Promise.all([run(undefined), run(undefined), run(1)])
  assert.equal(first, repeated)
  assert.equal(first.page, 1)
  assert.equal(explicit.page, 1)
  assert.notEqual(first.signal, explicit.signal)
  assert.equal(calls, 2)
})

test('only the last cancellation aborts shared work across different caller schedules', async () => {
  const schedules = fc.array(fc.constantFrom('early', 'late', 'stay'), { minLength: 1, maxLength: 12 })
  await fc.assert(fc.asyncProperty(schedules, async actions => {
    const result = Promise.withResolvers()
    const inputs = actions.map(() => new AbortController())
    const calls = []
    const { run, getSignal } = createAbortableSingleFlight((key, signal) => {
      calls.push([key, signal])
      return result.promise
    })
    const outcomes = Promise.allSettled(inputs.map(({ signal }) => run(1, signal)))
    const shared = getSignal(1)
    assert.ok(shared)
    assert.deepEqual(calls, [])

    function cancel(stage) {
      for (const [i, action] of actions.entries()) {
        if (action === stage) inputs[i].abort(i)
      }
      assert.equal(shared.aborted, inputs.every(input => input.signal.aborted))
    }

    cancel('early')
    await Promise.resolve()
    const cancelledBeforeStart = actions.every(action => action === 'early')
    assert.deepEqual(calls, cancelledBeforeStart ? [] : [[1, shared]])
    cancel('late')

    const value = { id: 1 }
    result.resolve(value)
    for (const [i, outcome] of (await outcomes).entries()) {
      assert.deepEqual(getEventListeners(inputs[i].signal, 'abort'), [])
      if (actions[i] === 'stay') assert.equal(outcome.value, value)
      else assert.deepEqual(outcome, { status: 'rejected', reason: i })
    }
    assert.equal(getSignal(1), undefined)
  }))
})

test('cancellation rejects one caller immediately while a later failure reaches the other', async () => {
  const work = Promise.withResolvers()
  const owner = new AbortController()
  const { run, getSignal } = createAbortableSingleFlight(() => work.promise)
  const leaving = run('item', owner.signal)
  const remaining = run('item')
  const shared = getSignal('item')
  await Promise.resolve()

  owner.abort('left')
  assert.deepEqual(getEventListeners(owner.signal, 'abort'), [])
  // An already rejected call wins the race against an already resolved promise.
  await assert.rejects(Promise.race([leaving, Promise.resolve()]), reason => reason === 'left')
  assert.equal(getSignal('item'), shared)
  assert.equal(shared.aborted, false)

  const failure = new Error('offline')
  work.reject(failure)
  await assert.rejects(remaining, reason => reason === failure)
  assert.equal(getSignal('item'), undefined)
})

test('an aborted input never starts or joins a flight, even when its reason is null', async () => {
  const { run, getSignal } = createAbortableSingleFlight()
  const signal = AbortSignal.abort(null)
  await assert.rejects(run(1, assert.fail, signal), error => error === null)
  assert.equal(getSignal(1), undefined)
  const result = run(1, () => 10)
  const joined = run(1, assert.fail, signal)
  await assert.rejects(joined, error => error === null)
  assert.equal(await result, 10)
})

test('a caller without a signal keeps the operation alive, including a reentrant join', async () => {
  const { run, getSignal } = createAbortableSingleFlight()
  const controller = new AbortController()
  let joined
  const first = run('id', signal => {
    joined = run('id', assert.fail)
    controller.abort('left')
    assert.equal(signal.aborted, false)
    return 3
  }, controller.signal)
  await assert.rejects(first, error => error === 'left')
  assert.equal(await joined, 3)
  assert.equal(getSignal('id'), undefined)
})

test('a final abort releases the key before transport handlers re-enter and old work rejects', async () => {
  const { run, getSignal } = createAbortableSingleFlight()
  const old = Promise.withResolvers()
  const fresh = Promise.withResolvers()
  const last = new AbortController()
  let next
  const first = run(1, signal => {
    signal.addEventListener('abort', () => {
      assert.equal(getSignal(1), undefined)
      next = run(1, () => fresh.promise)
    })
    return old.promise
  }, last.signal)
  const original = getSignal(1)
  await Promise.resolve()
  const reason = new Error('left')
  last.abort(reason)
  assert.equal(original.reason, reason)
  assert.notEqual(getSignal(1), original)
  await assert.rejects(first, error => error === reason)
  old.reject(new Error('late'))
  await setImmediate()
  const joined = run(1, assert.fail)
  fresh.resolve('fresh')
  assert.deepEqual(await Promise.all([next, joined]), ['fresh', 'fresh'])
})

test('a thrown failure is shared, listeners are removed, and other keys stay independent', async () => {
  const failure = new Error('failed')
  const controller = new AbortController()
  const { run, getSignal } = createAbortableSingleFlight()
  const first = run(1, () => { throw failure }, controller.signal)
  const joined = run(1, assert.fail, controller.signal)
  const other = run('1', () => 3)
  assert.notEqual(joined, first)
  assert.notEqual(getSignal(1), getSignal('1'))
  await Promise.all([first, joined].map(call => assert.rejects(call, error => error === failure)))
  assert.deepEqual(getEventListeners(controller.signal, 'abort'), [])
  assert.equal(await other, 3)
  assert.equal(await run(1, () => 4), 4)
})

test('the factory rejects invalid operations and extra arguments', () => {
  assert.throws(() => createAbortableSingleFlight(null), TypeError)
  assert.throws(() => createAbortableSingleFlight(key => key, {}), TypeError)
  assert.throws(() => createAbortableSingleFlight(undefined, {}), TypeError)
})

test('a caller can normalize omitted keys before joining or inspecting work', async () => {
  const calls = []
  const flights = createAbortableSingleFlight((key, signal) => {
    calls.push(key)
    return { key, signal }
  })
  const load = (key = 1, signal) => flights.run(key, signal)
  const view = new AbortController()
  const abandoned = load(undefined, view.signal)
  const previous = flights.getSignal(1)
  view.abort('left')
  await assert.rejects(abandoned, error => error === 'left')
  assert.equal(previous.aborted, true)
  assert.equal(flights.getSignal(1), undefined)
  const fresh = load()
  const signal = flights.getSignal(1)
  const joined = load(1)
  const other = load(0)
  assert.equal(await fresh, await joined)
  assert.equal((await fresh).signal, signal)
  assert.equal((await other).key, 0)
  assert.deepEqual(calls, [1, 0])
})

test('a synthetic event cannot detach a caller or consume its real abort listener', async () => {
  const input = new AbortController()
  const flights = createAbortableSingleFlight(() => 1)
  const call = flights.run(1, input.signal)
  const shared = flights.getSignal(1)
  input.signal.dispatchEvent(new globalThis.Event('abort'))
  assert.equal(shared.aborted, false)
  input.abort('closed')
  await assert.rejects(call, reason => reason === 'closed')
  assert.equal(shared.reason, 'closed')
  assert.deepEqual(getEventListeners(input.signal, 'abort'), [])
})

test('an abandoned success cannot evict or resolve its pending replacement', async () => {
  const old = Promise.withResolvers()
  const next = Promise.withResolvers()
  const flights = createAbortableSingleFlight()
  const input = new AbortController()
  const abandoned = flights.run(1, () => old.promise, input.signal)
  await Promise.resolve()
  input.abort()
  await assert.rejects(abandoned, { name: 'AbortError' })
  const replacement = flights.run(1, () => next.promise)
  const current = flights.getSignal(1)
  old.resolve('old')
  await setImmediate()
  assert.equal(flights.getSignal(1), current)
  const joined = flights.run(1, assert.fail)
  next.resolve('new')
  assert.deepEqual(await Promise.all([replacement, joined]), ['new', 'new'])
})

test('new callers can join after the first caller leaves', async () => {
  const { run, getSignal } = createAbortableSingleFlight()
  const work = Promise.withResolvers()
  const owner = new AbortController()
  const first = run('item', () => work.promise, owner.signal)
  const second = run('item', assert.fail)
  const shared = getSignal('item')
  await Promise.resolve()

  owner.abort()
  await assert.rejects(first, { name: 'AbortError' })
  const third = run('item', assert.fail)
  assert.equal(getSignal('item'), shared)
  assert.equal(shared.aborted, false)

  work.resolve(42)
  assert.deepEqual(await Promise.all([second, third]), [42, 42])
  assert.equal(getSignal('item'), undefined)
})

test('callers keep their registration order when a cancellable caller joins', async () => {
  const { run } = createAbortableSingleFlight()
  const owner = new AbortController()
  const order = []
  const first = run('item', () => 42)
  const second = run('item', assert.fail, owner.signal)
  const last = run('item', assert.fail)
  assert.notEqual(first, last)

  await Promise.all([
    first.then(() => order.push('first')),
    second.then(() => order.push('second')),
    last.then(() => order.push('last')),
  ])
  assert.deepEqual(order, ['first', 'second', 'last'])
  assert.deepEqual(getEventListeners(owner.signal, 'abort'), [])
})

test('callers without signals stay active after the last cancellable caller leaves', async () => {
  const { run, getSignal } = createAbortableSingleFlight()
  const owner = new AbortController()
  const value = { id: 1 }
  const first = run('item', () => value)
  const shared = getSignal('item')
  const leaving = run('item', assert.fail, owner.signal)

  owner.abort('left')
  assert.equal(getSignal('item'), shared)
  assert.equal(shared.aborted, false)
  await assert.rejects(leaving, reason => reason === 'left')
  assert.equal(await first, value)
  assert.equal(getSignal('item'), undefined)
})

test('a failed operation without caller signals releases its key before a retry', async () => {
  const { run } = createAbortableSingleFlight()
  const failure = new Error('offline')
  const first = run('item', () => { throw failure })
  const joined = run('item', assert.fail)
  const retry = first.catch(() => run('item', () => 'fresh'))
  await assert.rejects(joined, error => error === failure)
  assert.equal(await retry, 'fresh')
})

test('synthetic abort events with result fields cannot settle a client', async () => {
  const flights = createAbortableSingleFlight()
  const gate = Promise.withResolvers()
  const input = new AbortController()
  const first = flights.run(1, () => gate.promise, input.signal)
  const second = flights.run(1, assert.fail)
  const event = Object.assign(new globalThis.Event('abort'), { value: 1, error: 'synthetic' })
  input.signal.dispatchEvent(event)
  assert.equal(getEventListeners(input.signal, 'abort').length, 1)
  await undefined
  input.abort(null)
  assert.equal(getEventListeners(input.signal, 'abort').length, 0)
  assert.equal(flights.getSignal(1).aborted, false)
  gate.resolve(event)
  const [cancelled, completed] = await Promise.allSettled([first, second])
  assert.deepEqual(cancelled, { status: 'rejected', reason: null })
  assert.equal(completed.status, 'fulfilled')
  assert.equal(completed.value, event)
})

test('client delivery preserves falsy outcomes and event identity', async () => {
  for (const payload of [undefined, null, false, 0, '', new globalThis.Event('abort')]) {
    for (const reject of [true, false]) {
      const input = new AbortController()
      const flights = createAbortableSingleFlight(() => {
        if (reject) throw payload
        return payload
      })
      const results = await Promise.allSettled([flights.run(1, input.signal), flights.run(1)])
      for (const result of results) {
        assert.equal(result.status, reject ? 'rejected' : 'fulfilled')
        assert.equal(reject ? result.reason : result.value, payload)
      }
      assert.equal(getEventListeners(input.signal, 'abort').length, 0)
      assert.equal(flights.getSignal(1), undefined)
    }
  }
})

test('resolving a client can cancel a later observer during delivery', async () => {
  const input = new AbortController()
  const flights = createAbortableSingleFlight()
  const value = {
    get then() {
      // The resolver reads then again for each client after the key is released.
      if (!flights.getSignal(1)) input.abort('during delivery')
      return undefined
    },
  }
  const first = flights.run(1, () => value, new AbortController().signal)
  const second = flights.run(1, assert.fail, input.signal)
  const third = flights.run(1, assert.fail)
  const results = await Promise.allSettled([first, second, third])
  assert.equal(results[0].value, value)
  assert.deepEqual(results[1], { status: 'rejected', reason: 'during delivery' })
  assert.equal(results[2].value, value)
  assert.equal(getEventListeners(input.signal, 'abort').length, 0)
  assert.equal(await flights.run(1, () => 42), 42)
})
