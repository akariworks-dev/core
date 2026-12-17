import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import fc from 'fast-check'
import { createBatcher } from '@akariworks/batch'

test('nested batches preserve results, first registration order and callback identity', () => {
  const { batch, schedule } = createBatcher()
  const calls = []
  const a = () => calls.push('A')
  const b = () => calls.push('B')
  const result = batch(() => {
    schedule(a)
    const inner = batch(() => {
      schedule(b)
      schedule(a)
      return 42
    })
    schedule(() => calls.push('A'))
    assert.deepEqual(calls, [])
    return inner
  })
  assert.equal(result, 42)
  assert.deepEqual(calls, ['A', 'B', 'A'])
  schedule(b)
  assert.deepEqual(calls, ['A', 'B', 'A', 'B'])
})

test('one deferred flush can span groups but never delivers during an open group', () => {
  const jobs = []
  const { batch, schedule } = createBatcher({ schedule: job => jobs.push(job) })
  const calls = []
  const notify = () => calls.push(1)
  batch(() => {})
  assert.equal(jobs.length, 0)
  schedule(notify)
  batch(() => schedule(notify))
  assert.equal(jobs.length, 1)
  batch(() => {
    jobs.shift()()
    schedule(() => calls.push(2))
    assert.deepEqual(calls, [])
    assert.deepEqual(jobs, [])
  })
  assert.equal(jobs.length, 1)
  jobs.shift()()
  assert.deepEqual(calls, [1, 2])
})

test('notifications added by a listener join the current pass in order without recursive calls', () => {
  const { batch, schedule } = createBatcher()
  const calls = []
  let count = 0
  const repeat = () => {
    if (++count < 10_000) schedule(repeat)
    if (count < 3) calls.push(count)
  }
  batch(() => {
    schedule(repeat)
    schedule(() => calls.push('second'))
  })
  assert.equal(count, 10_000)
  assert.deepEqual(calls, [1, 'second', 2])
})

test('errors preserve other notifications and later batches', () => {
  const { batch, schedule } = createBatcher()
  const a = new Error('one')
  const b = new Error('two')
  const calls = []
  assert.throws(() => batch(() => {
    schedule(() => { throw a })
    schedule(() => calls.push('middle'))
    schedule(() => { throw b })
  }), error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [a, b])
    return true
  })
  assert.throws(() => schedule(() => { throw a }), error => error === a)
  schedule(() => calls.push('after'))
  assert.deepEqual(calls, ['middle', 'after'])
})

test('a failed body still delivers pending work and reports both failures if delivery throws', () => {
  const { batch, schedule } = createBatcher()
  const body = new Error('update')
  const delivery = new Error('notification')
  const calls = []
  assert.throws(() => batch(() => {
    schedule(() => calls.push(1))
    batch(() => { throw body })
  }), error => error === body)
  assert.deepEqual(calls, [1])
  assert.throws(() => batch(() => {
    schedule(() => { throw delivery })
    throw body
  }), error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [body, delivery])
    return true
  })
})

test('a synchronous group can end before an await continuation yet deliver after it', async () => {
  const { queueMicrotask } = globalThis
  async function edits(options, pause) {
    const { batch, schedule } = createBatcher(options)
    let value
    const seen = []
    const render = () => seen.push(value)
    await batch(async () => {
      value = 13
      schedule(render)
      await pause()
      value = 14
      schedule(render)
    })
    return seen
  }
  const ready = () => Promise.resolve()
  const later = () => new Promise(resolve => queueMicrotask(resolve))
  assert.deepEqual(await edits(undefined, ready), [13, 14])
  // The continuation for an already fulfilled promise precedes the request made at group exit.
  assert.deepEqual(await edits({ schedule: queueMicrotask }, ready), [14])
  assert.deepEqual(await edits({ schedule: queueMicrotask }, later), [13, 14])
})

test('a scheduling failure leaves pending work available for the next request', () => {
  const error = new Error('unavailable')
  let first = true
  const calls = []
  const { schedule } = createBatcher({
    schedule(flush) {
      if (first) { first = false; throw error }
      flush()
    },
  })
  assert.throws(() => schedule(() => calls.push('a')), caught => caught === error)
  schedule(() => calls.push('b'))
  assert.deepEqual(calls, ['a', 'b'])
})

test('a promise returned by the scheduler cannot strand pending work or deliver a stale flush', async () => {
  const jobs = []
  const seen = []
  const late = Promise.withResolvers()
  const { schedule } = createBatcher({
    schedule(flush) {
      jobs.push(flush)
      if (jobs.length === 1) return late.promise
    },
  })
  const first = () => seen.push(1)
  assert.throws(() => schedule(first), { name: 'TypeError', message: /synchronous scheduling/ })
  schedule(first)
  schedule(() => seen.push(2))
  assert.equal(jobs.length, 2)
  jobs[0]()
  assert.deepEqual(seen, [])
  late.reject(Error('host failed later'))
  await Promise.resolve()
  jobs[1]()
  assert.deepEqual(seen, [1, 2])
})

