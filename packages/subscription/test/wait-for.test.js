import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createSubscription } from '@akariworks/subscription'
import { createSnapshotReader } from '@akariworks/subscription/reader'
import { waitFor } from '@akariworks/subscription/wait-for'

test('an already satisfied condition or pre-aborted signal requires no registration', async () => {
  const signal = globalThis.AbortSignal.abort(new Error('cancelled'))
  await waitFor({ ready: () => true, subscribe: assert.fail })
  await assert.rejects(waitFor({
    ready: assert.fail, subscribe: assert.fail, signal,
  }), error => error === signal.reason)
  assert.deepEqual(getEventListeners(signal, 'abort'), [])
})

test('independent waits share a source and clean up exactly when each ends', async () => {
  const hooks = []
  const source = createSubscription({
    onFirstSubscribe: () => hooks.push('start'),
    onLastUnsubscribe: () => hooks.push('stop'),
  })
  let state = 0
  const controller = new globalThis.AbortController()
  const { signal } = controller
  const first = waitFor({ subscribe: source.subscribe, ready: () => state > 0, signal })
  const second = waitFor({ subscribe: source.subscribe, ready: () => state > 1, signal })
  assert.equal(getEventListeners(signal, 'abort').length, 2)
  source.emit()
  assert.deepEqual(hooks, ['start'])
  state = 1
  source.emit()
  assert.equal(getEventListeners(signal, 'abort').length, 1)
  await first
  controller.abort('stop')
  assert.deepEqual(hooks, ['start', 'stop'])
  assert.deepEqual(getEventListeners(signal, 'abort'), [])
  await assert.rejects(second, error => error === 'stop')
})

test('changes and aborts during source startup cannot be missed or leave a listener', async () => {
  for (const action of ['emit', 'silent', 'abort']) {
    const controller = new globalThis.AbortController()
    let active = false
    let stops = 0
    const source = createSubscription({
      onFirstSubscribe() {
        active = true
        if (action === 'emit') source.emit()
        if (action === 'abort') controller.abort()
      },
      onLastUnsubscribe() { stops++ },
    })
    const pending = waitFor({
      subscribe: source.subscribe, signal: controller.signal, ready: () => active,
    })
    if (action === 'abort') await assert.rejects(pending, error => error === controller.signal.reason)
    else await pending
    assert.equal(stops, 1)
    assert.deepEqual(getEventListeners(controller.signal, 'abort'), [])
  }
})

test('a failing predicate rejects its own wait and releases the subscription without interrupting delivery', async () => {
  const error = new Error('condition failed')
  const source = createSubscription()
  let failed = false
  let checks = 0
  let seen = 0
  const controller = new globalThis.AbortController()
  const pending = waitFor({
    subscribe: source.subscribe, signal: controller.signal,
    ready() {
      checks++
      if (failed) throw error
      return false
    },
  })
  source.subscribe(() => seen++)
  failed = true
  source.emit()
  await assert.rejects(pending, cause => cause === error)
  assert.deepEqual(getEventListeners(controller.signal, 'abort'), [])
  const last = checks
  source.emit()
  assert.equal(checks, last)
  assert.equal(seen, 2)
})

test('readiness and registration cannot start a lazy operation returned by mistake', async () => {
  let started = 0
  const lazy = () => ({ then() { started++ } })
  await assert.rejects(waitFor({ ready: lazy, subscribe: assert.fail }), TypeError)
  await assert.rejects(waitFor({ ready: () => false, subscribe: lazy }), TypeError)
  assert.equal(started, 0)
})

test('a late registration is rejected and any cleanup it supplies still runs once', async () => {
  const gate = Promise.withResolvers()
  let stops = 0
  const source = createSubscription({ onLastUnsubscribe() { stops++ } })
  const waiting = waitFor({
    ready: () => false,
    async subscribe(notify) {
      const unsubscribe = source.subscribe(notify)
      await gate.promise
      return unsubscribe
    },
  })
  await assert.rejects(waiting, TypeError)
  source.emit()
  gate.resolve()
  await setImmediate()
  assert.equal(stops, 1)
  await assert.rejects(waitFor({
    ready: () => false,
    async subscribe() { throw new Error('late registration failure') },
  }), TypeError)
})

test('waiting settles after cleanup and preserves both failures on asynchronous teardown', async () => {
  for (const abort of [true, false]) {
    const cleanup = Promise.withResolvers()
    const controller = new globalThis.AbortController()
    let active = false
    let notify
    let stops = 0
    const waiting = waitFor({
      ready: () => active, signal: controller.signal,
      subscribe(check) {
        notify = check
        return () => { stops++; return cleanup.promise }
      },
    })
    if (abort) controller.abort('stop')
    active = true
    notify()
    notify()
    assert.equal(stops, 1)
    assert.deepEqual(getEventListeners(controller.signal, 'abort'), [])
    const failure = new Error('teardown failed')
    cleanup.reject(failure)
    await assert.rejects(waiting, error => {
      if (!abort) return error === failure
      assert.ok(error instanceof AggregateError)
      assert.deepEqual(error.errors, ['stop', failure])
      return true
    })
  }
})

