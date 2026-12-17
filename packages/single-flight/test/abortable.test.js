import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import fc from 'fast-check'
import { createSingleFlight } from '@akariworks/single-flight'
import { createAbortableSingleFlight } from '@akariworks/single-flight/abortable'

const { AbortController, AbortSignal } = globalThis

test('default parameters apply after joining by the supplied key', async () => {
  let calls = 0
  const { run } = createAbortableSingleFlight(({ key: page = 1, shared: signal }) => {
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
    const { join } = createAbortableSingleFlight(({ key, shared: signal }) => {
      calls.push([key, signal])
      return result.promise
    })
    const callers = inputs.map(({ signal }) => join(1, signal))
    const outcomes = Promise.allSettled(callers.map(caller => caller.result))
    const shared = callers[0].shared
    assert.ok(callers.every(caller => caller.shared === shared))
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
    const fresh = join(1)
    assert.notEqual(fresh.shared, shared)
    await fresh.result
  }))
})

test('cancellation rejects one caller immediately while a later failure reaches the other', async () => {
  const work = Promise.withResolvers()
  const owner = new AbortController()
  const { join } = createAbortableSingleFlight(() => work.promise)
  const { result: leaving, shared } = join('item', owner.signal)
  const remaining = join('item')
  await Promise.resolve()

  owner.abort('left')
  assert.deepEqual(getEventListeners(owner.signal, 'abort'), [])
  // An already rejected call wins the race against an already resolved promise.
  await assert.rejects(Promise.race([leaving, Promise.resolve()]), reason => reason === 'left')
  assert.equal(remaining.shared, shared)
  assert.equal(shared.aborted, false)

  const failure = new Error('offline')
  work.reject(failure)
  await assert.rejects(remaining.result, reason => reason === failure)
})

test('an aborted input never starts or joins a flight, even when its reason is null', async () => {
  const { run, join } = createAbortableSingleFlight()
  const signal = AbortSignal.abort(null)
  const rejected = join(1, assert.fail, signal)
  await assert.rejects(rejected.result, error => error === null)
  assert.equal(rejected.shared, undefined)
  const result = run(1, () => 10)
  const joined = run(1, assert.fail, signal)
  await assert.rejects(joined, error => error === null)
  assert.equal(await result, 10)
})

test('a caller without a signal keeps the operation alive, including a reentrant join', async () => {
  const { run } = createAbortableSingleFlight()
  const controller = new AbortController()
  let joined
  const first = run('id', ({ shared: signal }) => {
    joined = run('id', assert.fail)
    controller.abort('left')
    assert.equal(signal.aborted, false)
    return 3
  }, controller.signal)
  await assert.rejects(first, error => error === 'left')
  assert.equal(await joined, 3)
  assert.equal(await run('id', () => 4), 4)
})

test('a final abort releases the key before transport handlers re-enter and old work rejects', async () => {
  const { run, join } = createAbortableSingleFlight()
  const old = Promise.withResolvers()
  const fresh = Promise.withResolvers()
  const last = new AbortController()
  let next
  const { result: first, shared: original } = join(1, ({ shared: signal }) => {
    signal.addEventListener('abort', () => {
      next = join(1, () => fresh.promise)
    })
    return old.promise
  }, last.signal)
  await Promise.resolve()
  const reason = new Error('left')
  last.abort(reason)
  assert.equal(original.reason, reason)
  assert.notEqual(next.shared, original)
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
  const { run, join } = createAbortableSingleFlight()
  const { result: first, shared } = join(1, () => { throw failure }, controller.signal)
  const joined = run(1, assert.fail, controller.signal)
  const other = join('1', () => 3)
  assert.notEqual(joined, first)
  assert.notEqual(shared, other.shared)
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
  const flights = createAbortableSingleFlight(({ key, shared: signal }) => {
    calls.push(key)
    return { key, signal }
  })
  const load = (key = 1, signal) => flights.join(key, signal)
  const view = new AbortController()
  const abandoned = load(undefined, view.signal)
  const previous = abandoned.shared
  view.abort('left')
  await assert.rejects(abandoned.result, error => error === 'left')
  assert.equal(previous.aborted, true)
  const fresh = load()
  const signal = fresh.shared
  assert.notEqual(signal, previous)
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
  const { result: call, shared } = flights.join(1, input.signal)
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
  const replacement = flights.join(1, () => next.promise)
  old.resolve('old')
  await setImmediate()
  const joined = flights.join(1, assert.fail)
  assert.equal(joined.shared, replacement.shared)
  next.resolve('new')
  assert.deepEqual(await Promise.all([replacement, joined]), ['new', 'new'])
})

