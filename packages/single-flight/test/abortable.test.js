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

test('every subset of callers can leave before or after start without cancelling survivors', async () => {
  await fc.assert(fc.asyncProperty(
    fc.array(fc.constantFrom('early', 'late', 'stay'), { minLength: 1, maxLength: 12 }),
    async actions => {
      const result = Promise.withResolvers()
      const inputs = actions.map(() => new AbortController())
      const calls = []
      const { run, getSignal } = createAbortableSingleFlight((key, signal) => {
        calls.push([key, signal])
        return result.promise
      })
      const all = Promise.allSettled(inputs.map(({ signal }) => run(1, signal)))
      const shared = getSignal(1)
      assert.ok(shared)
      assert.deepEqual(calls, [])
      for (const stage of ['early', 'late']) {
        for (const [i, action] of actions.entries()) {
          if (action === stage) inputs[i].abort(i)
        }
        await Promise.resolve()
        assert.equal(shared.aborted, inputs.every(input => input.signal.aborted))
      }
      assert.deepEqual(calls, actions.every(action => action === 'early') ? [] : [[1, shared]])
      const value = { id: 1 }
      result.resolve(value)
      for (const [i, outcome] of (await all).entries()) {
        assert.deepEqual(getEventListeners(inputs[i].signal, 'abort'), [])
        if (actions[i] === 'stay') assert.equal(outcome.value, value)
        else assert.deepEqual(outcome, { status: 'rejected', reason: i })
      }
      assert.equal(getSignal(1), undefined)
    },
  ))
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
  assert.throws(() => createAbortableSingleFlight(null), TypeError)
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

test('the factory rejects extra arguments instead of silently ignoring options', () => {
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
  const active = !shared.aborted
  input.abort('closed')
  const [outcome] = await Promise.allSettled([call])
  assert.equal(active, true)
  assert.deepEqual(outcome, { status: 'rejected', reason: 'closed' })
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
  const joined = flights.run(1, () => 'unexpected')
  next.resolve('new')
  assert.deepEqual(await Promise.all([replacement, joined]), ['new', 'new'])
})
