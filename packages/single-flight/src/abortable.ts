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
type Flight<Value> = {
  readonly controller: AbortController
  readonly detach: () => void
  readonly listeners: Set<(outcome: Outcome<Value>) => void>
}

// Work may outlive the flight.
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
  operation?: (key: Key, signal: AbortSignal) => Value | PromiseLike<Value>,
) {
  const pending = new Map<Key, Flight<Value>>()
  const getSignal = (key: Key) => pending.get(key)?.controller.signal

  function begin(key: Key, start: Start<Value>): Flight<Value> {
    const controller = new AbortController()
    const work = Promise.resolve().then(() => {
      const { signal } = controller
      signal.throwIfAborted()
      return start(signal)
    })
    const flight: Flight<Value> = { controller, listeners: new Set(), detach: observe<Value>(work, finish) }
    pending.set(key, flight)

    function finish(outcome: Outcome<Value>) {
      if (pending.get(key) !== flight) return
      pending.delete(key)
      for (const listener of flight.listeners) listener(outcome)
      flight.listeners.clear()
    }

    return flight
  }

  function run(key: Key, start: Start<Value>, signal?: AbortSignal): Promise<Value> {
    return new Promise((resolve, reject) => {
      signal?.throwIfAborted()
      const flight = pending.get(key) ?? begin(key, start)
      function complete(outcome: Outcome<Value>) {
        signal?.removeEventListener('abort', leave)
        if ('error' in outcome) reject(outcome.error)
        else resolve(outcome.value)
      }
      function leave() {
        if (!signal?.aborted || !flight.listeners.delete(complete)) return
        signal.removeEventListener('abort', leave)
        const reason = signal.reason
        reject(reason)
        if (flight.listeners.size === 0) {
          // Abort handlers can re-enter.
          pending.delete(key)
          flight.detach()
          flight.controller.abort(reason)
        }
      }
      signal?.addEventListener('abort', leave)
      flight.listeners.add(complete)
    })
  }

  if (arguments.length > 1) throw new TypeError('Expected at most one operation')
  if (operation === undefined) return { run, getSignal }
  if (typeof operation !== 'function') throw new TypeError('Expected an operation')
  return {
    run: (key: Key, signal?: AbortSignal) => run(key, shared => operation(key, shared), signal),
    getSignal,
  }
}