test('new callers can join after the first caller leaves', async () => {
  const { run, join } = createAbortableSingleFlight()
  const work = Promise.withResolvers()
  const owner = new AbortController()
  const { result: first, shared } = join('item', () => work.promise, owner.signal)
  const second = run('item', assert.fail)
  await Promise.resolve()

  owner.abort()
  await assert.rejects(first, { name: 'AbortError' })
  const third = join('item', assert.fail)
  assert.equal(third.shared, shared)
  assert.equal(shared.aborted, false)

  work.resolve(42)
  assert.deepEqual(await Promise.all([second, third]), [42, 42])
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
  const { run, join } = createAbortableSingleFlight()
  const owner = new AbortController()
  const value = { id: 1 }
  const { result: first, shared } = join('item', () => value)
  const leaving = run('item', assert.fail, owner.signal)

  owner.abort('left')
  assert.equal(shared.aborted, false)
  await assert.rejects(leaving, reason => reason === 'left')
  assert.equal(await first, value)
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
  const { result: first, shared } = flights.join(1, () => gate.promise, input.signal)
  const second = flights.run(1, assert.fail)
  const event = Object.assign(new globalThis.Event('abort'), { value: 1, error: 'synthetic' })
  input.signal.dispatchEvent(event)
  assert.equal(getEventListeners(input.signal, 'abort').length, 1)
  await undefined
  input.abort(null)
  assert.equal(getEventListeners(input.signal, 'abort').length, 0)
  assert.equal(shared.aborted, false)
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
    }
  }
})

for (const kind of ['bound', 'unbound']) {
  function connect(start) {
    if (kind === 'bound') return createAbortableSingleFlight(({ shared }) => start(shared))
    const { run, join } = createAbortableSingleFlight()
    const load = ({ shared }) => start(shared)
    return {
      run: (key, signal) => run(key, load, signal),
      join: (key, signal) => join(key, load, signal),
    }
  }

  test(kind + ' / direct await and async forwarding wait for the caller outcome', async () => {
    const gate = Promise.withResolvers()
    const { join } = connect(() => gate.promise)
    const ticket = join('tea')
    const follower = join('tea')
    assert.equal(ticket.shared, follower.shared)
    assert.equal('shared' in ticket.result, false)
    assert.equal('then' in { ...ticket }, false)
    const forward = async () => follower
    let completed = 0
    const direct = (async () => {
      const value = await ticket
      completed++
      return value
    })()
    const forwarded = forward().then(value => { completed++; return value })
    await setImmediate()
    assert.equal(completed, 0)
    gate.resolve(42)
    assert.deepEqual(await Promise.all([direct, forwarded, ticket, ticket.result]), [42, 42, 42, 42])
    assert.equal(completed, 2)
  })

  test(kind + ' / await propagates individual cancellation, refusal and transport failure', async () => {
    const failure = Error('offline')
    const { join } = connect(() => { throw failure })
    const view = new AbortController()
    const leaving = join('tea', view.signal)
    const owner = join('tea')
    view.abort(null)
    const refused = join('tea', view.signal)
    const read = async ticket => await ticket
    assert.deepEqual(await Promise.allSettled([read(leaving), read(refused), read(owner)]), [
      { status: 'rejected', reason: null },
      { status: 'rejected', reason: null },
      { status: 'rejected', reason: failure },
    ])
    assert.equal(owner.shared.aborted, false)
    assert.equal(refused.shared, undefined)
  })

  test(kind + ' / a refused caller cannot inspect a live operation', async () => {
    const starts = []
    const { run, join } = connect(shared => { starts.push(shared); return 42 })
    const pending = run('tea')
    const refused = join('tea', AbortSignal.abort('closed'))
    const accepted = join('tea')
    assert.equal(refused.shared, undefined)
    assert.ok(accepted.shared)
    await assert.rejects(refused.result, reason => reason === 'closed')
    assert.deepEqual(await Promise.all([pending, accepted.result]), [42, 42])
    assert.deepEqual(starts, [accepted.shared])
  })

  test(kind + ' / a transport cannot count itself as a caller', async () => {
    const owner = new AbortController()
    const { join, run } = connect(() => assert.fail('abandoned before start'))
    const first = join('tea', owner.signal)
    const refused = join('tea', first.shared)
    const other = join('milk', first.shared)
    assert.equal(refused.shared, undefined)
    assert.ok(other.shared)
    assert.notEqual(other.shared, first.shared)
    const rejected = [
      assert.rejects(refused.result, TypeError),
      assert.rejects(run('tea', first.shared), TypeError),
      assert.rejects(first.result, error => error === 'left'),
      assert.rejects(other.result, error => error === 'left'),
    ]
    owner.abort('left')
    assert.equal(first.shared.reason, 'left')
    assert.equal(other.shared.reason, 'left')
    await Promise.all(rejected)
    await assert.rejects(run('tea', first.shared), error => error === 'left')
  })

  test(kind + ' / observing the same key without waiting does not block completion', async () => {
    let observer
    const { join } = connect(() => {
      observer = join('tea')
      return 42
    })
    const first = join('tea')
    assert.equal(await first.result, 42)
    assert.equal(observer.shared, first.shared)
    assert.equal(await observer.result, 42)
  })

  test(kind + ' / late failure cannot remove a replacement created during abort', async () => {
    const old = Promise.withResolvers()
    const fresh = Promise.withResolvers()
    const caller = new AbortController()
    let replacement
    let starts = 0
    const { join } = connect(shared => {
      if (++starts > 1) return fresh.promise
      shared.addEventListener('abort', () => { replacement = join('tea') })
      return old.promise
    })
    const first = join('tea', caller.signal)
    await Promise.resolve()
    caller.abort('gone')
    assert.equal(first.shared.aborted, true)
    assert.notEqual(first.shared, replacement.shared)
    old.reject(Error('offline'))
    await assert.rejects(first.result, reason => reason === 'gone')
    await setImmediate()
    const next = join('tea')
    assert.equal(next.shared, replacement.shared)
    fresh.resolve(13)
    assert.deepEqual(await Promise.all([replacement.result, next.result]), [13, 13])
    assert.equal(starts, 2)
  })
}

