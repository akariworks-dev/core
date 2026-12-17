import { audit, change, committed, draft, forward, keyed, plain, receipt, submit, ticketed } from './queue.types.js'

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

committed.then(value => {
  value.version.toFixed()
  // @ts-expect-error The bound operation retains its result type.
  value.version.trim()
})
draft.enqueue(() => 'saved').then(value => value.toUpperCase())
// @ts-expect-error A serial view does not grant access to other keys.
draft.enqueue('profile', () => 1)

submit(() => Math.random() > 0.5 ? 'saved' as const : Promise.resolve(20 as const)).then(value => {
  const outcome: 'saved' | 20 = value
  // @ts-expect-error A forwarded submission preserves both possible values.
  const alwaysSaved: 'saved' = value
  void [outcome, alwaysSaved]
})
// @ts-expect-error A bound view grants no access to the owner's other keys.
draft.hasPending('profile')

const { enqueue, drain } = audit
const sync = enqueue(() => 'result')
const checkpoint = drain()
const key: 'draft' | 'profile' = checkpoint.key
const ticket: 1 = sync.ticket
// @ts-expect-error Operation and checkpoint capabilities stay separate.
void checkpoint.ticket
// @ts-expect-error The ordinary overload has no tracking metadata.
void plain.enqueue(() => 1).ticket
ticketed.then(value => value.revision.toFixed())
const [changeResult, text, ready] = await Promise.all([ticketed, sync, checkpoint])
changeResult.revision.toFixed()
text.trim()
const done: void = ready
// @ts-expect-error Additional fields do not erase or change the fulfillment value.
changeResult.revision.trim()
// @ts-expect-error The ticket belongs to the submission, never to its result.
void changeResult.ticket
const revision = await Promise.resolve(ticketed)
revision.revision.toFixed()
// @ts-expect-error The operation result remains numeric after adoption.
revision.revision.trim()
forward(keyed, 'draft').enqueue(async () => 1).then(value => value.toFixed())
void [key, ticket, done]
