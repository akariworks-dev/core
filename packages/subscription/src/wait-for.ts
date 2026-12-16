export type WaitForOptions = {
  /** Synchronously read the current condition. */
  readonly ready: () => boolean
  /** Register immediately. The returned cleanup function may release resources asynchronously. */
  readonly subscribe: (notify: () => void) => () => void
  readonly signal?: AbortSignal | undefined
}

function invalidResult(value: unknown, message: string, dispose?: (result: unknown) => void): never {
  // A registration may still release its listener. Never adopt a lazy thenable to find out.
  try {
    void Promise.prototype.then.call(value, dispose, () => {}).catch(() => {})
  } catch {
    // Other invalid results require no cleanup.
  }
  throw new TypeError(message)
}

// A source may keep a queued notification after teardown or failed registration.
type Target = { run: (() => void) | undefined }

function forward(target: Target) {
  return () => target.run?.()
}

function check(ready: WaitForOptions['ready']) {
  const result = ready()
  if (typeof result !== 'boolean') invalidResult(result, 'ready must return a boolean synchronously')
  return result
}

// Pending cleanup must not retain ready or signal.
async function settle(
  unsubscribe: () => unknown,
  resolve: () => void,
  reject: (error: unknown) => void,
  ok: boolean,
  reason: unknown,
) {
  try {
    const cleanup = unsubscribe()
    if (cleanup !== undefined) await cleanup
  } catch (error) {
    reject(ok ? error : new AggregateError([reason, error], 'Wait and cleanup failed'))
    return
  }
  if (ok) resolve()
  else reject(reason)
}

/** Resolve on readiness, observing changes only while the condition is false. */
export function waitFor({ ready, subscribe, signal }: WaitForOptions): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    function finish(ok: boolean, reason?: unknown) {
      if (!target.run) return
      target.run = undefined
      signal?.removeEventListener('abort', abort)
      void settle(stop, resolve, reject, ok, reason)
    }

    function abort() {
      if (signal?.aborted) finish(false, signal.reason)
    }

    function notify() {
      try {
        // An earlier abort listener may publish first.
        signal?.throwIfAborted()
        if (check(ready)) finish(true)
      } catch (error) {
        finish(false, error)
      }
    }

    signal?.throwIfAborted()
    const initial = check(ready)
    signal?.throwIfAborted()
    if (initial) return resolve()

    // Recheck after startup, including synchronous changes and aborts.
    const target: Target = { run: undefined }
    const stop = subscribe(forward(target))
    if (typeof stop !== 'function') {
      // An async registration may already have attached a listener.
      invalidResult(stop, 'subscribe must return an unsubscribe function synchronously', cleanup => {
        if (typeof cleanup === 'function') return cleanup()
      })
    }
    target.run = notify
    signal?.addEventListener('abort', abort)
    notify()
  })
}
