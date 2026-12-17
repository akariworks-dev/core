import { createAbortableSingleFlight, type FlightContext } from '../src/abortable.js'

const users = createAbortableSingleFlight(({ key: id, shared: signal }: FlightContext<number>) => {
  signal.throwIfAborted()
  // @ts-expect-error The operation cannot cancel its callers.
  signal.abort()
  return id === 1 ? { name: 'Ada' } : Promise.resolve({ id })
})
const user = await users.run(1, new AbortController().signal)
if ('name' in user) user.name.toLowerCase()
else user.id.toFixed()
users.join(1).shared?.throwIfAborted()
// @ts-expect-error Differently keyed requests cannot join this flight.
users.run('1')
// @ts-expect-error The caller's controller is private.
users.run(1, new AbortController())
// @ts-expect-error Both result branches must be handled.
user.name.toUpperCase()
// @ts-expect-error Only the bound key type is accepted.
users.join(false)

const fetches = createAbortableSingleFlight<string, number>()
const result = await fetches.run('a', async ({ shared }) => shared.aborted ? 0 : 1)
result.toFixed()
// @ts-expect-error Joiners must agree on one result type.
fetches.run('a', () => false)
// @ts-expect-error An untyped instance may already be running a different operation.
const unsafe: number = await createAbortableSingleFlight().run(1, () => 3)
void unsafe

// Apply the default after lookup, keeping undefined and 1 distinct.
function loadPage({ key: page = 1, shared: signal }: FlightContext<number | undefined>) {
  signal.throwIfAborted()
  return Promise.resolve({ page })
}
const pages = createAbortableSingleFlight(loadPage)
const first = await pages.run(undefined)
first.page.toFixed()
pages.run(2)
// @ts-expect-error The numeric default rules out string keys.
pages.run('next')
// @ts-expect-error Page data keeps its numeric field after awaiting.
first.page.toUpperCase()

const unchecked = createAbortableSingleFlight(({ key, shared }) => ({ key, aborted: shared.aborted }))
const item = await unchecked.run('a')
const active: boolean = !item.aborted
// @ts-expect-error Callers can supply different keys and must narrow the result first.
item.key.toUpperCase()
// @ts-expect-error A shared signal is not dynamically typed.
item.aborted.toUpperCase()
void active

export const catalog = createAbortableSingleFlight(({ key: page, shared: signal }: FlightContext<number>) => {
  signal.throwIfAborted()
  return page === 1 ? { page } : Promise.resolve({ page })
})
export const load = (page = 1, signal?: AbortSignal) => catalog.run(page, signal)
const entry = await load()
entry.page.toFixed()
load(undefined, new AbortController().signal)
load(2)
// @ts-expect-error The wrapper preserves numeric keys.
load('2')
// @ts-expect-error Callers must normalize keys before lookup.
catalog.join()
// @ts-expect-error A second factory argument is unsupported.
createAbortableSingleFlight((page: number) => page, {})
// @ts-expect-error The original binding still needs a key.
users.run()


export const prices = createAbortableSingleFlight(
  async ({ key, shared }: FlightContext<string>) => {
    shared.throwIfAborted()
    return key.length
  },
)
export const readPrice = prices.run
export const joinPrice = prices.join
export const orders = createAbortableSingleFlight<number, string>()

function checkInference() {
  const calls = createAbortableSingleFlight<string, ReturnType<typeof readPrice>>()
  const joined = calls.join('tea', ({ key }) => readPrice(key))
  joined.then(value => value.toFixed())
  // @ts-expect-error fulfillment receives the price even when the loader returns a promise
  joined.result.then(value => value.then(Number))
  const sample = prices.join('tea')
  sample.result.then(price => price.toFixed())
  // @ts-expect-error the bound key is inferred from the operation
  prices.run(1)
  // @ts-expect-error construction requires a start function
  createAbortableSingleFlight({})
  // @ts-expect-error a legacy positional callback needs an explicit adapter
  createAbortableSingleFlight((key: string, signal: AbortSignal) => signal.aborted ? 0 : key.length)
  const unknownResult = createAbortableSingleFlight().run('tea', () => 1)
  // @ts-expect-error an unbound follower may join work returning a different result
  unknownResult.then(value => value.toFixed())
}

void checkInference
