import { change, keyed, receipt } from './queue.types.js'

receipt.then(value => {
  value.revision.toFixed()
  // @ts-expect-error The async result retains its numeric field.
  value.revision.trim()
})
change.then(value => {
  value.id.trim()
  // @ts-expect-error The synchronous result retains its string field.
  value.id.toFixed()
})
// @ts-expect-error Exporting the queue preserves its key domain.
keyed.enqueue('other', () => 1)
