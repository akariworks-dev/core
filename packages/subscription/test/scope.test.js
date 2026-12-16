import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSubscription } from '@akariworks/subscription'
import { createScope } from '@akariworks/subscription/scope'

test('each registration releases once, including duplicates, early release and late additions', () => {
  const scope = createScope()
  const seen = []
  const same = () => seen.push('same')
  const release = scope.defer(same)
  scope.defer(() => seen.push('first'))
  scope.defer(same)
  scope.defer(() => seen.push('last'))
  assert.equal(scope.closed, false)
  release()
  release()
  scope.dispose()
  assert.equal(scope.closed, true)
  scope.dispose()
  const late = scope.defer(() => seen.push('late'))
  late()
  assert.deepEqual(seen, ['same', 'last', 'same', 'first', 'late'])
})

test('reentrant disposal cannot repeat work, even if a cleanup releases another registration', () => {
  const { dispose, defer } = createScope()
  const seen = []
  const early = defer(() => seen.push(1))
  defer(() => seen.push(2))
  defer(() => {
    dispose()
    early()
    defer(() => seen.push(3))
  })
  dispose()
  assert.deepEqual(seen, [1, 3, 2])
})

test('failed setup releases every acquired subscription and preserves both failures', () => {
  const original = new Error('registration')
  const cleanup = new Error('cleanup')
  const events = createSubscription()
  let calls = 0
  assert.throws(() => createScope(({ defer }) => {
    defer(events.subscribe(() => calls++))
    defer(() => { throw cleanup })
    throw original
  }), error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [original, cleanup])
    return true
  })
  events.emit('unused')
  assert.equal(calls, 0)
  assert.throws(() => createScope(() => { throw original }), error => error === original)
})

test('all cleanups run despite errors and report them in execution order', () => {
  const first = new Error('first')
  const second = new Error('second')
  let middle = 0
  const scope = createScope(({ defer }) => {
    defer(() => { throw first })
    defer(() => middle++)
    defer(() => { throw second })
  })
  assert.throws(scope.dispose, error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [second, first])
    return true
  })
  assert.equal(middle, 1)
  scope.dispose()
  assert.equal(middle, 1)
})

test('async setup and cleanup cannot silently escape their scope or trigger lazy work', () => {
  const calls = []
  assert.throws(() => createScope(async ({ defer }) => {
    defer(() => calls.push('rollback'))
    throw new Error('late')
  }), TypeError)
  const { defer, dispose } = createScope()
  assert.throws(() => defer(null), TypeError)
  defer(() => calls.push('released'))
  defer(async () => { throw new Error('late') })
  assert.throws(dispose, TypeError)
  assert.throws(() => defer(() => ({ then() { calls.push('unexpected') } })), TypeError)
  assert.deepEqual(calls, ['rollback', 'released'])
})

test('a failed early release cannot run twice or detach a later registration', () => {
  const { dispose, defer } = createScope()
  const seen = []
  const stop = defer(() => {
    stop()
    defer(() => seen.push('late'))
    throw new Error('cleanup')
  })
  defer(() => seen.push('other'))
  assert.throws(stop, /cleanup/)
  stop()
  dispose()
  assert.deepEqual(seen, ['late', 'other'])
})

test('rollback preserves falsy errors and the order of reentrant releases', () => {
  const calls = []
  let release
  assert.throws(() => createScope(scope => {
    scope.defer(() => {
      calls.push('oldest')
      throw undefined
    })
    release = scope.defer(() => {
      calls.push('middle')
      throw 0
    })
    scope.defer(() => {
      calls.push('newest')
      assert.equal(scope.closed, true)
      release()
    })
    throw false
  }), error => {
    assert.ok(error instanceof AggregateError)
    assert.equal(error.errors[0], false)
    assert.ok(error.errors[1] instanceof AggregateError)
    assert.deepEqual(error.errors[1].errors, [0, undefined])
    assert.equal(error.cause, error.errors[1])
    return true
  })
  release()
  assert.deepEqual(calls, ['newest', 'middle', 'oldest'])
})
