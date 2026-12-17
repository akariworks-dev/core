import { detach, snapshot } from './batch.types.js'

const ready: 'ready' = snapshot.status
snapshot.count.toFixed()
const pending: boolean = detach.cancelPending()
const discarded: boolean = detach()
// @ts-expect-error The result retains its inferred fields.
void snapshot.missing
// @ts-expect-error Cancellation is per registration.
detach.cancelPending('id')
void [ready, pending, discarded]
