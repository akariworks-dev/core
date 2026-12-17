import { createBatcher } from '@akariworks/batch'

const views = createBatcher({ schedule: queueMicrotask })
let total = 0
const render = () => console.log(total)
const listeners = new Set<() => void>()
const stop = views.subscribe(notify => {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}, render)

total = 15
for (const notify of listeners) notify()
if (stop.cancelPending()) render() // 15
stop()
