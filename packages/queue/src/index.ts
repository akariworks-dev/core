export type Queue = {
  /** Run after all earlier submissions have settled. */
  readonly enqueue: <Result>(operation: () => Result) => Promise<Awaited<Result>>
  /** Wait for work submitted up to this call, regardless of outcome. */
  readonly drain: () => Promise<void>
}

export type KeyedQueue<Key> = {
  /** True while an operation is waiting or running for this key. */
  readonly hasPending: (key: Key) => boolean
  readonly enqueue: <Result>(key: Key, operation: () => Result) => Promise<Awaited<Result>>
  readonly drain: (key: Key) => Promise<void>
}

/** Run one operation at a time in submission order. */
export function createQueue(): Queue {
  const queue = createKeyedQueue<void>()
  return {
    enqueue: operation => queue.enqueue(undefined, operation),
    drain: () => queue.drain(),
  }
}

/** Serialize operations for the same key while unrelated keys can progress independently. */
export function createKeyedQueue<Key>(): KeyedQueue<Key> {
  const tails = new Map<Key, Promise<void>>()

  function drain(key: Key) {
    return tails.get(key) ?? Promise.resolve()
  }

  return {
    hasPending: key => tails.has(key),
    enqueue<Result>(key: Key, operation: () => Result) {
      // Install the new tail before user code can submit more work.
      // then adopts the result recursively. A second resolve would read a value's then twice.
      const result = drain(key).then(() => operation()) as Promise<Awaited<Result>>
      const tail = result.then(release, release)
      tails.set(key, tail)
      return result

      function release() {
        // An older completion must never remove a newer submission.
        if (tails.get(key) === tail) tails.delete(key)
      }
    },
    drain,
  }
}
