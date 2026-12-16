import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSingleFlight } from '@akariworks/single-flight'

test('one bound operation shares pending work by key and accepts calls again after failure', async () => {
  const calls = []
  const failure = new Error('first attempt')
  const { run } = createSingleFlight(id => {
    calls.push(id)
    if (calls.length === 1) throw failure
    return { id }
  })
  const first = run(2)
  assert.equal(run(2), first)
  const other = run(3)
  assert.deepEqual(calls, [])
  await assert.rejects(first, error => error === failure)
  assert.deepEqual(await other, { id: 3 })
  assert.deepEqual(await run(2), { id: 2 })
  assert.deepEqual(calls, [2, 3, 2])
})

test('a zero-argument operation keeps its arity and shares reentrant calls', async () => {
  let joined
  const { run } = createSingleFlight(function () {
    assert.equal(arguments.length, 0)
    joined = run()
    return 42
  })
  const pending = run()
  assert.equal(run(), pending)
  assert.equal(await pending, 42)
  assert.equal(joined, pending)
  const again = run()
  assert.notEqual(again, pending)
  assert.equal(await again, 42)
})

test('omitting an optional key shares the undefined flight before defaults apply', async () => {
  const pages = createSingleFlight((page = 1) => page)
  const first = pages.run()
  assert.equal(first, pages.run(undefined))
  const explicit = pages.run(1)
  assert.notEqual(first, explicit)
  assert.deepEqual(await Promise.all([first, explicit, pages.run(2)]), [1, 1, 2])
})

test('bound calls preserve the first argument list and pass callable keys as data', async () => {
  const { run } = createSingleFlight(function (...args) {
    assert.equal(this, undefined)
    return args
  })
  const omitted = run()
  assert.equal(run(undefined), omitted)
  assert.deepEqual(await omitted, [])
  const explicit = run(undefined)
  assert.equal(run(), explicit)
  assert.deepEqual(await explicit, [undefined])
  const key = () => assert.fail('called the key')
  const pending = run(key)
  assert.equal(run(key), pending)
  assert.deepEqual(await pending, [key])
})

test('a bound operation cannot accidentally group calls by only the first of several inputs', async () => {
  assert.throws(() => createSingleFlight(null), TypeError)
  const { run } = createSingleFlight(assert.fail)
  await assert.rejects(run(1, 2), TypeError)
})

test('overlapping callers get the same promise and a later call starts fresh', async () => {
  const { run } = createSingleFlight()
  const gate = Promise.withResolvers()
  let calls = 0
  const get = () => run('user', () => { calls++; return gate.promise })
  const first = get()
  const second = get()
  assert.equal(first, second)
  await Promise.resolve()
  assert.equal(get(), first)
  assert.equal(calls, 1)
  const user = { id: 1 }
  gate.resolve(user)
  assert.equal(await first, user)
  assert.equal(await second, user)
  assert.equal(await run('user', () => 'new'), 'new')
})

test('the first operation can re-enter without starting a duplicate', async () => {
  const { run } = createSingleFlight()
  let joined
  const first = run(0, () => {
    joined = run(-0, () => assert.fail('duplicate'))
    return 42
  })
  assert.equal(await first, 42)
  assert.equal(joined, first)
})

test('keys use Map identity and instances do not share pending work', async () => {
  const a = createSingleFlight()
  const b = createSingleFlight()
  const key = {}
  const gate = Promise.withResolvers()
  const pending = a.run(key, () => gate.promise)
  assert.equal(await b.run(key, () => 'b'), 'b')
  assert.equal(await a.run({}, () => 'another'), 'another')
  gate.resolve(null)
  assert.equal(await pending, null)
})

test('throws and rejections reach every caller and always release the key', async () => {
  const { run } = createSingleFlight()
  const error = new Error('offline')
  for (const fail of [() => { throw error }, () => Promise.reject(error)]) {
    const first = run(NaN, fail)
    const second = run(NaN, () => assert.fail('duplicate'))
    assert.equal(first, second)
    await assert.rejects(first, caught => caught === error)
    assert.equal(await run(NaN, () => 1), 1)
  }
})

test('custom thenables stay shared until settlement and release before reactions', async () => {
  for (const fail of [false, true]) {
    const gate = Promise.withResolvers()
    const { run } = createSingleFlight()
    const first = run('a', () => ({
      then(resolve, reject) {
        gate.resolve(fail ? reject : resolve)
      },
    }))
    const settle = await gate.promise
    const restart = () => run('a', () => 'replacement')
    assert.equal(restart(), first)
    const next = first.then(restart, restart)
    settle('result')
    assert.equal(await next, 'replacement')
  }
})

test('a synchronous throw releases the key before the next queued microtask', async () => {
  const flights = createSingleFlight()
  const first = flights.run(1, () => { throw new Error('failed') })
  const rejected = assert.rejects(first, /failed/)
  await Promise.resolve()
  const next = flights.run(1, () => 2)
  assert.notEqual(next, first)
  await rejected
  assert.equal(await next, 2)
})