test('an async scheduler cannot clear a newer request after invoking its own flush', () => {
  const jobs = []
  const seen = []
  const { schedule } = createBatcher({
    schedule(flush) {
      jobs.push(flush)
      if (jobs.length === 1) {
        flush()
        schedule(() => seen.push(2))
        return Promise.resolve()
      }
    },
  })
  assert.throws(() => schedule(() => seen.push(1)), /synchronous scheduling/)
  schedule(() => seen.push(3))
  assert.deepEqual(seen, [1])
  assert.equal(jobs.length, 2)
  jobs[1]()
  assert.deepEqual(seen, [1, 2, 3])
})

test('scheduler receipts can be ordinary objects, and a cross-realm promise still fails', () => {
  let reads = 0
  const receipt = { get then() { return ++reads } }
  const { schedule } = createBatcher({ schedule(flush) { flush(); return receipt } })
  let calls = 0
  schedule(() => calls++)
  assert.equal(calls, 1)
  assert.equal(reads, 0)
  const other = createBatcher({ schedule: () => runInNewContext('Promise.reject(Error("host"))') })
  assert.throws(() => other.schedule(assert.fail), /synchronous scheduling/)
})

test('arbitrary nested schedules deliver each pending callback once in first-seen order', () => {
  fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 7 })), ids => {
    const { batch, schedule } = createBatcher()
    const seen = []
    const tasks = Array.from({ length: 8 }, (_, id) => () => seen.push(id))
    batch(() => {
      for (const id of ids) batch(() => schedule(tasks[id]))
    })
    assert.deepEqual(seen, [...new Set(ids)])
  }))
})

test('a failed or repeated flush cannot deliver work owned by another request', () => {
  const jobs = []
  const calls = []
  const { schedule } = createBatcher({
    schedule(flush) {
      jobs.push(flush)
      if (jobs.length === 1) throw new Error('registration failed')
    },
  })
  assert.throws(() => schedule(() => calls.push(1)), /registration failed/)
  schedule(() => { calls.push(2); jobs[1]() })
  schedule(() => calls.push(3))
  jobs[0]()
  assert.deepEqual(calls, [])
  jobs[1]()
  assert.deepEqual(calls, [1, 2, 3])
  schedule(() => calls.push(4))
  jobs[1]()
  assert.deepEqual(calls, [1, 2, 3])
  jobs[2]()
  assert.deepEqual(calls, [1, 2, 3, 4])
})

test('a scheduler throwing after delivery leaves the next flush registered', () => {
  const jobs = []
  const calls = []
  const { schedule } = createBatcher({
    schedule(flush) {
      jobs.push(flush)
      if (jobs.length === 1) {
        flush()
        schedule(() => calls.push(2))
        throw new Error('after delivery')
      }
    },
  })
  assert.throws(() => schedule(() => calls.push(1)), /after delivery/)
  schedule(() => calls.push(3))
  assert.equal(jobs.length, 2)
  jobs[1]()
  assert.deepEqual(calls, [1, 2, 3])
})

test('a delivery error cannot leave an unreachable rejected result unhandled', async () => {
  const { batch, schedule } = createBatcher()
  const delivery = new Error('delivery')
  const fail = () => { throw delivery }
  assert.throws(() => batch(() => {
    schedule(fail)
    return Promise.reject(new Error('unreachable'))
  }), error => error === delivery)
  let accessed = false
  assert.throws(() => batch(() => {
    schedule(fail)
    return { get then() { accessed = true; return assert.fail } }
  }), error => error === delivery)
  assert.equal(accessed, false)
  const result = Promise.resolve(42)
  assert.equal(batch(() => result), result)
  await result
})

test('synchronous delivery preserves falsy exceptions and drains reentrant work', () => {
  const { schedule } = createBatcher()
  const calls = []
  assert.throws(() => schedule(() => {
    schedule(() => { calls.push('nested'); throw false })
    throw undefined
  }), error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [undefined, false])
    return true
  })
  schedule(() => calls.push('next'))
  assert.deepEqual(calls, ['nested', 'next'])
})

test('immediate delivery queues repeated self-signals behind nested work without recursion', () => {
  const { batch, schedule } = createBatcher()
  const seen = []
  let active = false
  let turns = 0
  function notify() {
    assert.equal(active, false)
    active = true
    seen.push(++turns)
    if (turns === 1) {
      batch(() => {
        schedule(() => seen.push('nested'))
        schedule(notify)
        schedule(notify)
      })
      assert.deepEqual(seen, [1])
    }
    active = false
  }
  assert.equal(schedule(notify), undefined)
  assert.deepEqual(seen, [1, 'nested', 2])
})

test('an immediate failure stays grouped with later errors and the queue recovers', () => {
  const { schedule, batch } = createBatcher()
  const first = new AggregateError([0], 'first')
  const seen = []
  assert.throws(() => schedule(() => {
    schedule(() => { throw null })
    schedule(() => seen.push('last'))
    throw first
  }), error => {
    assert.ok(error instanceof AggregateError)
    assert.equal(error.errors[0], first)
    assert.deepEqual(error.errors, [first, null])
    return true
  })
  batch(() => schedule(() => seen.push('next')))
  assert.deepEqual(seen, ['last', 'next'])
})