test('factory choice is explicit for JavaScript callers', () => {
  for (const invalid of [undefined, null, {}, { start: () => 1 }, 1]) {
    assert.throws(() => createAbortableSingleFlight(invalid), TypeError)
  }
  assert.throws(() => createAbortableSingleFlight(() => 1, {}), TypeError)
})

test('the first operation owns a shared failure and recovery may choose another operation', async () => {
  const { run, join } = createAbortableSingleFlight()
  const offline = Error('offline')
  let starts = 0
  const fallback = () => ++starts
  const first = run('tea', () => { throw offline })
  const other = join('tea', fallback)
  await Promise.all([first, other.result].map(promise => assert.rejects(promise, error => error === offline)))
  assert.equal(starts, 0)
  const retry = join('tea', fallback)
  assert.notEqual(retry.shared, other.shared)
  assert.equal(await retry.result, 1)
})

test('an accepted join keeps its transport identity if the last caller leaves before start', async () => {
  let starts = 0
  const { join } = createAbortableSingleFlight(() => ++starts)
  const input = new AbortController()
  const old = join('tea', input.signal)
  input.abort(null)
  const current = join('tea')
  assert.equal(old.shared.aborted, true)
  assert.equal(old.shared.reason, null)
  assert.notEqual(old.shared, current.shared)
  assert.deepEqual(await Promise.allSettled([old.result, current.result]), [
    { status: 'rejected', reason: null },
    { status: 'fulfilled', value: 1 },
  ])
  assert.equal(starts, 1)
})

test('a signal-free run keeps ownership after every cancellable join leaves', async () => {
  const gate = Promise.withResolvers()
  const { run, join } = createAbortableSingleFlight()
  const owner = run('tea', () => gate.promise)
  const caller = new AbortController()
  const first = join('tea', assert.fail, caller.signal)
  caller.signal.dispatchEvent(Object.assign(new globalThis.Event('abort'), { error: 'synthetic' }))
  caller.abort('closed')
  await assert.rejects(first.result, reason => reason === 'closed')
  assert.equal(first.shared.aborted, false)
  const late = join('tea', assert.fail)
  assert.equal(first.shared, late.shared)
  gate.resolve(8)
  assert.deepEqual(await Promise.all([owner, late.result]), [8, 8])
})

