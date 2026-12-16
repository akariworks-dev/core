import { captureKey, createKeyMatcher, hashKey } from '@akariworks/key'

const filters = { page: 1 }
const request = captureKey(['products', filters])
const cache = new Map([[request.id, 'first page'], [hashKey(['orders', 1]), 'orders']])
filters.page++
const product = createKeyMatcher(['products'])
for (const id of cache.keys()) {
  if (product(id)) cache.delete(id)
}
console.log(request.getKey()[1].page, cache.size) // 1 1
