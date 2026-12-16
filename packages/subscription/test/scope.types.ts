import { createScope, type Scope } from '../src/scope.js'
import { createSubscription } from '../src/index.js'

const events = createSubscription<number>()
const scope = createScope(({ defer }) => {
  const remove = defer(events.subscribe(value => value.toFixed()))
  remove()
  defer(() => true)
})
const closed: boolean = scope.closed
const stop: () => void = scope.dispose
declare function setup(scope: Scope): void
createScope(setup)
void [closed, stop]
// @ts-expect-error Scope lifetime is controlled through dispose().
scope.closed = true
// @ts-expect-error A registration needs a function.
scope.defer('stop')
// @ts-expect-error Async cleanup needs an owner that will await it.
scope.defer(async () => {})
// @ts-expect-error A callback cannot conditionally start asynchronous cleanup.
scope.defer(() => Math.random() > 0.5 ? Promise.resolve() : undefined)
// @ts-expect-error Setup is a synchronous transaction.
createScope(async ({ defer }) => { defer(() => {}) })
