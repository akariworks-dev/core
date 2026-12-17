import { createSubscription } from '../src/index.js'
import { waitFor, type WaitForOptions } from '../src/wait-for.js'

const events = createSubscription<number>()
declare const signal: AbortSignal | undefined
const options: WaitForOptions = { subscribe: events.subscribe, ready: () => true, signal }
const pending: Promise<void> = waitFor(options)
waitFor({ ...options, subscribe: () => async () => {} })
// @ts-expect-error Registration must return the cleanup function immediately.
waitFor({ ...options, subscribe: async () => () => {} })
// @ts-expect-error A readiness predicate reads the latest state synchronously.
waitFor({ ...options, ready: async () => true })
// @ts-expect-error The source must supply a cleanup function.
waitFor({ ...options, subscribe: () => {} })
void pending
