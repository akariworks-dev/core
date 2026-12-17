export type Queue<Fields = unknown, Checkpoint extends Promise<void> = Promise<void>> = {
  /** Run after all earlier submissions have settled. */
  readonly enqueue: <Result>(operation: () => Result) => Promise<Awaited<Result>> & Fields
  /** Wait for work submitted up to this call, regardless of outcome. */
  readonly drain: () => Checkpoint
}

export type KeyedQueue<Key, Fields = unknown, Checkpoint extends Promise<void> = Promise<void>> = {
  /** True while an operation is waiting or running for this key. */
  readonly hasPending: (key: Key) => boolean
  readonly enqueue: <Result>(key: Key, operation: () => Result) => Promise<Awaited<Result>> & Fields
  readonly drain: (key: Key) => Checkpoint
}

/** Run one operation at a time in submission order. */
export function createQueue(): Queue {
  return bindQueue(createKeyedQueue<void>(), undefined)
}

// Inference can include Promise<unknown> from the owner's generic method.
// Copying its then signature would erase the value inside Promise.all.
type SubmissionFields<Handle> = keyof Handle extends keyof Promise<unknown> ? unknown : {
  [K in keyof Handle as K extends keyof Promise<unknown> ? never : K]: Handle[K]
}

/** Forward submissions and checkpoints to the supplied owner for one key. */
export function bindQueue<const Key, Handle, Checkpoint extends Promise<void>>(
  owner: Pick<KeyedQueue<Key, Handle, Checkpoint>, 'enqueue' | 'drain'>, key: Key,
): Queue<SubmissionFields<Handle>, Checkpoint>
// A key-specific overload may have different fields from the owner's last overload.
export function bindQueue<const Key>(
  owner: Pick<KeyedQueue<NoInfer<Key>>, 'enqueue' | 'drain'>, key: Key,
): Queue
export function bindQueue<Key>(
  owner: Pick<KeyedQueue<Key>, 'enqueue' | 'drain'>, key: Key,
): Queue {
  return {
    enqueue: operation => owner.enqueue(key, operation),
    drain: () => owner.drain(key),
  }
}

// Keep the operation out of the release closure while a slow result is pending.
function start<Result>(previous: Promise<void>, operation: () => Result) {
  // Return directly so a synchronous value gets just one thenable check.
  return previous.then(() => operation()) as Promise<Awaited<Result>>
}

/** Serialize operations for the same key while unrelated keys can progress independently. */
export function createKeyedQueue<Key>(): KeyedQueue<Key> {
  const tails = new Map<Key, Promise<void>>()

  function drain(key: Key) {
    // A caller can instrument its checkpoint without changing how successors start.
    return tails.get(key)?.then() ?? Promise.resolve()
  }

  function enqueue<Result>(key: Key, operation: () => Result) {
    const result = start(tails.get(key) ?? Promise.resolve(), operation)
    const tail = result.then(release, release)
    tails.set(key, tail)
    return result

    function release() {
      // An older completion must never remove a newer submission.
      if (tails.get(key) === tail) tails.delete(key)
    }
  }

  return {
    hasPending: key => tails.has(key),
    enqueue,
    drain,
  }
}
