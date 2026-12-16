import assert from 'node:assert/strict'
import { captureKey, createKeyMatcher, hashKey, matchesKey, parseKey } from '@akariworks/key'

const prefix = ['products', { page: 1, limit: 20 }]
const captured = captureKey([...prefix, -0])
assert.equal(captured.id, '["products",{"limit":20,"page":1},-0]')
assert.deepEqual(parseKey(captured.id), captured.getKey())
assert.ok(matchesKey(captured.getKey(), prefix))
assert.ok(createKeyMatcher(prefix)(captured.id))
assert.notEqual(hashKey([...prefix, 0]), captured.id)
assert.throws(() => parseKey('[1.0]'), TypeError)
