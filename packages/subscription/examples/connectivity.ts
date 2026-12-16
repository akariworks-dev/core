import { createSubscription } from '@akariworks/subscription'
import { createSnapshotReader } from '@akariworks/subscription/reader'
import { createScope } from '@akariworks/subscription/scope'
import { waitFor } from '@akariworks/subscription/wait-for'

let connection = { online: false }
const changes = createSubscription({ getSnapshot: () => connection })
const online = createSnapshotReader({ ...changes, select: state => state.online })
const view = createScope(({ defer }) => {
  defer(online.subscribe(() => console.log(online.getSnapshot())))
})
try {
  const connected = waitFor({ ready: online.getSnapshot, subscribe: online.subscribe })
  connection = { online: true }
  changes.emit()
  await connected
} finally {
  view.dispose()
}
