import { createAbortableSingleFlight, type FlightContext } from
  '@akariworks/single-flight/abortable'

const load = createAbortableSingleFlight(async ({ key: id, shared: signal }: FlightContext<number>) => {
  const response = await fetch('/profiles/' + id, { signal })
  return response.text()
})
const view = new AbortController()
const closed = load.run(42, view.signal)
const open = load.run(42)
view.abort()
console.log(await Promise.allSettled([closed, open]))
