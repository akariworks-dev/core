import { createKeyedQueue } from '@akariworks/queue'

const writes = createKeyedQueue<string>()
const drafts = new Map<string, string>()
function save(id: string, text: string) {
  return writes.enqueue(id, () => drafts.set(id, text))
}

await Promise.all([save('note', 'first'), save('note', 'final'), save('plan', 'draft')])
console.log(drafts.get('note')) // final
