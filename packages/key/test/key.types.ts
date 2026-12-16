import { captureKey, createKeyMatcher, hashKey, matchesKey, parseKey, type Key, type KeyMatcher } from '../src/index.js'

interface Page { page: number }
const page: Page = { page: 1 }
const key = ['products', page] as const satisfies Key
const id: string = hashKey(key)
const restored: Key = parseKey(id)
// @ts-expect-error Parsing accepts canonical strings.
parseKey(restored)
// @ts-expect-error A parsed key part needs domain validation.
const name: string = parseKey(id)[0]
const captured = captureKey(['products', page])
const exact = captured.getKey()
const counts = new Map([[captured.id, 1], [captureKey(['stock', 1]).id, 2]])
counts.get(hashKey(['other']))
const scope: 'products' = exact[0]
exact[1].page.toFixed()
// @ts-expect-error The original key has two parts.
void exact[2]
// @ts-expect-error A reconstructed key still describes a page.
void exact[1].sku
declare const persisted: string
// @ts-expect-error Arbitrary stored text contains no proof of the original key shape.
void parseKey(persisted)[1].page
void scope
const matches: boolean = matchesKey(key, ['products'])
const match: KeyMatcher = createKeyMatcher(['products'])
match(id)
// @ts-expect-error The matcher scans string IDs, not raw arrays.
match(key)
// @ts-expect-error A key is a sequence of parts.
hashKey('products')
// @ts-expect-error A prefix is also a key.
matchesKey(key, page)
void [id, matches, name]

export const product = captureKey(['product', { id: 42, flags: ['sale'] }])
