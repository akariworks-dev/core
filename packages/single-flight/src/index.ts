export type SingleFlight<Key, Value> = {
  /** Join the pending promise for this key or start a new operation. */
  readonly run: (key: Key, operation: () => Value | PromiseLike<Value>) => Promise<Value>
}

type Arguments = [key?: unknown]

export type BoundSingleFlight<Args extends Arguments, Value> = {
  readonly run: (...args: Args) => Promise<Value>
}

// A context with no parameter lets TypeScript infer the key from an inline default.
export function createSingleFlight<Operation extends () => unknown>(
  operation: Operation & (Parameters<Operation> extends Arguments ? unknown : never),
): BoundSingleFlight<Parameters<Operation>, Awaited<ReturnType<Operation>>>
/** Infer the key and resolved value from a single operation. */
export function createSingleFlight<Args extends Arguments, Result>(
  operation: (...args: Args) => Result,
): BoundSingleFlight<Args, Awaited<Result>>
/** Choose one result type for all operations that can join the same flight. */
export function createSingleFlight<Key, Value>(): SingleFlight<Key, Value>
export function createSingleFlight<Args extends Arguments, Value>(
  operation?: (...args: Args) => Value | PromiseLike<Value>,
) {
  type Start = () => Value | PromiseLike<Value>
  const pending = new Map<Args[0], Promise<Value>>()

  function begin(key: Args[0], start: Start) {
    const result = execute(key, start)
    pending.set(key, result)
    return result
  }

  async function execute(key: Args[0], start: Start) {
    // Publish before re-entry.
    await undefined
    try {
      return await start()
    } finally {
      pending.delete(key)
    }
  }

  if (operation === undefined) {
    return { run: (key: Args[0], start: Start) => pending.get(key) ?? begin(key, start) }
  }
  if (typeof operation !== 'function') throw new TypeError('Expected an operation')
  return {
    run(...args: Args) {
      if (args.length > 1) return Promise.reject(new TypeError('Expected at most one key'))
      return pending.get(args[0]) ?? begin(args[0], () => operation(...args))
    },
  }
}
