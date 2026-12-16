import { createSubscription, type Subscription } from '../src/index.js'

const events: Subscription<{ price: number }> = createSubscription()
const off: () => void = events.subscribe(product => product.price.toFixed())
events.emit({ price: 42 })
off()
// @ts-expect-error Listeners receive the event type.
events.subscribe((event: string) => event.toUpperCase())
// @ts-expect-error Incomplete events are rejected.
events.emit({})
createSubscription<void>().emit()

export const prices = createSubscription({ getSnapshot: () => ({ price: 42 }) })
prices.subscribe(item => item.price.toFixed())
const { emit, getSnapshot } = prices
emit()
getSnapshot().price.toFixed()
// @ts-expect-error The source provides the payload.
prices.emit({ price: 0 })
// @ts-expect-error The callback receives the inferred snapshot.
prices.subscribe(item => item.name)
// @ts-expect-error A source must agree with the requested event type.
createSubscription<number>({ getSnapshot: () => '42' })
// @ts-expect-error There is no source of event data to infer from.
createSubscription().subscribe(item => item.price)
