export type SubscriptionOptions = {
  readonly onFirstSubscribe?: () => void
  readonly onLastUnsubscribe?: () => void
}

export type Subscription<Event> = {
  readonly subscribe: (listener: (event: Event) => void) => () => void
  readonly emit: (event: Event) => void
}

export type SnapshotOptions<Value> = SubscriptionOptions & { readonly getSnapshot: () => Value }
export type SnapshotSubscription<Value> = {
  readonly getSnapshot: () => Value
  readonly subscribe: Subscription<Value>['subscribe']
  /** Read the current snapshot once and deliver it synchronously. */
  readonly emit: () => void
}

// Spent handles must drop the source.
function removal<T>(entry: T, remove: ((entry: T) => void) | undefined) {
  return () => {
    const run = remove
    remove = undefined
    run?.(entry)
  }
}

/** Synchronous, ordered event delivery with independent registrations. */
export function createSubscription<Event>(options: SnapshotOptions<Event>): SnapshotSubscription<Event>
export function createSubscription<Event>(
  options?: SubscriptionOptions & { readonly getSnapshot?: never },
): Subscription<Event>
export function createSubscription<Event>({
  onFirstSubscribe, onLastUnsubscribe, getSnapshot,
}: SubscriptionOptions & { readonly getSnapshot?: () => Event } = {}): Subscription<Event> | SnapshotSubscription<Event> {
  if (getSnapshot !== undefined && typeof getSnapshot !== 'function') throw new TypeError('Expected a snapshot getter')
  type Entry = {
    listener: ((event: Event) => void) | undefined
    prev: Entry | undefined
    next: Entry | undefined
  }
  let head: Entry | undefined
  let tail: Entry | undefined
  let list: Entry[] | undefined
  let starting = false

  function remove(entry: Entry) {
    const { prev, next } = entry
    if (prev) prev.next = next
    else head = next
    if (next) next.prev = prev
    else tail = prev
    entry.listener = entry.prev = entry.next = undefined
    list = undefined
    if (!head) onLastUnsubscribe?.()
  }

  const events: Subscription<Event> = {
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Expected a listener')
      if (starting) throw new Error('Cannot subscribe during onFirstSubscribe')

      const entry: Entry = { listener, prev: tail, next: undefined }
      list = undefined
      if (tail) tail.next = entry
      else head = entry
      tail = entry
      if (head === entry && onFirstSubscribe != null) {
        starting = true
        try {
          onFirstSubscribe()
        } catch (error) {
          head = tail = undefined
          throw error
        } finally {
          starting = false
        }
      }

      return removal(entry, remove)
    },

    emit(event) {
      if (!head) return
      if (head === tail) {
        const { listener } = head
        listener?.(event)
        return
      }
      if (!list) {
        list = []
        for (let item: Entry | undefined = head; item; item = item.next) list.push(item)
      }
      let errors: unknown[] | undefined
      for (const { listener } of list) {
        try {
          listener?.(event)
        } catch (error) {
          (errors ??= []).push(error)
        }
      }
      if (errors) throw errors.length === 1 ? errors[0] : new AggregateError(errors, 'Subscription listeners failed')
    },
  }
  if (!getSnapshot) return events
  return { subscribe: events.subscribe, getSnapshot, emit: () => events.emit(getSnapshot()) }
}
