/** A signal to read again. The current snapshot is available independently of delivery. */
export type SnapshotReader<Value, Stop extends () => void = () => void> = {
  readonly getSnapshot: () => Value
  /** Forward every signal without a payload. Return the original cleanup handle. */
  readonly subscribe: (notify: () => void) => Stop
}

export type ReaderOptions<Input, Output, Stop extends () => void = () => void> = SnapshotReader<Input, Stop> & {
  readonly select: (input: NoInfer<Input>) => Output
}

// Keep the cached selection outside the lifetime of a detached subscribe method.
type Selection<Input, Output> =
  | { input: Input; ok: true; value: Output }
  | { input: Input; ok: false; value: unknown }

const relay = (notify: () => void) => () => notify()

function signals<Stop extends () => void>(subscribe: SnapshotReader<unknown, Stop>['subscribe']) {
  return (notify: () => void) => {
    if (typeof notify !== 'function') throw new TypeError('Expected a listener')
    return subscribe(relay(notify))
  }
}

/** Keep one projection per reader. Source notifications never execute the selector. */
export function createSnapshotReader<Input, Output, Stop extends () => void = () => void>({
  getSnapshot, subscribe, select,
}: ReaderOptions<Input, Output, Stop>): SnapshotReader<Output, Stop> {
  let last: Selection<Input, Output> | undefined
  return {
    getSnapshot() {
      const input = getSnapshot()
      if (!last || !Object.is(last.input, input)) {
        try {
          last = { input, ok: true, value: select(input) }
        } catch (error) {
          last = { input, ok: false, value: error }
        }
      }
      if (last.ok) return last.value
      throw last.value
    },
    subscribe: signals(subscribe),
  }
}
