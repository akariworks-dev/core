import { createBatcher, type Batcher, type BatchOptions } from '../src/index.js'

const options: BatchOptions = { schedule: flush => flush() }
const batcher: Batcher = createBatcher(options)
const value: 'ready' = batcher.batch(() => 'ready' as const)
batcher.schedule(() => {})
// @ts-expect-error Notification callbacks receive no arguments.
batcher.schedule((message: string) => message)
// @ts-expect-error The supplied scheduler receives a flush function.
createBatcher({ schedule: (count: number) => count + 1 })
const jobs: Array<() => void> = []
createBatcher({ schedule: flush => jobs.push(flush) })
const timers = new Set<() => void>()
createBatcher({ schedule(flush) { timers.add(flush); return () => timers.delete(flush) } })
createBatcher({ schedule(flush) { timers.add(flush); return { cancel: () => timers.delete(flush) } } })
// @ts-expect-error a promise cannot confirm synchronous registration
createBatcher({ schedule: async flush => { await Promise.resolve(); flush() } })
// @ts-expect-error the refusal path can return a promise
createBatcher({ schedule: flush => Math.random() ? 1 : Promise.resolve().then(flush) })
const deferred = { schedule: async flush => flush() } satisfies BatchOptions
// @ts-expect-error satisfies preserves the return type of the scheduler
createBatcher(deferred)
// An explicit annotation erases the promise. Exercise the runtime guard separately.
const hidden: BatchOptions = deferred
createBatcher(hidden)
void value

declare const prices: (listener: (price: number) => void) => () => void
const stop = batcher.subscribe(prices, () => {})
const covered: boolean = stop.cancelPending()
const skipped: boolean = stop()
// @ts-expect-error A batched listener reads the current snapshot and receives no event.
batcher.subscribe(prices, (price: number) => price.toFixed())
// @ts-expect-error A registration must return a cleanup function.
batcher.subscribe(() => {}, () => {})
// @ts-expect-error Unsubscribing needs no input.
stop(1)
void [covered, skipped]

const views = createBatcher({ schedule: flush => flush() })
export const snapshot = views.batch(() => ({ status: 'ready' as const, count: 1 }))
export const detach = views.subscribe(prices, () => {})
// @ts-expect-error Async registration cannot provide immediate cleanup.
views.subscribe(async () => () => {}, () => {})

// @ts-expect-error Cleanup itself must also be synchronous.
views.subscribe(() => async () => {}, () => {})
declare const sometimes: () => boolean | Promise<void>
// @ts-expect-error A possible promise is enough to lose synchronous cleanup.
views.subscribe(() => sometimes, () => {})
views.subscribe(() => () => true, () => {})
const erased: () => void = async () => {}
views.subscribe(() => erased, () => {})
// @ts-expect-error reject a visible async cleanup after contextual typing of notify
views.subscribe(notify => { notify(); return async () => {} }, () => {})
