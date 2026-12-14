import { catalog, load } from './abortable.types.js'
import { profiles } from './single-flight.types.js'

const first = await load()
first.page.toFixed()
catalog.run(2)
catalog.getSignal(1)?.throwIfAborted()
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
