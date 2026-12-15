import { createKeyedQueue } from '@akariworks/queue'

const wait = (ms: number) =>
  new Promise<void>(done => setTimeout(done, ms))
const writes = createKeyedQueue<string>()
const saved: string[] = []
function save(file: string, rev: number, ms: number) {
  return writes.enqueue(file, async () => {
    await wait(ms)
    saved.push(file + ' v' + rev)
  })
}

await Promise.all([
  save('Note', 1, 200),
  save('Note', 2, 100),
  save('Plan', 1, 100),
])
console.log(saved.join(' → '))
// Plan v1 → Note v1 → Note v2
