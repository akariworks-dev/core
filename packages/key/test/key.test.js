import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { captureKey, createKeyMatcher, hashKey, matchesKey, parseKey } from '@akariworks/key'

test('a captured key reconstructs independent copies of its original input', () => {
  const source = ['page', { id: -0, filters: ['popular'], ['__proto__']: 'safe' }]
  const { id, getKey } = captureKey(source)
  assert.equal(id, hashKey(source))
  source[1].id = 3
  const copy = getKey()
  copy[1].filters.push('new')
  assert.deepEqual(getKey(), ['page', { id: -0, filters: ['popular'], ['__proto__']: 'safe' }])
  assert.equal(hashKey(getKey()), id)
  assert.throws(() => captureKey(['bad', undefined]), TypeError)
})

test('object order is irrelevant at every level, including null prototypes and special names', () => {
  const filters = Object.assign(Object.create(null), { z: [{ b: 2, a: 1 }], ['__proto__']: 3 })
  const a = Object.freeze(['rows', filters])
  const b = ['rows', { ['__proto__']: 3, z: [{ a: 1, b: 2 }] }]
  assert.equal(hashKey(a), hashKey(b))
  assert.equal(hashKey(a), '["rows",{"__proto__":3,"z":[{"a":1,"b":2}]}]')
  assert.deepEqual(Object.keys(filters), ['z', '__proto__'])
})

test('parts preserve boundaries, primitive types, signed zero and order', () => {
  const keys = [[], [''], [null], ['null'], [0], [-0], [false], ['0'], [1, 2], [2, 1],
    ['a","b'], ['a', 'b'], [{}], [[]], [[1]], [{ 0: 1 }]]
  assert.equal(new Set(keys.map(hashKey)).size, keys.length)
})

test('key IDs preserve signed zero and special fields across a JSON storage boundary', () => {
  const key = [-0, { ['__proto__']: { nested: -0 }, '"': '\u0000' }, [0, -0]]
  const saved = JSON.stringify({ id: hashKey(key) })
  const { id } = JSON.parse(saved)
  const restored = parseKey(id)
  assert.deepEqual(restored, key)
  assert.notEqual(restored, parseKey(id))
  assert.equal(Object.getPrototypeOf(restored[1]), Object.prototype)
})

test('parseKey rejects malformed or noncanonical text without coercion', () => {
  for (const id of ['', '[', '{}', 'null', 'true', '1', '[] ', '[ 1]', '[1.0]', '[1e400]',
    '[9007199254740993]', '[{"a":1,"a":2}]', '[{"b":2,"a":1}]',
    { toString() { return assert.fail() } }]) {
    assert.throws(() => parseKey(id), TypeError)
  }
})

test('a prefix matches whole parts only', () => {
  const key = ['products', { page: 1, size: 2 }, 'stock']
  assert.ok(matchesKey(key, []))
  assert.ok(matchesKey(key, ['products']))
  assert.ok(matchesKey(key, ['products', { size: 2, page: 1 }]))
  assert.ok(matchesKey(key, key))
  assert.ok(!matchesKey(key, ['product']))
  assert.ok(!matchesKey(key, ['products', { page: 1 }]))
  assert.ok(!matchesKey(['products'], key))
  assert.ok(!matchesKey([10], [1]))
})

test('a reusable matcher preserves boundaries and captures the prefix by value', () => {
  const keys = [[], [1], [1, 0], [10], [-0], [0], [''], ['a","b'], ['a', 'b'],
    [['a', 'b']], ['a', ',]'], [{ page: 1 }], [{ page: 1, total: 3 }]]
  for (const prefix of keys) {
    const matches = createKeyMatcher(prefix)
    for (const key of keys) assert.equal(matches(hashKey(key)), matchesKey(key, prefix))
  }
  const prefix = [{ page: 1 }]
  const matches = createKeyMatcher(prefix)
  prefix[0].page = 2
  assert.ok(matches(hashKey([{ page: 1 }, 'stock'])))
  assert.equal(matches(hashKey(prefix)), false)
  assert.throws(() => createKeyMatcher([undefined]), TypeError)
})

test('unsafe values fail before any key is returned, without invoking user code', () => {
  const cyclic = {}
  cyclic.self = cyclic
  const array = []
  array.push(array)
  const shared = { x: 1 }
  assert.equal(hashKey([shared, shared]), hashKey([{ x: 1 }, { x: 1 }]))
  for (const invalid of [undefined, Symbol(), 1n, NaN, Infinity, -Infinity, () => {},
    new Date(), new Map(), new Set(), cyclic, array, new Array(1),
    Object.assign([], { x: true }), { [Symbol()]: 1 }, Object.defineProperty({}, 'hidden', { value: 1 }),
    { a: undefined }, { get x() { return assert.fail() } }, { toJSON() { return assert.fail() } },
    Object.defineProperty([], 0, { enumerable: true, get() { return assert.fail() } })]) {
    assert.throws(() => hashKey([invalid]), TypeError)
    assert.throws(() => matchesKey(['a', invalid], []), TypeError)
    assert.throws(() => matchesKey([], [invalid]), TypeError)
  }
  assert.throws(() => hashKey('a'), TypeError)
})

