import { catalog, load } from './abortable.types.js'
import { profiles } from './single-flight.types.js'

const first = await load()
first.page.toFixed()
catalog.run(2)
catalog.join(1).shared?.throwIfAborted()
// @ts-expect-error Emitting the instance cannot widen the wrapper key.
load('2')
// @ts-expect-error The value still comes from the operation.
first.page.toUpperCase()

const profile = await profiles.run(7)
profile.id.toFixed()
// @ts-expect-error The emitted operation still requires a numeric key.
profiles.run('7')
// @ts-expect-error The returned object has no email.
void profile.email

import { createSingleFlight } from './single-flight.types.js'
import { prices, orders, readPrice, joinPrice } from './abortable.types.js'

const { join } = prices
const entry = join('tea', AbortSignal.abort())
entry.shared?.throwIfAborted()
entry.result.then(price => price.toFixed())
orders.join(1, ({ shared }) => String(shared.aborted)).result.then(id => id.trim())
// @ts-expect-error a different caller cannot look up a key
prices.getSignal('tea')
// @ts-expect-error this loader already belongs to the registry
prices.join('tea', () => 1)
// @ts-expect-error a caller cannot cancel the transport directly
entry.shared?.abort()
// @ts-expect-error an order needs its operation
orders.join(1)
// @ts-expect-error a plain promise cannot stand in for an abortable participation
const participate: typeof join = createSingleFlight((sku: string) => sku.length).run

// @ts-expect-error a signal is not a loader
orders.join(1, AbortSignal.abort())
// @ts-expect-error signal identity is read-only
entry.shared = undefined
entry.then(price => price.toFixed())
const { then } = entry
// @ts-expect-error a detached then method lacks its handle
then(price => price.toFixed())
const recovered: Promise<string | number> = entry.then(undefined, reason => {
  // @ts-expect-error rejection reasons must be narrowed before reading a message
  void reason.message
  return 'offline'
})
const pending: PromiseLike<number> = entry
const projected: Promise<string> = entry.then(price => price.toFixed())
const unwrapped: Promise<number> = Promise.resolve(entry)
const price = await entry
price.toFixed()
// @ts-expect-error awaiting consumes the participation and yields the value
void price.shared
// @ts-expect-error use result for native promise methods
entry.catch(() => {})
const forwarded = async () => joinPrice('tea')
const plain: Promise<number> = forwarded()
const copied = { ...entry }
// @ts-expect-error the prototype method is absent from copied fields
copied.then()
const id = await orders.join(1, ({ key }) => key.toFixed())
id.trim()
// @ts-expect-error the per-call value is a string
id.toFixed()
// @ts-expect-error a bound price loader returns a number
entry.result.then(price => price.trim())

orders.join(1, ({ shared, key }) => {
  shared.throwIfAborted()
  return key.toFixed()
})
// @ts-expect-error a loader receives one context
orders.run(1, (key: number, shared: AbortSignal) => shared.aborted ? "" : key.toFixed())
// @ts-expect-error a legacy signal-only loader requires an explicit adapter
orders.join(1, (signal: AbortSignal) => String(signal.aborted))
// @ts-expect-error a registry accepts one key domain
orders.join('tea', () => 'tea')

readPrice('tea').then(price => price.toFixed())
joinPrice('tea').result.then(price => price.toFixed())
// @ts-expect-error detached methods retain the key type
readPrice(1)
// @ts-expect-error each caller supplies a signal, not a controller
joinPrice('tea', new AbortController())

// Structural compatibility alone cannot describe cancellation or promise identity.
const fixed = createSingleFlight((key: string) => key.length)
const variable = createSingleFlight<number, string>()
const acceptsSignal: typeof prices.run = fixed.run
const acceptsBareKey: typeof fixed.run = prices.run
const acceptsBareLoader: typeof variable.run = orders.run
// @ts-expect-error a basic registry cannot supply the transport context to a loader
const withContext: typeof orders.run = variable.run
// @ts-expect-error independent participation requires access to join
const independent: typeof prices = fixed

void [participate, recovered, pending, projected, unwrapped, plain, acceptsSignal, acceptsBareKey, acceptsBareLoader, withContext, independent]