test('a caller can leave during delivery without disturbing a new owner', async () => {
  const { join } = createAbortableSingleFlight()
  const caller = new AbortController()
  let reads = 0
  let next
  const value = {
    get then() {
      // Work adopts this value once. The first caller adopts it after the key is released.
      if (++reads === 2) {
        next = join('tea', () => 99)
        caller.abort('during delivery')
      }
      return undefined
    },
  }
  const first = join('tea', () => value, new AbortController().signal)
  const second = join('tea', assert.fail, caller.signal)
  const third = join('tea', assert.fail)
  const outcomes = await Promise.allSettled([first.result, second.result, third.result])
  assert.equal(outcomes[0].value, value)
  assert.deepEqual(outcomes[1], { status: 'rejected', reason: 'during delivery' })
  assert.equal(outcomes[2].value, value)
  assert.notEqual(next.shared, first.shared)
  assert.equal(await next.result, 99)
})

test('one reusable loader receives the winning key and signal, even across a replacement', async () => {
  const { join, run } = createAbortableSingleFlight()
  const key = {}
  const seen = []
  function load({ shared: signal, key: input }) {
    seen.push([signal, input])
    return seen.length
  }
  const first = join(key, load)
  const follower = run(key, assert.fail)
  const other = join('tea', load)
  assert.deepEqual(await Promise.all([first.result, follower, other.result]), [1, 1, 2])
  const next = join(key, load)
  assert.equal(await next.result, 3)
  assert.notEqual(first.shared, next.shared)
  assert.deepEqual(seen, [[first.shared, key], [other.shared, 'tea'], [next.shared, key]])
  assert.equal(seen[0][1], key)
})

test('the same key shares a promise in basic mode and only the work in per-caller mode', async () => {
  const basic = createSingleFlight()
  const abortable = createAbortableSingleFlight()
  const gate = Promise.withResolvers()
  const input = new AbortController()
  let starts = 0
  function load() { starts++; return gate.promise }
  const a = basic.run('tea', load)
  const b = basic.run('tea', assert.fail)
  const c = abortable.join('tea', load, input.signal)
  const d = abortable.run('tea', assert.fail)
  assert.equal(a, b)
  assert.notEqual(c.result, d)
  await Promise.resolve()
  assert.equal(starts, 2)
  input.abort('closed')
  assert.equal(c.shared.aborted, false)
  gate.resolve(7)
  const outcomes = await Promise.allSettled([a, b, c.result, d])
  assert.deepEqual(outcomes, [
    { status: 'fulfilled', value: 7 }, { status: 'fulfilled', value: 7 },
    { status: 'rejected', reason: 'closed' }, { status: 'fulfilled', value: 7 },
  ])
})

test('the context cannot replace a loader’s optional second argument', async () => {
  const { run } = createAbortableSingleFlight()
  const read = ({ key, shared }, locale = 'en') => {
    shared.throwIfAborted()
    return [key, locale]
  }
  assert.deepEqual(await run('tea', read), ['tea', 'en'])
})

test('bound methods capture one loader, preserve callable keys and share failures across detached calls', async () => {
  const key = () => assert.fail('the key is data')
  const failure = Error('offline')
  let attempts = 0
  const options = {
    start(context) {
      assert.equal(this, undefined)
      assert.equal(context.key, key)
      if (++attempts === 1) throw failure
      return 23
    },
  }
  const { run, join } = createAbortableSingleFlight(options.start)
  options.start = assert.fail
  const first = run(key)
  const other = join(key, undefined)
  await Promise.all([first, other.result].map(result => assert.rejects(result, error => error === failure)))
  assert.equal(attempts, 1)
  assert.equal(await run(key), 23)
  assert.equal(attempts, 2)
})