test('startup and cleanup failures propagate, preserving a concurrent cancellation reason', async () => {
  const error = new Error('subscription')
  const fail = () => { throw error }
  await assert.rejects(waitFor({ ready: () => false, subscribe: fail }), cause => cause === error)
  await assert.rejects(waitFor({ ready: () => false, subscribe: () => {} }), TypeError)
  for (const ready of [() => 1, async () => true, async () => { throw error }]) {
    await assert.rejects(waitFor({ ready, subscribe: assert.fail }), TypeError)
  }
  const controller = new globalThis.AbortController()
  const source = createSubscription({ onLastUnsubscribe: fail })
  let ready = false
  const first = waitFor({ subscribe: source.subscribe, ready: () => ready })
  ready = true
  source.emit()
  await assert.rejects(first, cause => cause === error)
  const second = waitFor({
    subscribe: source.subscribe, ready: () => false, signal: controller.signal,
  })
  controller.abort('cancelled')
  await assert.rejects(second, cause => {
    assert.ok(cause instanceof AggregateError)
    assert.deepEqual(cause.errors, ['cancelled', error])
    return true
  })
  assert.deepEqual(getEventListeners(controller.signal, 'abort'), [])
})

test('an earlier abort listener cannot turn cancellation into readiness', async () => {
  const controller = new globalThis.AbortController()
  const { signal } = controller
  let stops = 0
  let checks = 0
  const source = createSubscription({ onLastUnsubscribe: () => { stops++ } })
  signal.addEventListener('abort', () => source.emit(), { once: true })
  const waiting = waitFor({
    ready() { checks++; return signal.aborted },
    subscribe: source.subscribe,
    signal,
  })
  const before = checks
  controller.abort('offline')
  await assert.rejects(waiting, error => error === 'offline')
  assert.equal(checks, before)
  assert.equal(stops, 1)
  assert.deepEqual(getEventListeners(signal, 'abort'), [])
})

test('synthetic abort events leave the wait subscribed until actual cancellation', async () => {
  const controller = new globalThis.AbortController()
  const { signal } = controller
  let stops = 0
  const wait = waitFor({ signal, ready: () => false, subscribe: () => () => { stops++ } })
  signal.dispatchEvent(new globalThis.Event('abort'))
  const before = stops
  controller.abort('closed')
  await assert.rejects(wait, reason => reason === 'closed')
  assert.equal(before, 0)
  assert.equal(stops, 1)
  assert.equal(getEventListeners(signal, 'abort').length, 0)
})

test('queued callbacks stay inert after failed registration, even when reused by the source', async () => {
  const queued = []
  let reads = 0
  let online = false
  let stops = 0
  const ready = () => { reads++; return online }
  await assert.rejects(waitFor({
    ready,
    subscribe(notify) {
      queued.push(notify)
      notify()
      throw new Error('registration failed')
    },
  }), /registration failed/)
  const waiting = waitFor({
    ready,
    subscribe(notify) {
      queued.push(notify)
      return () => { stops++ }
    },
  })
  assert.equal(reads, 3)
  online = true
  queued[0]()
  assert.equal(reads, 3)
  assert.equal(stops, 0)
  queued[1]()
  await waiting
  for (const notify of queued) notify()
  assert.equal(reads, 4)
  assert.equal(stops, 1)
})

test('cleanup can notify and abort synchronously without replacing a falsy failure', async () => {
  const controller = new globalThis.AbortController()
  let reads = 0
  let stops = 0
  let queued
  const waiting = waitFor({
    signal: controller.signal,
    ready() {
      if (++reads === 3) throw undefined
      return false
    },
    subscribe(notify) {
      queued = notify
      return () => {
        stops++
        notify()
        controller.abort('late')
        throw false
      }
    },
  })
  queued()
  await assert.rejects(waiting, error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [undefined, false])
    return true
  })
  queued()
  assert.equal(stops, 1)
  assert.equal(reads, 3)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('waitFor observes a foreign reader’s startup change and late cleanup failure', async () => {
  let online = false
  let releases = 0
  const failure = new Error('disconnect failed')
  const reader = createSnapshotReader({
    getSnapshot: () => online,
    select: value => value,
    subscribe(notify) {
      online = true
      notify()
      return async () => {
        releases++
        await setImmediate()
        notify()
        throw failure
      }
    },
  })

  await assert.rejects(waitFor({ ready: reader.getSnapshot, subscribe: reader.subscribe }),
    error => error === failure)
  assert.equal(releases, 1)
})
