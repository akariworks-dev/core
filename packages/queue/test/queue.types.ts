import { bindQueue, createKeyedQueue, createQueue, type KeyedQueue, type Queue } from '../src/index.js'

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

export const draft = bindQueue(keyed, 'draft')
export const committed = draft.enqueue(async () => ({ version: 1 }))
// @ts-expect-error A view cannot be created outside the key domain.
bindQueue(keyed, 'other')

const host = { enqueue: keyed.enqueue, drain: keyed.drain }
export const { enqueue: submit } = bindQueue(host, 'profile')
// @ts-expect-error The owner determines the key domain.
bindQueue(host, 'unknown')
// @ts-expect-error A full serial view requires a real submission boundary.
bindQueue({ enqueue: keyed.enqueue }, 'draft')
// @ts-expect-error A view cannot invent the result of the operation.
bindQueue({ enqueue: async () => 1, drain: keyed.drain }, 'draft')

// A decorator can use the key literal as context without annotating its parameters.
export const viaAdapter = bindQueue({
  enqueue: (key, run) => keyed.enqueue(key, run),
  drain: key => keyed.drain(key),
}, 'draft')

const tracked = {
  enqueue<T>(key: 'draft' | 'profile', operation: () => T) {
    return Object.assign(keyed.enqueue(key, operation), { ticket: 1 } as const)
  },
  drain(key: 'draft' | 'profile') {
    return Object.assign(keyed.drain(key), { key })
  },
}
export const audit = bindQueue(tracked, 'draft')
export const ticketed = audit.enqueue(async () => ({ revision: 1 }))
ticketed.ticket.toFixed()
// @ts-expect-error The fields supplied by the owner remain readonly.
ticketed.ticket = 1
// @ts-expect-error The key applies to both methods.
bindQueue(tracked, 'missing')

declare const byKey: {
  enqueue<T>(key: 'draft', operation: () => T): Promise<Awaited<T>>
  enqueue<T>(key: 'profile', operation: () => T): Promise<Awaited<T>> & { ticket: number }
  drain(key: 'draft'): Promise<void>
  drain(key: 'profile'): Promise<void> & { count: number }
}
export const plain = bindQueue(byKey, 'draft')
// @ts-expect-error A different key's overload cannot grant access to its ticket.
void plain.enqueue(() => 1).ticket
// @ts-expect-error A different key's checkpoint cannot grant access to its fields.
void plain.drain().count

export function forward<Key>(owner: KeyedQueue<Key>, key: Key) {
  return bindQueue(owner, key)
}
