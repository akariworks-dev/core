type Notification = () => void
type Synchronous<Result> = [Extract<Result, PromiseLike<unknown>>] extends [never] ? unknown : never

export type BatchOptions<ScheduleResult = void> = {
  /** Register synchronously. Invoke the flush once, immediately or later. Throw if registration fails. */
  readonly schedule?: (flush: Notification) => ScheduleResult & Synchronous<ScheduleResult>
}

export type BatchUnsubscribe = {
  /** Detach once and report whether a notification was discarded. */
  (): boolean
  /** Discard this registration's pending signal. Return true if one was removed. Stay subscribed. */
  readonly cancelPending: () => boolean
}

export type Batcher = {
  /** Group synchronous changes until the outer call exits. Returning a promise ends the group immediately. */
  readonly batch: <Result>(work: () => Result) => Result
  /** Queue a synchronous callback once while pending. Repeating it keeps its original position. */
  readonly schedule: (notify: Notification) => void
  /** Give each registration its own queue position. Register and clean up synchronously. */
  readonly subscribe: <Result>(
    register: ((notify: Notification) => () => Result) & Synchronous<Result>,
    listener: Notification,
  ) => BatchUnsubscribe
}

function request(run: Notification | undefined) {
  return { deliver: () => run?.(), clear: () => { run = undefined } }
}

export function createBatcher<ScheduleResult = void>({ schedule }: BatchOptions<ScheduleResult> = {}): Batcher {
  const pending = new Set<Notification>()
  let depth = 0
  let hostJob: ReturnType<typeof request> | undefined

  function flush(first?: Notification) {
    hostJob?.clear()
    hostJob = undefined
    if (depth) return
    depth++
    let errors: unknown[] | undefined
    if (first) {
      try {
        first()
      } catch (error) {
        errors = [error]
      }
    }
    for (const notify of pending) {
      pending.delete(notify)
      try {
        notify()
      } catch (error) {
        (errors ??= []).push(error)
      }
    }
    depth--
    if (errors) throw errors.length === 1 ? errors[0] : new AggregateError(errors, 'Batch notifications failed')
  }

  function requestFlush() {
    if (depth || hostJob || !pending.size) return
    if (schedule === undefined) return flush()
    const job = request(flush)
    hostJob = job
    try {
      requireSynchronous(schedule(job.deliver), 'scheduling')
    } catch (error) {
      job.clear()
      if (hostJob === job) hostJob = undefined
      throw error
    }
  }

  function batch<Result>(work: () => Result): Result {
    depth++
    let result: Result
    try {
      result = work()
    } catch (error) {
      depth--
      try {
        requestFlush()
      } catch (deliveryError) {
        throw new AggregateError([error, deliveryError], 'Batch and delivery failed', { cause: deliveryError })
      }
      throw error
    }
    depth--
    try {
      requestFlush()
    } catch (error) {
      observeRejection(result)
      throw error
    }
    return result
  }

  function enqueue(notify: Notification) {
    if (typeof notify !== 'function') throw new TypeError('Expected a notification')
    if (depth || hostJob) return void pending.add(notify)
    if (schedule === undefined) return flush(notify)
    pending.add(notify)
    requestFlush()
  }

  const owner = { enqueue, pending }
  return { batch, schedule: enqueue, subscribe: (register, listener) => subscribe(owner, register, listener) }
}

function observeRejection(value: unknown) {
  try {
    // Skip ordinary timer handles without reading a then getter or throwing on every job.
    if (!value || typeof value !== 'object' || !('then' in value)) return false
    void Promise.prototype.then.call(value, undefined, () => {})
    return true
  } catch { return false }
}

function requireSynchronous(result: unknown, operation: string) {
  if (observeRejection(result)) throw new TypeError('Expected synchronous ' + operation)
}

type Owner = { enqueue: Batcher['schedule'], pending: Set<Notification> }

function subscribe(
  owner: Owner | undefined,
  register: (notify: Notification) => () => void,
  listener: Notification | undefined,
): BatchUnsubscribe {
  if (typeof listener !== 'function') throw new TypeError('Expected a listener')
  const deliver = () => listener?.()
  const cancelPending = () => owner?.pending.delete(deliver) ?? false
  function detach() {
    const missed = cancelPending()
    owner = undefined
    listener = undefined
    return missed
  }
  let stop: (() => unknown) | undefined
  try {
    const cleanup = register(() => owner?.enqueue(deliver))
    if (typeof cleanup !== 'function') {
      observeRejection(cleanup)
      throw new TypeError('Expected an unsubscribe function')
    }
    stop = cleanup
  } catch (error) {
    // Registration may signal.
    detach()
    throw error
  }
  function unsubscribe() {
    if (!stop) return false
    const release = stop
    stop = undefined
    const missed = detach()
    requireSynchronous(release(), 'cleanup')
    return missed
  }
  return Object.assign(unsubscribe, { cancelPending })
}
