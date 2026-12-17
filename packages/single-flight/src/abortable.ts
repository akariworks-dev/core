export type FlightContext<Key> = {
  /** The key from the first accepted call. */
  readonly key: Key
  /** Interrupted only when the last caller leaves before settlement. Reusing this signal on its own flight rejects with TypeError. */
  readonly shared: AbortSignal
}
type Start<Key, Value> = (context: FlightContext<Key>) => Value | PromiseLike<Value>

export type { Joined }

// Keep then off object spreads and share one method across all callers.
class Joined<Value> implements PromiseLike<Value> {
  /** Await this caller's outcome, including its own cancellation. */
  readonly result: Promise<Value>
  /** The original transport signal. Undefined if the input was already aborted or was this flight’s own signal. */
  readonly shared: AbortSignal | undefined

  constructor(result: Promise<Value>, shared: AbortSignal | undefined) {
    this.result = result
    this.shared = shared
  }

  then<A = Value, B = never>(
    this: Joined<Value>,
    fulfilled?: ((value: Value) => A | PromiseLike<A>) | null,
    rejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ) {
    return this.result.then(fulfilled, rejected)
  }
}

export type BoundAbortableSingleFlight<Key, Value> = {
  /** Wait for the bound operation with an independent promise. The last cancellation aborts the transport. */
  readonly run: (key: Key, signal?: AbortSignal) => Promise<Value>
  /** Start or join work and capture the transport signal immediately. Await directly for the value or forward result as a plain promise. */
  readonly join: (key: Key, signal?: AbortSignal) => Joined<Value>
}

export type AbortableSingleFlight<Key, Result> = {
  /** Return an independent promise. Only the first start function runs for a pending key. */
  readonly run: (key: Key, start: Start<Key, Result>, signal?: AbortSignal) => Promise<Awaited<Result>>
  /** Start or join work and capture the transport signal immediately. Await directly for the value or forward result as a plain promise. */
  readonly join: (key: Key, start: Start<Key, Result>, signal?: AbortSignal) => Joined<Awaited<Result>>
}

type Outcome<Value> = { value: Value } | { error: unknown }
// EventTarget passes only the event. Only the flight supplies a second argument.
type Call<Value> = (event: undefined, result: Outcome<Value>) => void
type Flight<Value> = {
  readonly ctrl: AbortController
  detach?: () => void
  work: Promise<Value> | undefined
  /** The first caller has no signal and owns cleanup until settlement. */
  readonly pinned: boolean
  /** Keep the first observer in place. Later observers always append in order. */
  first?: Call<Value> | undefined
  rest?: Set<Call<Value>>
}

function observe<Value>(work: Promise<Value>, end: ((result: Outcome<Value>) => void) | undefined) {
  void work.then(value => end?.({ value }), error => end?.({ error }))
  return () => { end = undefined }
}

/** Bind one operation and infer its key and awaited result. */
export function createAbortableSingleFlight<Key, Result>(start: (context: FlightContext<Key>) => Result): BoundAbortableSingleFlight<Key, Awaited<Result>>
/** Choose a common result type when callers provide different operations. */
export function createAbortableSingleFlight<Key, Result>(): AbortableSingleFlight<Key, Result>
export function createAbortableSingleFlight<Key, Value>(start?: Start<Key, Value>): AbortableSingleFlight<Key, Value> | BoundAbortableSingleFlight<Key, Value> {
  if (arguments.length && (arguments.length !== 1 || typeof start !== 'function')) {
    throw new TypeError('Expected a function or no arguments')
  }
  const flights = registry<Key, Value>()
  if (!start) return flights
  const { run, join } = flights
  return {
    run: (key: Key, signal?: AbortSignal) => run(key, start, signal),
    join: (key: Key, signal?: AbortSignal) => join(key, start, signal),
  }
}

function registry<Key, Result>(): AbortableSingleFlight<Key, Result> {
  // Promise.then types one level of adoption. Native resolution flattens every level before delivery.
  type Value = Awaited<Result>
  const jobs = new Map<Key, Flight<Value>>()

  function admit(key: Key, start: Start<Key, Result>, signal?: AbortSignal) {
    if (signal?.aborted) return
    const job = jobs.get(key)
    if (!job) return begin(key, start, !signal)
    // Its own transport cannot leave until the last caller leaves.
    if (signal && signal === job.ctrl.signal) return
    return job
  }

  function begin(key: Key, start: Start<Key, Result>, pinned: boolean): Flight<Value> {
    const ctrl = new AbortController()
    const work = Promise.resolve().then(() => {
      ctrl.signal.throwIfAborted()
      return start({ shared: ctrl.signal, key })
    }) as Promise<Value>
    const job = { ctrl, work, pinned }
    jobs.set(key, job)
    if (pinned) {
      // Release needs only the map and key. A closure here can retain the loader until settlement.
      const drop = jobs.delete.bind(jobs, key)
      void work.then(drop, drop)
    }
    return job
  }

  function wait(key: Key, job: Flight<Value> | undefined, signal?: AbortSignal): Promise<Value> {
    if (!job) return Promise.reject(signal?.aborted ? signal.reason : new TypeError('Flight cannot join itself'))
    if (!signal && job.work) return job.work.then()
    if (job.work) route(key, job, job.work)
    const rest = job.first ? job.rest ??= new Set() : job.rest
    return listen(key, job, rest, signal)
  }

  function route(key: Key, job: Flight<Value>, work: Promise<Value>) {
    job.detach = observe<Value>(work, result => {
      if (!job.pinned) jobs.delete(key)
      job.first?.(undefined, result)
      job.rest?.forEach(call => call(undefined, result))
      job.first = undefined
      job.rest?.clear()
    })
    job.work = undefined
  }

  const listen = (key: Key, job: Flight<Value>, rest: Set<Call<Value>> | undefined, input?: AbortSignal) =>
    new Promise<Value>((resolve, reject) => {
      const done = (_event: Event | undefined, result?: Outcome<Value>) => {
        if (!result) {
          if (!input?.aborted) return
          if (job.first === done) job.first = undefined
          else if (!rest?.delete(done)) return
        }
        input?.removeEventListener('abort', done)
        if (result) return 'error' in result ? reject(result.error) : resolve(result.value)
        const reason = input!.reason
        reject(reason)
        if (!job.pinned && !job.first && !job.rest?.size) {
          jobs.delete(key)
          job.detach!()
          job.ctrl.abort(reason)
        }
      }
      input?.addEventListener('abort', done)
      if (rest) rest.add(done)
      else job.first = done
    })

  const run = (key: Key, start: Start<Key, Result>, signal?: AbortSignal) =>
    wait(key, admit(key, start, signal), signal)

  function join(key: Key, start: Start<Key, Result>, signal?: AbortSignal) {
    const job = admit(key, start, signal)
    return new Joined(wait(key, job, signal), job?.ctrl.signal)
  }
  return { run, join }
}
