import { createKeyedQueue, createQueue, type KeyedQueue, type Queue } from '../src/index.js'

const queue: Queue = createQueue()
const sync: Promise<number> = queue.enqueue(() => 1)
const asyncResult: Promise<string> = queue.enqueue(async () => 'saved')
const union: Promise<string | number> = queue.enqueue(() => Math.random() > 0.5 ? 'x' : Promise.resolve(1))
const checkpoint: Promise<void> = queue.drain()
// @ts-expect-error Submit a deferred operation, never an already-started promise.
queue.enqueue(Promise.resolve(1))
// @ts-expect-error No result from another task is passed in.
queue.enqueue((previous: string) => previous)
// @ts-expect-error Different tasks have independent result types.
const invalid: Promise<number> = queue.enqueue(async () => 'text')
void [sync, asyncResult, union, checkpoint, invalid]

const changes: KeyedQueue<number> = createKeyedQueue<number>()
const saved: Promise<{ id: number }> = changes.enqueue(1, async () => ({ id: 1 }))
const done: Promise<void> = changes.drain(1)
// @ts-expect-error The key type is fixed per queue.
changes.enqueue('1', () => 1)
// @ts-expect-error Waiting on a keyed queue requires a key.
changes.drain()
void [saved, done]

const active: boolean = changes.hasPending(1)
// @ts-expect-error Checking activity takes the same key type as submitting work.
changes.hasPending('1')
void active

export const receipt = createQueue().enqueue(async () => ({ revision: 1, saved: true }))
export const keyed = createKeyedQueue<'draft' | 'profile'>()
export const change = keyed.enqueue('draft', () => ({ id: 'a' }))
