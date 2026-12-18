import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { createBatcher } from '@akariworks/batch'

function source() {
  const listeners = new Set()
  return {
    subscribe(notify) {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
    emit(value) {
      for (const notify of [...listeners]) notify(value)
    },
    get size() { return listeners.size },
  }
}

test('duplicate registrations coalesce independently and share one ordered flush', () => {
  const events = source()
  const jobs = []
  const { subscribe, schedule } = createBatcher({ schedule: job => jobs.push(job) })
  const seen = []
  const listener = (...args) => seen.push(args)
  const first = subscribe(events.subscribe, listener)
  const second = subscribe(events.subscribe, listener)
  events.emit('private')
  schedule(() => seen.push('other'))
  events.emit('later')
  assert.equal(first.cancelPending(), true)
  assert.equal(first.cancelPending(), false)
  events.emit('again')
  assert.equal(jobs.length, 1)
  jobs.shift()()
  assert.deepEqual(seen, [[], 'other', []])
  assert.equal(first(), false)
  events.emit()
  assert.equal(second(), true)
  assert.equal(second(), false)
  assert.equal(events.size, 0)
  jobs.shift()()
  assert.equal(seen.length, 3)
})

test('a nested change joins the tail and can detach another pending listener before its turn', () => {
  const events = source()
  const { batch, subscribe } = createBatcher()
  const seen = []
  const first = subscribe(events.subscribe, () => {
    seen.push('first')
    if (seen.length === 1) {
      assert.equal(first.cancelPending(), false)
      assert.equal(second(), true)
      events.emit()
    }
  })
  const second = subscribe(events.subscribe, assert.fail)
  subscribe(events.subscribe, () => seen.push('last'))
  batch(() => {
    batch(() => events.emit())
    events.emit()
    assert.deepEqual(seen, [])
  })
  assert.deepEqual(seen, ['first', 'last', 'first'])
})

test('failed registration discards early notifications and disables callbacks retained by a source', () => {
  const jobs = []
  const { subscribe } = createBatcher({ schedule: job => jobs.push(job) })
  const failure = new Error('registration')
  let late
  assert.throws(() => subscribe(notify => {
    late = notify
    notify()
    throw failure
  }, assert.fail), error => error === failure)
  assert.throws(() => subscribe(notify => notify(), assert.fail), TypeError)
  assert.throws(() => subscribe(assert.fail, null), TypeError)
  jobs.shift()()
  late()
  assert.equal(jobs.length, 0)
})

test('cleanup runs once even if it emits, calls stop recursively and throws', () => {
  const jobs = []
  const { subscribe } = createBatcher({ schedule: job => jobs.push(job) })
  const failure = new Error('cleanup')
  let attempts = 0
  const stop = subscribe(notify => {
    notify()
    return () => {
      attempts++
      notify()
      assert.equal(stop(), false)
      throw failure
    }
  }, assert.fail)
  assert.throws(stop, error => error === failure)
  assert.equal(stop(), false)
  assert.equal(stop.cancelPending(), false)
  jobs.shift()()
  assert.equal(attempts, 1)
  assert.equal(jobs.length, 0)
})

test('a rejected scheduling attempt can be retried or dismissed before recovery', () => {
  const events = source()
  const jobs = []
  const { subscribe } = createBatcher({
    schedule(job) {
      jobs.push(job)
      if (jobs.length < 3) throw new Error('busy')
    },
  })
  let calls = 0
  const stop = subscribe(events.subscribe, () => calls++)
  assert.throws(events.emit, /busy/)
  assert.equal(stop.cancelPending(), true)
  assert.throws(events.emit, /busy/)
  events.emit()
  jobs[0]()
  jobs[1]()
  assert.equal(calls, 0)
  jobs[2]()
  assert.equal(calls, 1)
  assert.equal(stop(), false)
})

test('delivery failures stay ordered across regular notifications and subscriptions', () => {
  const events = source()
  const { batch, schedule, subscribe } = createBatcher()
  const a = new Error('a')
  const b = new Error('b')
  let calls = 0
  const stop = subscribe(events.subscribe, () => { throw a })
  subscribe(events.subscribe, () => calls++)
  assert.throws(() => batch(() => {
    events.emit()
    schedule(() => { throw b })
  }), error => error instanceof AggregateError && error.errors[0] === a && error.errors[1] === b)
  assert.equal(stop(), false)
  events.emit()
  assert.equal(calls, 2)
})

test('arbitrary signals, cancellations, stops and flushes follow one pending bit per registration', () => {
  fc.assert(fc.property(fc.array(fc.constantFrom('emit', 'cancel', 'stop', 'flush')), actions => {
    const jobs = []
    const events = source()
    const { subscribe } = createBatcher({ schedule: job => jobs.push(job) })
    let active = true
    let pending = false
    let calls = 0
    let expected = 0
    const stop = subscribe(events.subscribe, () => calls++)
    for (const action of [...actions, 'flush']) {
      if (action === 'emit') {
        events.emit()
        pending = active
      } else if (action === 'flush') {
        jobs.shift()?.()
        if (pending) expected++
        pending = false
      } else {
        const close = action === 'stop'
        assert.equal(close ? stop() : stop.cancelPending(), pending)
        pending = false
        if (close) active = false
      }
      assert.equal(calls, expected)
      assert.ok(jobs.length <= 1)
    }
  }))
})

test('async registration fails synchronously without leaking a rejection or later signals', async () => {
  const jobs = []
  const views = createBatcher({ schedule: job => jobs.push(job) })
  let calls = 0
  assert.throws(() => views.subscribe(async notify => {
    notify()
    await Promise.resolve()
    notify()
    throw Error('registration')
  }, () => calls++), TypeError)
  jobs.shift()()
  await Promise.resolve()
  assert.equal(jobs.length, 0)
  assert.equal(calls, 0)
})

test('invalid cleanup objects are rejected without reading then', () => {
  let reads = 0
  const cleanup = { get then() { return ++reads } }
  assert.throws(() => createBatcher().subscribe(() => cleanup, () => {}), TypeError)
  assert.equal(reads, 0)
})

test('a running subscription can cancel its next turn and detach synchronously', () => {
  const views = createBatcher()
  let signal
  let calls = 0
  let stops = 0
  const stop = views.subscribe(notify => {
    signal = notify
    return () => { stops++ }
  }, () => {
    calls++
    assert.equal(stop.cancelPending(), false)
    signal()
    assert.equal(stop.cancelPending(), true)
    signal()
    assert.equal(stop(), true)
  })
  signal()
  signal()
  assert.deepEqual([calls, stops], [1, 1])
})

test('a hidden async cleanup detaches once and its late rejection is observed', async () => {
  const jobs = []
  const views = createBatcher({ schedule: job => jobs.push(job) })
  let signal
  let releases = 0
  const stop = views.subscribe(notify => {
    signal = notify
    return async () => {
      releases++
      notify()
      await Promise.resolve()
      notify()
      throw Error('late disconnect')
    }
  }, assert.fail)
  signal()
  assert.throws(stop, /Expected synchronous cleanup/)
  assert.equal(stop(), false)
  assert.equal(stop.cancelPending(), false)
  await Promise.resolve()
  assert.equal(releases, 1)
  assert.equal(jobs.length, 1)
  jobs.shift()()
})

test('cleanup does not activate a lazy thenable or read a then getter', () => {
  let reads = 0
  const result = { get then() { return ++reads } }
  const stop = createBatcher().subscribe(() => () => result, assert.fail)
  assert.equal(stop(), false)
  assert.equal(reads, 0)
})
