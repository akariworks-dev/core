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
// EventTarget passes only the event. Only the flight supplies a second argument.
type Calls<Value> = Set<(event: undefined, result: Outcome<Value>) => void>
type Flight<Value> = {
  readonly ctrl: AbortController
  detach: (() => void) | undefined
  work: Promise<Value> | undefined
  /** The first caller has no signal and owns cleanup until settlement. */
  readonly pinned: boolean
  /** Once a signal joins, route all later calls through this set to preserve order. */
  calls: Calls<Value> | undefined
}

function observe<Value>(work: Promise<Value>, end: ((result: Outcome<Value>) => void) | undefined) {
  void work.then(value => end?.({ value }), error => end?.({ error }))
  return () => { end = undefined }
}

/** Leave independently. Only the last cancellation interrupts the shared operation. */
export function createAbortableSingleFlight<Key, Result>(
  operation: (key: Key, signal: AbortSignal) => Result,
): BoundAbortableSingleFlight<Key, Awaited<Result>>
export function createAbortableSingleFlight<Key, Value>(): AbortableSingleFlight<Key, Value>
export function createAbortableSingleFlight<Key, Value>(
  load?: (key: Key, signal: AbortSignal) => Value | PromiseLike<Value>,
): AbortableSingleFlight<Key, Value> | BoundAbortableSingleFlight<Key, Value> {
  const pending = new Map<Key, Flight<Value>>()
  const getSignal = (key: Key) => pending.get(key)?.ctrl.signal

  function run(key: Key, start: Start<Value> | undefined, signal?: AbortSignal): Promise<Value> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    let job = pending.get(key)
    if (!job) {
      const ctrl = new AbortController()
      const work = Promise.resolve().then(() => {
        ctrl.signal.throwIfAborted()
        return load ? load(key, ctrl.signal) : start!(ctrl.signal)
      })
      job = { ctrl, work, pinned: !signal, calls: undefined, detach: undefined }
      pending.set(key, job)
      if (!signal) {
        const drop = () => pending.delete(key)
        void work.then(drop, drop)
      }
    }
    if (!signal && job.work) return job.work.then()
    const calls = job.calls ??= new Set()
    if (job.work) {
      job.detach = observe<Value>(job.work, result => {
        if (!job.pinned) pending.delete(key)
        calls.forEach(call => call(undefined, result))
        calls.clear()
      })
      job.work = undefined
    }
    return listen(key, job, calls, signal)
  }

  const listen = (key: Key, job: Flight<Value>, calls: Calls<Value>, input?: AbortSignal) =>
    new Promise<Value>((resolve, reject) => {
      const done = (_event: Event | undefined, result?: Outcome<Value>) => {
        if (!result && (!input?.aborted || !calls.delete(done))) return
        input?.removeEventListener('abort', done)
        if (result) return 'error' in result ? reject(result.error) : resolve(result.value)
        const reason = input!.reason
        reject(reason)
        if (!job.pinned && !calls.size) {
          pending.delete(key)
          job.detach!()
          job.ctrl.abort(reason)
        }
      }
      input?.addEventListener('abort', done)
      calls.add(done)
    })

  if (arguments.length > 1) throw new TypeError('Expected at most one operation')
  if (load !== undefined && typeof load !== 'function') throw new TypeError('Expected an operation')
  return load ? { run: (key: Key, signal?: AbortSignal) => run(key, undefined, signal), getSignal } : { run, getSignal }
}
