[![AKARI Works — Key, part of Core](https://raw.githubusercontent.com/akariworks-dev/core/main/assets/key.svg)](https://akariworks.dev/core/key/)

[AKARI Works Core](https://akariworks.dev/core/) · [Guide](https://akariworks.dev/core/key/) · [API reference](https://akariworks.dev/core/key/#api) · [Source](https://github.com/akariworks-dev/core/tree/main/packages/key) · [MIT](https://github.com/akariworks-dev/core/blob/main/LICENSE)

```sh
npm install @akariworks/key
```

Turn structured array keys into stable strings for maps, caches or deduplication in Node.js 24 and modern ES2022 browsers.

```ts
import { hashKey, matchesKey, parseKey } from '@akariworks/key'

const a = ['products', { page: 1, limit: 10 }] as const
const b = ['products', { limit: 10, page: 1 }]
console.log(hashKey(a) === hashKey(b)) // true
console.log(matchesKey(a, ['products'])) // true
const saved = JSON.stringify({ id: hashKey(['range', -0]) })
const restored = parseKey(JSON.parse(saved).id)
console.log(Object.is(restored[1], -0)) // true
```

- A `Key` is a readonly array. Use strings, booleans, null, finite numbers, dense arrays and plain records with enumerable own string data fields. Records may have a null prototype. Use current-realm values within normal recursion and string limits. Repeated references expand each time, so limit the size of the expanded key.
- Object keys sort by UTF-16 code unit. Array order, primitive types and the sign of zero matter. Repeated references compare by content. The ID is readable JSON. It exposes the original data. Include all identity inputs and scope caches by user.
- Key operations throw `TypeError` on unsupported input, including cycles, dates, holes, extra array fields, accessors, symbols, hidden fields, undefined values and non-finite numbers. No custom serialization hooks run. Proxies are outside this contract.
- `parseKey(id)` returns a new key with the same identity. It checks that encoding the result reproduces the exact input. Malformed JSON, duplicate fields, alternate spellings and noncanonical field order throw `TypeError`. Store the ID string intact. Compatible releases preserve the exact ID of every supported input. Parsing and re-serializing it with ordinary JSON can reorder numeric field names or turn `-0` into `0`. Object prototypes and shared references can change. Validate the meaning and scope of untrusted keys separately.
- `matchesKey(key, prefix)` validates both inputs and compares whole parts. An empty prefix matches every valid key. A subset of a record does not match that record.
- `createKeyMatcher(prefix)` captures a validated prefix once. Use its predicate on canonical IDs. Use `matchesKey` for raw inputs.

## Scanning stored IDs

```ts
import { createKeyMatcher, hashKey, parseKey } from '@akariworks/key'

const ids = [hashKey(['product', 1]), hashKey(['product', 10])]
const saved = JSON.stringify(ids)
const stored: string[] = JSON.parse(saved)
for (const id of stored) parseKey(id)
const hits = stored.filter(createKeyMatcher(['product', 1]))
console.log(hits) // ['["product",1]']
```

A matcher assumes valid IDs. For example, an empty prefix accepts every string. Validate external data before indexing. Keep formats in separate namespaces and record the schema version outside the ID.

## Keeping the original type

```ts
import { captureKey } from '@akariworks/key'

const filters = { page: 1 }
const request = captureKey(['products', filters])
filters.page = 3
const [scope, params] = request.getKey()
console.log(scope, params.page.toFixed()) // products 1
```

`captureKey` infers the tuple and returns a `CapturedKey` with a plain string `id`. Each `getKey()` reconstructs a fresh copy from that ID, including nested data. For arbitrary text from storage, `parseKey(id)` checks the encoding and returns a `Key` whose individual parts still need validation.
