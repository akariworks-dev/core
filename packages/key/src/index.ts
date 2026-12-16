/** A tuple of data values, checked recursively at runtime. */
export type Key = readonly unknown[]

export type CapturedKey<Parts extends Key = Key> = {
  readonly id: string
  /** Reconstruct a fresh copy from the original identity. */
  readonly getKey: () => Parts
}

/** Match a canonical ID returned by hashKey. */
export type KeyMatcher = (id: string) => boolean

function encode(value: unknown, ancestors: object[] | Set<object>, output: string[]): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    output.push(JSON.stringify(value))
    return
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    output.push(Object.is(value, -0) ? '-0' : String(value))
    return
  }
  if (typeof value !== 'object') throw new TypeError('Unsupported key value')
  const array = Array.isArray(value)
  const prototype = Object.getPrototypeOf(value)
  const plain = array ? prototype === Array.prototype : prototype === Object.prototype || prototype === null
  if (!plain) throw new TypeError('Expected a plain array or record')
  // Bound linear search on deep paths.
  if (Array.isArray(ancestors) && ancestors.length === 32) ancestors = new Set(ancestors)
  if (Array.isArray(ancestors)) {
    if (ancestors.includes(value)) throw new TypeError('Cyclic key')
    ancestors.push(value)
  } else {
    if (ancestors.has(value)) throw new TypeError('Cyclic key')
    ancestors.add(value)
  }
  const keys = Reflect.ownKeys(value)
  if (array) {
    // Extra fields follow length.
    if (keys.pop() !== 'length' || keys.length !== value.length) {
      throw new TypeError('Expected a dense key array without extra fields')
    }
  } else {
    if (keys.some(key => typeof key !== 'string')) throw new TypeError('Unexpected key fields')
    keys.sort()
  }
  output.push(array ? '[' : '{')
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    if (i) output.push(',')
    if (!array) output.push(JSON.stringify(key), ':')
    // Reject getters without reading them.
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Expected a data field')
    encode(descriptor.value, ancestors, output)
  }
  if (Array.isArray(ancestors)) ancestors.pop()
  else ancestors.delete(value)
  output.push(array ? ']' : '}')
}

function tokens(key: Key) {
  if (!Array.isArray(key)) throw new TypeError('Expected a key array')
  const output: string[] = []
  encode(key, [], output)
  return output
}

/** Stable, readable identity. Object field order is irrelevant, array order matters. */
export function hashKey(key: Key): string {
  return tokens(key).join('')
}

/** Retain the input shape without holding a reference to the caller's mutable values. */
export function captureKey<const Parts extends Key>(key: Parts): CapturedKey<Parts> {
  const id = hashKey(key)
  return { id, getKey: () => JSON.parse(id) as Parts }
}

/** Recover key parts only from a canonical hashKey result. */
export function parseKey(id: string): Key {
  if (typeof id !== 'string') throw new TypeError('Expected a key ID')
  let key: unknown
  try {
    key = JSON.parse(id)
  } catch (error) {
    throw new TypeError('Invalid key ID', { cause: error })
  }
  if (!Array.isArray(key) || hashKey(key) !== id) throw new TypeError('Expected a canonical key ID')
  return key
}

/** Match a prefix of whole key parts. Objects within a part must match exactly. */
export function matchesKey(key: Key, prefix: Key): boolean {
  const values = tokens(key)
  const start = tokens(prefix)
  // Skip the closing bracket.
  for (let i = 0; i < start.length - 1; i++) {
    if (start[i] !== values[i]) return false
  }
  return true
}

/** Validate a prefix once for scanning a collection of already encoded keys. */
export function createKeyMatcher(prefix: Key): KeyMatcher {
  const exact = hashKey(prefix)
  if (exact === '[]') return () => true
  // Distinguish [1] from [10].
  const start = exact.slice(0, -1) + ','
  return id => id === exact || id.startsWith(start)
}
