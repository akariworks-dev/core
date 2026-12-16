import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { captureKey, createKeyMatcher } from '@akariworks/key'

function sample(page) {
  const parts = ['products', { page, tags: ['sale'] }]
  return {
    saved: captureKey(parts),
    match: createKeyMatcher(parts),
    refs: [parts, parts[1], parts[1].tags].map(value => new WeakRef(value)),
  }
}

const samples = Array.from({ length: 100 }, (_, i) => sample(i))
for (let i = 0; i < 5; i++) {
  await setImmediate()
  global.gc()
}
for (const [page, { saved, match, refs }] of samples.entries()) {
  for (const ref of refs) assert.equal(ref.deref(), undefined)
  assert.ok(match(saved.id))
  assert.equal(saved.getKey()[1].page, page)
}
