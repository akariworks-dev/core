import { createSubscription } from '../src/index.js'
import { createScope } from '../src/scope.js'
import { createSnapshotReader, type SnapshotReader } from '../src/reader.js'

const source = createSubscription({ getSnapshot: () => ({ page: 1 }) })
export const reader = createSnapshotReader({ ...source, select: state => state.page.toFixed() })
reader.getSnapshot().toLowerCase()
const stop = reader.subscribe(() => reader.getSnapshot())
stop()
// @ts-expect-error A signal carries no stale payload.
reader.subscribe((page: string) => page)
// @ts-expect-error The selected page is a string.
reader.getSnapshot().toFixed()
// @ts-expect-error The source determines the selector's input.
createSnapshotReader({ ...source, select: (value: string) => value.length })

const register = () => Object.assign(() => true, { cancelPending: () => false })
export const label = createSnapshotReader({
  getSnapshot: () => ({ cents: 10 }),
  subscribe: register,
  select: product => product.cents.toFixed(),
})
export const release = createSnapshotReader({
  getSnapshot: () => 1,
  subscribe: () => async () => {},
  select: value => value > 0,
}).subscribe(() => {})

// @ts-expect-error Scope cannot await the source's release.
createScope().defer(release)
const minimal: SnapshotReader<string> = label
// @ts-expect-error The minimal contract intentionally hides source capabilities.
minimal.subscribe(() => {}).cancelPending()
const explicit = createSnapshotReader<number, string>({
  getSnapshot: () => 10, subscribe: register, select: String,
})
explicit.getSnapshot().toUpperCase()
// @ts-expect-error Supplying two type arguments uses the default handle.
explicit.subscribe(() => {}).cancelPending()