test('a later caller cannot take the delivery position of the departed first caller', async () => {
  const { join, run } = createAbortableSingleFlight()
  const gate = Promise.withResolvers()
  const owner = new AbortController()
  const first = join('tea', () => gate.promise, owner.signal)
  const order = []
  const read = index => run('tea', assert.fail).then(value => {
    order.push(index)
    return value
  })
  const second = read(2)
  const third = read(3)
  owner.abort('left')
  await assert.rejects(first.result, error => error === 'left')
  const fourth = read(4)
  assert.equal(first.shared.aborted, false)
  gate.resolve(42)
  assert.deepEqual(await Promise.all([second, third, fourth]), [42, 42, 42])
  assert.deepEqual(order, [2, 3, 4])
})

test('an external listener can join between two departures on the same signal', async () => {
  const { join, run } = createAbortableSingleFlight()
  const view = new AbortController()
  const first = join('tea', () => 42, view.signal)
  let follower
  view.signal.addEventListener('abort', () => {
    follower = join('tea', assert.fail)
  }, { once: true })
  const second = run('tea', assert.fail, view.signal)
  view.abort('left')
  assert.equal(follower.shared, first.shared)
  assert.equal(follower.shared.aborted, false)
  await Promise.all([first.result, second].map(call => assert.rejects(call, error => error === 'left')))
  assert.equal(await follower.result, 42)
})

test('a late signal cannot release the replacement started by a plain owner during delivery', async () => {
  const { join } = createAbortableSingleFlight()
  const gate = Promise.withResolvers()
  const caller = new AbortController()
  let reads = 0
  let next
  const value = {
    get then() {
      if (++reads === 2) {
        next = join('tea', () => gate.promise)
        caller.abort('left')
      }
      return undefined
    },
  }
  const first = join('tea', () => value)
  const late = join('tea', assert.fail, caller.signal)
  const outcomes = await Promise.allSettled([first.result, late.result])
  assert.equal(outcomes[0].value, value)
  assert.deepEqual(outcomes[1], { status: 'rejected', reason: 'left' })
  assert.equal(first.shared.aborted, false)
  const follower = join('tea', assert.fail)
  assert.notEqual(first.shared, next.shared)
  assert.equal(follower.shared, next.shared)
  gate.resolve(42)
  assert.deepEqual(await Promise.all([next.result, follower.result]), [42, 42])
})

// Observe pending results at a task boundary without awaiting a dependency cycle.
async function status(promise) {
  let state = 'pending'
  promise.then(() => { state = 'fulfilled' }, () => { state = 'rejected' })
  await setImmediate()
  return state
}

for (const mode of ['basic', 'independent']) {
  for (const shape of ['direct', 'wrapped', 'two keys']) {
    test(mode + ' / ' + shape + ' dependency without a transport signal', async () => {
      const starts = []
      const owner = new AbortController()
      const basic = mode === 'basic'
      const flights = basic ? createSingleFlight() : createAbortableSingleFlight()
      function read(key) {
        const load = () => {
          starts.push(key)
          if (shape === 'two keys' && key === 'tea') return read('milk')
          if (shape === 'wrapped') return Promise.resolve().then(() => read('tea'))
          return read('tea')
        }
        return basic ? flights.run(key, load) : flights.run(key, load, owner.signal)
      }
      const first = read('tea')
      assert.equal(await status(first), 'pending')
      assert.equal(await status(read('tea')), 'pending')
      assert.deepEqual(starts, shape === 'two keys' ? ['tea', 'milk'] : ['tea'])
      if (!basic) {
        // Every participant has an independent way to leave, even the inner reads.
        owner.abort('deadline')
        await assert.rejects(first, error => error === 'deadline')
        assert.equal(await flights.run('tea', () => 42), 42)
      }
    })
  }

  test(mode + ' / racing the result leaves the original work active', async () => {
    const gate = Promise.withResolvers()
    const owner = new AbortController()
    const basic = mode === 'basic'
    const flights = basic ? createSingleFlight() : createAbortableSingleFlight()
    const start = () => gate.promise
    const first = basic ? flights.run('tea', start) : flights.run('tea', start, owner.signal)
    assert.equal(await Promise.race([first, Promise.resolve('deadline')]), 'deadline')
    const follower = flights.run('tea', assert.fail)
    assert.equal(await status(follower), 'pending')
    if (!basic) {
      owner.abort('left')
      await assert.rejects(first, error => error === 'left')
      assert.equal(await status(follower), 'pending')
    }
    gate.resolve(42)
    assert.equal(await follower, 42)
    assert.equal(await flights.run('tea', () => 43), 43)
  })
}
