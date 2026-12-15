import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const dir = resolve('packages/single-flight')
const read = file => readFileSync(file, 'utf8')
const manifest = JSON.parse(read(join(dir, 'package.json')))
assert.equal(manifest.name, '@akariworks/single-flight')
assert.equal(manifest.license, 'MIT')
assert.equal(read('LICENSE'), read(join(dir, 'LICENSE')))
assert.equal(manifest.version, JSON.parse(read(join(dir, 'package-lock.json'))).version)
assert.ok(read(join(dir, 'CHANGELOG.md')).includes('\n## ' + manifest.version + '\n'))
assert.equal(manifest.homepage, 'https://akariworks.dev/core/single-flight/')
for (const path of ['README.md', join(dir, 'README.md')]) assert.ok(read(path).includes(manifest.homepage))
for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) {
  assert.equal(manifest[field], undefined, 'Unexpected ' + field)
}

using temp = mkdtempDisposableSync(join(tmpdir(), 'single-flight-check-'))
const consumer = temp.path
function npm(cwd, ...args) {
  return execFileSync('npm', [...args, '--ignore-scripts', '--offline', '--no-audit', '--cache', join(consumer, 'cache')], { cwd, encoding: 'utf8' })
}
const destination = resolve('artifacts')
mkdirSync(destination, { recursive: true })
const [pack] = JSON.parse(npm(dir, 'pack', '--json', '--pack-destination', destination))
const archive = join(destination, pack.filename)
const expected = ['LICENSE', 'README.md', 'package.json', 'dist/index.js', 'dist/index.d.ts', 'dist/abortable.js', 'dist/abortable.d.ts']
assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort())
assert.ok(pack.size <= 5500, 'Packed size exceeds 5500 bytes')
assert.ok(pack.files.filter(file => file.path.endsWith('.js')).reduce((n, file) => n + file.size, 0) <= 3456)

writeFileSync(join(consumer, 'package.json'), '{"type":"module","private":true}')
npm(consumer, 'install', archive)
const installed = join(consumer, 'node_modules', manifest.name)
for (const file of expected) assert.equal(read(join(installed, file)), read(join(dir, file)))
symlinkSync(join(dir, 'node_modules/fast-check'), join(consumer, 'node_modules/fast-check'), 'dir')
const tests = ['abortable.test.js', 'single-flight.test.js']
for (const file of tests) cpSync(join(dir, 'test', file), join(consumer, file))
function node(...args) {
  execFileSync(process.execPath, args, { cwd: consumer, stdio: 'inherit' })
}
node('--test', ...tests)
cpSync('scripts/check-retention.mjs', join(consumer, 'check-retention.mjs'))
node('--expose-gc', 'check-retention.mjs')

const types = ['abortable.types.ts', 'single-flight.types.ts']
for (const file of types) {
  const code = read(join(dir, 'test', file)).replace('../src/index.js', manifest.name)
    .replace('../src/abortable.js', manifest.name + '/abortable')
  writeFileSync(join(consumer, file), code)
}
const examples = [
  ...[read('README.md'), read(join(installed, 'README.md'))].flatMap(md =>
    Array.from(md.matchAll(/```ts\n([\s\S]*?)```/g), match => match[1])),
  ...['quick-start', 'cancel'].map(name => read(join(dir, 'examples', name + '.ts'))),
].map((code, index) => {
  const file = 'example-' + index + '.mts'
  writeFileSync(join(consumer, file), code)
  return file
})
assert.equal(examples.length, 7)
for (const compiler of ['typescript', 'typescript-compiler']) {
  const bin = join(dir, 'node_modules', compiler, 'bin/tsc')
  const flags = ['--strict', '--module', 'NodeNext', '--target', 'ES2022', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess']
  node(bin, ...flags, '--declaration', '--emitDeclarationOnly', '--outDir', compiler, ...types)
  cpSync(join(dir, 'test/consumer.types.ts'), join(consumer, compiler, 'consumer.mts'))
  node(bin, ...flags, '--noEmit', compiler + '/consumer.mts', ...examples)
}
console.log(pack.filename, pack.size, pack.integrity)
