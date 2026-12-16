import { prices } from './subscription.types.js'
import { label, reader, release } from './reader.types.js'

prices.getSnapshot().price.toFixed()
reader.getSnapshot().toUpperCase()
// @ts-expect-error Snapshot emission stays parameterless in declarations.
prices.emit({ price: 42 })
// @ts-expect-error A projected string does not expose the original page.
void reader.getSnapshot().page
// @ts-expect-error The emitted snapshot has no currency field.
prices.subscribe(value => value.currency)

const unregister = label.subscribe(() => label.getSnapshot().toUpperCase())
const cancelled: boolean = unregister.cancelPending()
const removed: boolean = unregister()
const completion: Promise<void> = release()
// @ts-expect-error Ordinary sources do not gain cancellation.
reader.subscribe(() => {}).cancelPending()
void [cancelled, removed, completion]