test('canonical identities round-trip generated data and match generated prefixes', () => {
  fc.assert(fc.property(fc.array(fc.jsonValue()), fc.jsonValue(), (parts, tail) => {
    const key = [...parts, tail]
    const parsed = parseKey(hashKey(key))
    assert.equal(hashKey(parsed), hashKey(key))
    assert.ok(matchesKey(parsed, parts))
    assert.ok(!matchesKey(parts, parsed))
    for (const prefix of [parts, key, [tail], [parts]]) {
      assert.equal(createKeyMatcher(prefix)(hashKey(parsed)), matchesKey(parsed, prefix))
    }
  }))
})

test('stored IDs keep numeric spellings, string escaping and UTF-16 field order', () => {
  // Literal fixtures catch incompatible changes even if the encoder and decoder change together.
  const fixtures = [
    [[-0, 0, Number.MIN_VALUE, 1e-7, 1e-6, 1e21], '[-0,0,5e-324,1e-7,0.000001,1e+21]'],
    [[{ 2: 'b', 10: 'a', '\ue000': 1, '😀': 2 }], '[{"10":"a","2":"b","😀":2,"\ue000":1}]'],
    [['a","b', '\n', '\ud800'], String.raw`["a\",\"b","\n","\ud800"]`],
  ]
  for (const [parts, id] of fixtures) {
    assert.equal(hashKey(parts), id)
    assert.deepEqual(parseKey(id), parts)
    assert.ok(createKeyMatcher(parts.slice(0, 1))(id))
  }
})

test('inherited descriptor fields cannot turn an accessor into key data', () => {
  const record = { get page() { return assert.fail() } }
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'value')
  try {
    Object.defineProperty(Object.prototype, 'value', { configurable: true, value: 42, writable: true })
    assert.throws(() => hashKey([record]), TypeError)
  } finally {
    if (previous) Object.defineProperty(Object.prototype, 'value', previous)
    else delete Object.prototype.value
  }
})

test('mixed cycles fail while sibling references serialize as independent values', () => {
  const shared = { labels: ['a', 'b'] }
  const key = [shared, { shared }, [shared]]
  const { getKey } = captureKey(key)
  const copy = getKey()
  copy[0].labels.pop()
  assert.deepEqual(copy[1].shared.labels, ['a', 'b'])
  assert.deepEqual(copy[2][0].labels, ['a', 'b'])
  assert.deepEqual(getKey(), key)
  shared.labels.push(key)
  assert.throws(() => hashKey(key), TypeError)
  assert.throws(() => matchesKey(key, []), TypeError)
})

test('deep keys expand siblings and reject cycles back to shallow and deep ancestors', () => {
  for (const depth of [31, 32, 33, 64]) {
    const shared = { id: 1 }
    const leaf = [shared, shared]
    let key = leaf
    for (let i = 0; i < depth; i++) key = [key]
    assert.equal(hashKey(key), JSON.stringify(key))
    for (const target of [key, leaf]) {
      leaf.push(target)
      assert.throws(() => hashKey(key), TypeError)
      assert.throws(() => matchesKey(key, []), TypeError)
      leaf.pop()
    }
  }
})

test('one-pass enumeration rejects hidden indices, symbols and accessors without reading them', () => {
  let reads = 0
  const get = () => { reads++; return 0 }
  const hidden = Object.defineProperty([1], '0', { enumerable: false })
  const record = Object.defineProperty({ z: 1 }, 'a', { get, enumerable: true })
  const inputs = [hidden, record, { [Symbol()]: 0 }, Object.assign([1], { [Symbol()]: 0 })]
  for (const input of inputs) {
    assert.throws(() => hashKey([input]), TypeError)
    assert.throws(() => matchesKey([], [input]), TypeError)
  }
  assert.equal(reads, 0)
})

test('named fields cannot fill holes even when own key counts match', () => {
  for (const name of ['01', '-0', '4294967295', 'x', Symbol('index')]) {
    const sparse = new Array(2)
    sparse[1] = 'last'
    Object.defineProperty(sparse, name, { value: 'extra', enumerable: true })
    assert.equal(Reflect.ownKeys(sparse).length, sparse.length + 1)
    assert.throws(() => hashKey(sparse), TypeError)
    assert.throws(() => captureKey([sparse]), TypeError)
  }
})

test('stored IDs reject alternate escapes and retain distinct Unicode sequences', () => {
  const composed = ['café']
  const decomposed = ['cafe\u0301']
  assert.notEqual(hashKey(composed), hashKey(decomposed))
  assert.equal(createKeyMatcher(composed)(hashKey(decomposed)), false)
  for (const id of [
    String.raw`["caf\u00e9"]`, String.raw`["\/"]`, String.raw`[{"a":1,"\u0061":2}]`,
    '[-0.0]', '[1e+0]', '[{"2":1,"10":2}]',
  ]) assert.throws(() => parseKey(id), TypeError)
})

test('restoring a cache preserves membership across key capture and prefix scans', () => {
  const filter = { page: 1, tags: ['sale'] }
  const prefix = ['products', filter]
  const match = createKeyMatcher(prefix)
  const captured = captureKey([...prefix, -0])
  filter.tags.push('new')
  const ids = [
    captured.id,
    hashKey(['products', { tags: ['sale'], page: 1 }, 0]),
    hashKey(['products', { page: 1 }]),
    hashKey(prefix),
    hashKey(['products', { page: 1, tags: ['sale'] }, -0, 'stock']),
  ]
  const restored = JSON.parse(JSON.stringify(ids)).map(id => hashKey(parseKey(id)))
  assert.equal(new Set(restored).size, ids.length)
  assert.deepEqual(restored.filter(match), [ids[0], ids[1], ids[4]])
  assert.equal(restored.filter(createKeyMatcher(captured.getKey())).length, 2)
})
