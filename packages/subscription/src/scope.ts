type Synchronous<Result> = [Extract<Result, PromiseLike<unknown>>] extends [never] ? unknown : never

export type Scope = {
  readonly closed: boolean
  /** Register synchronous cleanup and return an early release function. Await async work separately. */
  readonly defer: <Result>(cleanup: (() => Result) & Synchronous<Result>) => () => void
  /** Release all remaining registrations in reverse order. */
  readonly dispose: () => void
}

function check(result: unknown) {
  if (result !== null && (typeof result === 'object' || typeof result === 'function')
    && 'then' in result && typeof result.then === 'function') {
    // Observe native rejections without starting lazy thenables.
    try {
      void Promise.prototype.then.call(result, undefined, () => {})
    } catch { /* Non-native thenable. */ }
    throw new TypeError('Scope setup and cleanup must be synchronous')
  }
}

function registration(group: Set<() => void> | undefined, action: (() => unknown) | undefined) {
  function release() {
    if (!action) return
    const run = action
    action = undefined
    if (group?.size) group.delete(release)
    group = undefined
    check(run())
  }
  if (group) group.add(release)
  else release()
  return release
}

/** Group synchronous registrations and roll them back if setup fails. */
export function createScope<Result = void>(setup?: ((scope: Scope) => Result) & Synchronous<Result>): Scope {
  let pending: Set<() => void> | undefined
  let closed = false

  function defer(cleanup: () => unknown) {
    if (typeof cleanup !== 'function') throw new TypeError('Expected a cleanup function')
    if (!closed) pending ??= new Set()
    return registration(pending, cleanup)
  }

  function dispose() {
    if (closed) return
    closed = true
    if (!pending) return
    const remaining = [...pending]
    // Clear once for all releases.
    pending.clear()
    pending = undefined
    let errors: unknown[] | undefined
    while (remaining.length) {
      try {
        remaining.pop()!()
      } catch (error) {
        (errors ??= []).push(error)
      }
    }
    if (errors) throw errors.length === 1 ? errors[0] : new AggregateError(errors, 'Scope cleanup failed')
  }

  const scope: Scope = { get closed() { return closed }, defer, dispose }
  try {
    check(setup?.(scope))
  } catch (error) {
    try {
      dispose()
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Scope setup and cleanup failed', { cause: cleanupError })
    }
    throw error
  }
  return scope
}
