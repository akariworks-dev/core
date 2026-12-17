import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import fc from 'fast-check'
import { bindQueue, createKeyedQueue, createQueue } from '@akariworks/queue'

test('every submission runs once in order and receives its own result', async () => {
  const { enqueue } = createQueue()
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  const calls = []
  const first = enqueue(async () => {
    calls.push('start')
    started.resolve()
    await gate.promise
    calls.push('end')
    return 'saved'
  })
  const next = () => calls.push('next')
  const second = enqueue(next)
  const third = enqueue(next)
  assert.deepEqual(calls, [])
  await started.promise
  assert.deepEqual(calls, ['start'])
  gate.resolve()
  assert.deepEqual(await Promise.all([first, second, third]), ['saved', 3, 4])
  assert.deepEqual(calls, ['start', 'end', 'next', 'next'])
})

test('synchronous throws and rejected promises preserve the error and release the next task', async () => {
  const queue = createQueue()
  const failure = new Error('offline')
  const results = await Promise.allSettled([
    queue.enqueue(() => { throw failure }),
    queue.enqueue(async () => { throw failure }),
    queue.enqueue(() => 0),
  ])
  assert.equal(results[0].reason, failure)
  assert.equal(results[1].reason, failure)
  assert.deepEqual(results[2], { status: 'fulfilled', value: 0 })
  assert.equal(await queue.drain(), undefined)
})

test('a non-callable input fails at its turn and leaves later submissions usable', async () => {
  const queue = createQueue()
  const gate = Promise.withResolvers()
  const earlier = queue.enqueue(() => gate.promise)
  const invalid = queue.enqueue(Promise.resolve(1))
  const later = queue.enqueue(() => 2)
  let failed = false
  const check = assert.rejects(invalid, TypeError).then(() => { failed = true })
  await setImmediate()
  assert.equal(failed, false)
  gate.resolve()
  await Promise.all([earlier, check])
  assert.equal(await later, 2)
})

test('drain snapshots the submitted work, always fulfills and excludes future tasks', async () => {
  const { enqueue, drain } = createQueue()
  await drain()
  const first = Promise.withResolvers()
  const last = Promise.withResolvers()
  const task = enqueue(() => first.promise)
  const checkpoint = drain()
  const later = enqueue(() => last.promise)
  let reached = false
  checkpoint.then(() => { reached = true })
  await Promise.resolve()
  assert.equal(reached, false)
  first.reject('failed')
  await assert.rejects(task, error => error === 'failed')
  assert.equal(await checkpoint, undefined)
  assert.equal(reached, true)
  last.resolve('done')
  assert.equal(await later, 'done')
  await drain()
})

test('reentrant work joins the tail and another queue can advance independently', async () => {
  const queue = createQueue()
  const events = []
  const first = queue.enqueue(async () => {
    events.push('first')
    queue.enqueue(() => events.push('nested'))
    await createQueue().enqueue(() => events.push('independent'))
  })
  queue.enqueue(() => events.push('second'))
  await first
  await queue.drain()
  assert.deepEqual(events, ['first', 'independent', 'second', 'nested'])
})

test('arbitrary mixes of successful and failed tasks never overlap or disappear', async () => {
  await fc.assert(fc.asyncProperty(fc.array(fc.boolean(), { maxLength: 60 }), async failures => {
    const queue = createQueue()
    const calls = []
    const tasks = failures.map((fail, index) => queue.enqueue(async () => {
      calls.push(['start', index])
      await Promise.resolve()
      calls.push(['end', index])
      if (fail) throw new Error('failed')
      return index
    }))
    const results = await Promise.allSettled(tasks)
    assert.deepEqual(calls, failures.flatMap((_, i) => [['start', i], ['end', i]]))
    assert.deepEqual(results.map(result => result.status), failures.map(fail => fail ? 'rejected' : 'fulfilled'))
  }))
})

test('one stalled key blocks neither other keys nor their drains', async () => {
  const { enqueue, drain } = createKeyedQueue()
  const gate = Promise.withResolvers()
  const key = {}
  const events = []
  const pending = enqueue(key, async () => {
    events.push('blocked')
    await gate.promise
  })
  const waiting = enqueue(key, () => events.push('waiting'))
  const independent = enqueue({}, () => events.push('independent'))
  await independent
  await drain('unused')
  assert.deepEqual(events, ['blocked', 'independent'])
  gate.resolve()
  await drain(key)
  assert.deepEqual(events, ['blocked', 'independent', 'waiting'])
  await Promise.all([pending, waiting])
})

