type Start<Value> = (signal: AbortSignal) => Value | PromiseLike<Value>
type Inspection<Key> = {
  /** The current transport signal, including before the operation starts. */
  readonly getSignal: (key: Key) => AbortSignal | undefined
}
export type AbortableSingleFlight<Key, Value> = Inspection<Key> & {
  readonly run: (key: Key, operation: Start<Value>, signal?: AbortSignal) => Promise<Value>
}
export type BoundAbortableSingleFlight<Key, Value> = Inspection<Key> & {
  readonly run: (key: Key, signal?: AbortSignal) => Promise<Value>
}

type Outcome<Value> = { value: Value } | { error: unknown }
type Calls<Value> = Set<(outcome: Outcome<Value>) => void>
type Flight<Value> = {
  readonly ctrl: AbortController
  detach: (() => void) | undefined
  readonly work: Promise<Value>
  /** The first caller has no signal and owns cleanup until settlement. */
  readonly pinned: boolean
  /** Once a signal joins, route all later calls through this set to preserve order. */
  calls: Calls<Value> | undefined
}

function observe<Value>(work: Promise<Value>, finish: ((outcome: Outcome<Value>) => void) | undefined) {
  void work.then(value => finish?.({ value }), error => finish?.({ error }))
  return () => { finish = undefined }
}

/** Leave independently. Only the last cancellation interrupts the shared operation. */
export function createAbortableSingleFlight<Key, Result>(
  operation: (key: Key, signal: AbortSignal) => Result,
): BoundAbortableSingleFlight<Key, Awaited<Result>>
export function createAbortableSingleFlight<Key, Value>(): AbortableSingleFlight<Key, Value>
export function createAbortableSingleFlight<Key, Value>(
  load?: (key: Key, signal: AbortSignal) => Value | PromiseLike<Value>,
) {
  const pending = new Map<Key, Flight<Value>>()
  const getSignal = (key: Key) => pending.get(key)?.ctrl.signal

  function run(key: Key, start: Start<Value>, signal?: AbortSignal): Promise<Value> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    let job = pending.get(key)
    if (!job) {
      const ctrl = new AbortController()
      const work = Promise.resolve().then(() => {
        ctrl.signal.throwIfAborted()
        return start(ctrl.signal)
      })
      job = { ctrl, work, pinned: !signal, calls: undefined, detach: undefined }
      pending.set(key, job)
      if (!signal) {
        const clear = () => pending.delete(key)
        void work.then(clear, clear)
      }
    }
    if (!job.calls && !signal) return job.work.then()
    const calls = job.calls ??= new Set()
    job.detach ??= observe<Value>(job.work, outcome => {
      if (!job.pinned) pending.delete(key)
      calls.forEach(call => call(outcome))
    })
    return listen(key, job, calls, signal)
  }

  function listen(key: Key, job: Flight<Value>, calls: Calls<Value>, signal?: AbortSignal) {
    return new Promise<Value>((resolve, reject) => {
      const complete = (outcome: Outcome<Value>) => {
        signal?.removeEventListener('abort', leave)
        return 'error' in outcome ? reject(outcome.error) : resolve(outcome.value)
      }
      const leave = () => {
        if (!signal?.aborted || !calls.delete(complete)) return
        signal.removeEventListener('abort', leave)
        const { reason } = signal
        reject(reason)
        if (!job.pinned && !calls.size) {
          pending.delete(key)
          job.detach!()
          job.ctrl.abort(reason)
        }
      }
      signal?.addEventListener('abort', leave)
      calls.add(complete)
    })
  }

  if (arguments.length > 1) throw new TypeError('Expected at most one operation')
  if (load === undefined) return { run, getSignal }
  if (typeof load !== 'function') throw new TypeError('Expected an operation')
  return { run: (key: Key, signal?: AbortSignal) => run(key, shared => load(key, shared), signal), getSignal }
}
