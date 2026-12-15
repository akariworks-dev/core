import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const read = file => readFileSync(file, 'utf8')

check('single-flight', {
  entries: ['index', 'abortable'], suites: ['single-flight', 'abortable'],
  examples: ['quick-start', 'cancel'], exampleCount: 7,
  packed: 5500, javascript: 3456, retention: 'check-retention.mjs',
})
check('queue', {
  entries: ['index'], suites: ['queue'],
  examples: ['drafts'], exampleCount: 5,
  packed: 3584, javascript: 1408, retention: 'check-queue-retention.mjs',
})

function check(slug, spec) {
  const dir = resolve('packages', slug)
  const manifest = JSON.parse(read(join(dir, 'package.json')))
  assert.equal(manifest.name, '@akariworks/' + slug)
  assert.equal(manifest.license, 'MIT')
  assert.equal(read('LICENSE'), read(join(dir, 'LICENSE')))
  assert.equal(manifest.version, JSON.parse(read(join(dir, 'package-lock.json'))).version)
  assert.ok(read(join(dir, 'CHANGELOG.md')).includes('\n## ' + manifest.version + '\n'))
  assert.equal(manifest.homepage, 'https://akariworks.dev/core/' + slug + '/')
  for (const path of ['README.md', join(dir, 'README.md')]) assert.ok(read(path).includes(manifest.homepage))
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) {
    assert.equal(manifest[field], undefined, 'Unexpected ' + field)
  }

  using temp = mkdtempDisposableSync(join(tmpdir(), slug + '-check-'))
  const consumer = temp.path
  function npm(cwd, ...args) {
    return execFileSync('npm', [...args, '--ignore-scripts', '--offline', '--no-audit', '--cache', join(consumer, 'cache')], { cwd, encoding: 'utf8' })
  }
  const destination = resolve('artifacts')
  mkdirSync(destination, { recursive: true })
  const [pack] = JSON.parse(npm(dir, 'pack', '--json', '--pack-destination', destination))
  const archive = join(destination, pack.filename)
  assert.equal(pack.filename, 'akariworks-' + slug + '-' + manifest.version + '.tgz')
  const expected = ['LICENSE', 'README.md', 'package.json']
  const entries = {}
  for (const name of spec.entries) {
    const path = 'dist/' + name
    expected.push(path + '.js', path + '.d.ts')
    entries[name === 'index' ? '.' : './' + name] = { types: './' + path + '.d.ts', default: './' + path + '.js' }
  }
  assert.deepEqual(manifest.exports, entries)
  assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort())
  assert.ok(pack.size <= spec.packed, pack.filename + ' exceeds ' + spec.packed + ' bytes')
  assert.ok(pack.files.filter(file => file.path.endsWith('.js')).reduce((n, file) => n + file.size, 0) <= spec.javascript)

  writeFileSync(join(consumer, 'package.json'), '{"type":"module","private":true}')
  npm(consumer, 'install', archive)
  const installed = join(consumer, 'node_modules', manifest.name)
  for (const file of expected) assert.equal(read(join(installed, file)), read(join(dir, file)))
  symlinkSync(join(dir, 'node_modules/fast-check'), join(consumer, 'node_modules/fast-check'), 'dir')
  const tests = spec.suites.map(name => name + '.test.js')
  for (const file of tests) cpSync(join(dir, 'test', file), join(consumer, file))
  function node(...args) {
    execFileSync(process.execPath, args, { cwd: consumer, stdio: 'inherit' })
  }
  const smoke = 'smoke-' + slug + '.mjs'
  cpSync(join('scripts', smoke), join(consumer, smoke))
  node(smoke)
  node('--test', ...tests)
  cpSync(join('scripts', spec.retention), join(consumer, spec.retention))
  node('--expose-gc', spec.retention)

  const types = spec.suites.map(name => name + '.types.ts')
  for (const file of types) {
    const code = read(join(dir, 'test', file)).replace('../src/index.js', manifest.name)
      .replace('../src/abortable.js', manifest.name + '/abortable')
    writeFileSync(join(consumer, file), code)
  }
  const examples = [
    ...[read('README.md'), read(join(installed, 'README.md'))].flatMap(md =>
      Array.from(md.matchAll(/```ts\n([\s\S]*?)```/g), match => match[1])).filter(code => code.includes(manifest.name)),
    ...spec.examples.map(name => read(join(dir, 'examples', name + '.ts'))),
  ].map((code, index) => {
    const file = 'example-' + index + '.mts'
    writeFileSync(join(consumer, file), code)
    return file
  })
  assert.equal(examples.length, spec.exampleCount)
  for (const compiler of ['typescript', 'typescript-compiler']) {
    const bin = join(dir, 'node_modules', compiler, 'bin/tsc')
    const flags = ['--strict', '--module', 'NodeNext', '--target', 'ES2022', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess']
    node(bin, ...flags, '--declaration', '--emitDeclarationOnly', '--outDir', compiler, ...types)
    cpSync(join(dir, 'test/consumer.types.ts'), join(consumer, compiler, 'consumer.mts'))
    node(bin, ...flags, '--noEmit', compiler + '/consumer.mts', ...examples)
  }
  console.log(pack.filename, pack.size, pack.integrity)
}