test('an earlier completion cannot free the key while its successor is active', async () => {
  const { enqueue, drain } = createKeyedQueue()
  const running = Promise.withResolvers()
  const gate = Promise.withResolvers()
  const events = []
  const failed = enqueue(NaN, () => { throw new Error('conflict') })
  const second = enqueue(NaN, async () => {
    running.resolve()
    await gate.promise
    events.push(2)
  })
  await assert.rejects(failed, /conflict/)
  await running.promise
  const third = enqueue(NaN, () => events.push(3))
  await Promise.resolve()
  assert.deepEqual(events, [])
  gate.resolve()
  await drain(NaN)
  await Promise.all([second, third])
  assert.deepEqual(events, [2, 3])
  assert.equal(await enqueue(NaN, () => 'again'), 'again')
})

test('hasPending covers the entire key lifetime and clears on either outcome', async () => {
  const { enqueue, hasPending, drain } = createKeyedQueue()
  const gate = Promise.withResolvers()
  assert.equal(hasPending('a'), false)
  const first = enqueue('a', () => hasPending('a'))
  assert.equal(hasPending('a'), true)
  assert.equal(hasPending('b'), false)
  const last = enqueue('a', () => gate.promise)
  assert.equal(await first, true)
  assert.equal(hasPending('a'), true)
  gate.reject(new Error('failed'))
  await assert.rejects(last, /failed/)
  assert.equal(hasPending('a'), false)
  await enqueue('a', () => 1)
  await drain('a')
  assert.equal(hasPending('a'), false)
})

test('synchronous results undergo one thenable check and operations receive no arguments', async () => {
  const queue = createQueue()
  let reads = 0
  const value = {
    get then() {
      if (++reads > 1) throw new Error('second lookup')
      return undefined
    },
  }
  const result = await queue.enqueue(function () {
    assert.equal(arguments.length, 0)
    return value
  })
  assert.equal(result, value)
  assert.equal(reads, 1)
})

test('throwing then getters and repeated settlement cannot break the next submission', async () => {
  const queue = createKeyedQueue()
  const reason = {}
  const first = queue.enqueue(-0, () => ({ get then() { throw reason } }))
  const second = queue.enqueue(+0, () => ({
    then(resolve, reject) {
      resolve({ then: accept => accept(42) })
      reject(reason)
    },
  }))
  const boundary = queue.drain(0)
  await assert.rejects(first, error => error === reason)
  assert.equal(await second, 42)
  assert.equal(await boundary, undefined)
  assert.equal(queue.hasPending(-0), false)
})

test('direct and bound submissions share one order through failures, delays and checkpoints', async () => {
  const submission = fc.record({
    key: fc.integer({ min: 0, max: 4 }),
    bound: fc.boolean(),
    fail: fc.boolean(),
    delay: fc.nat(4),
    checkpoint: fc.boolean(),
  })
  await fc.assert(fc.asyncProperty(fc.array(submission, { maxLength: 80 }), async tasks => {
    const queue = createKeyedQueue()
    const views = Array.from({ length: 5 }, (_, key) => bindQueue(queue, key))
    const active = new Set()
    const starts = []
    const finished = new Set()
    const checks = []
    const pending = tasks.map(({ key, bound, fail, delay, checkpoint }, index) => {
      async function run() {
        assert.equal(queue.hasPending(key), true)
        assert.equal(active.has(key), false)
        active.add(key)
        starts.push(index)
        for (let turn = 0; turn < delay; turn++) await Promise.resolve()
        active.delete(key)
        finished.add(index)
        if (fail) throw index
        return index
      }
      const result = bound ? views[key].enqueue(run) : queue.enqueue(key, run)
      assert.equal(queue.hasPending(key), true)
      if (checkpoint) {
        const ready = bound ? queue.drain(key) : views[key].drain()
        checks.push(ready.then(() => assert.equal(finished.has(index), true)))
      }
      return result
    })
    const [results] = await Promise.all([Promise.allSettled(pending), ...checks])
    assert.deepEqual(results, tasks.map(({ fail }, index) =>
      fail ? { status: 'rejected', reason: index } : { status: 'fulfilled', value: index }))
    for (const key of new Set(tasks.map(task => task.key))) {
      assert.deepEqual(starts.filter(i => tasks[i].key === key),
        tasks.flatMap((task, i) => task.key === key ? [i] : []))
      assert.equal(queue.hasPending(key), false)
    }
  }))
})

test('a direct self-resolution rejects and releases the key for the next operation', async () => {
  const queue = createKeyedQueue()
  const self = queue.enqueue('a', () => self)
  const next = queue.enqueue('a', () => 42)
  await assert.rejects(self, TypeError)
  assert.equal(await next, 42)
  assert.equal(queue.hasPending('a'), false)
})

test('a caller deadline leaves a running write in order and preserves a late failure', async () => {
  const writes = createQueue()
  const gate = Promise.withResolvers()
  const deadline = Promise.withResolvers()
  const log = []
  const saved = writes.enqueue(() => {
    log.push('first')
    return gate.promise
  })
  const status = Promise.race([
    saved.then(() => 'saved'),
    deadline.promise.then(() => 'still pending'),
  ])
  const later = writes.enqueue(() => log.push('second'))
  deadline.resolve()
  assert.equal(await status, 'still pending')
  assert.deepEqual(log, ['first'])
  const failure = new Error('offline')
  gate.reject(failure)
  await assert.rejects(saved, error => error === failure)
  await later
  assert.deepEqual(log, ['first', 'second'])
})

test('detached views follow the current tail even after idle and re-entry', async () => {
  const queue = createKeyedQueue()
  const { enqueue, hasPending } = queue
  const key = () => {}
  const view = bindQueue(queue, key)
  const { enqueue: submit, drain } = bindQueue(queue, key)
  assert.equal(hasPending(key), false)
  const events = []
  const first = submit(() => {
    events.push('first')
    view.enqueue(() => events.push('nested'))
    throw 0
  })
  const second = enqueue(key, () => events.push('direct'))
  await assert.rejects(first, error => error === 0)
  await drain()
  assert.equal(await second, 2)
  assert.deepEqual(events, ['first', 'direct', 'nested'])
  assert.equal(hasPending(key), false)
  const gate = Promise.withResolvers()
  const again = enqueue(key, () => gate.promise)
  const last = submit(() => events.push('last'))
  await bindQueue(queue, () => {}).enqueue(() => events.push('other'))
  gate.resolve()
  await Promise.all([again, last])
  assert.deepEqual(events.slice(3), ['other', 'last'])
})

test('instrumenting one checkpoint cannot intercept another owner or a later write', async () => {
  const queue = createKeyedQueue()
  const view = bindQueue(queue, 'draft')
  const gate = Promise.withResolvers()
  const write = view.enqueue(() => gate.promise)
  const checkpoint = queue.drain('draft')
  checkpoint.then = () => { throw Error('instrumented') }
  const done = view.drain()
  const next = queue.enqueue('draft', () => 42)
  gate.resolve()
  await write
  assert.equal(await done, undefined)
  assert.equal(await next, 42)
})

test('binding uses the chosen owner and returns its exact promises without needing inspection', async () => {
  const submitted = Promise.resolve(7)
  const checkpoint = Promise.resolve()
  const operation = () => 7
  const host = {
    enqueue(key, run) {
      assert.equal(this, host)
      assert.equal(key, 'draft')
      assert.equal(run, operation)
      return submitted
    },
    drain(key) {
      assert.equal(this, host)
      assert.equal(key, 'draft')
      return checkpoint
    },
  }
  const { enqueue, drain } = bindQueue(host, 'draft')
  assert.equal(enqueue(operation), submitted)
  assert.equal(drain(), checkpoint)
  assert.equal(await submitted, 7)
})

test('a view cannot bypass a replacement layer on a decorated queue', async () => {
  const original = createKeyedQueue()
  const calls = []
  const decorated = {
    ...original,
    enqueue(key, run) {
      calls.push(['submit', key])
      return original.enqueue(key, run)
    },
    drain(key) {
      calls.push(['checkpoint', key])
      return original.drain(key)
    },
  }
  const view = bindQueue(decorated, 1)
  const write = view.enqueue(() => 42)
  await view.drain()
  assert.equal(await write, 42)
  assert.deepEqual(calls, [['submit', 1], ['checkpoint', 1]])
})
