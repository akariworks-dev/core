import {readdirSync, readFileSync, existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const read = file=>readFileSync(file,'utf8')
const publish = read('.github/workflows/publish.yml')
const verify = read('.github/workflows/verify.yml')
for(const slug of readdirSync('packages')){
  const path='packages/'+slug
  if(!existsSync(path+'/package.json')) continue
  const pkg=JSON.parse(read(path+'/package.json'))
  if(pkg.private)continue
  assert.match(slug,/^[a-z][a-z-]+$/)
  assert.equal(pkg.name,'@akariworks/'+slug)
  assert.equal(pkg.homepage,'https://akariworks.dev/core/'+slug+'/')
  for(const name of ['README.md','CHANGELOG.md','LICENSE']) assert.ok(read(path+'/'+name).trim(),path+'/'+name)
  assert.ok(readdirSync(path+'/examples').some(n=>n.endsWith('.ts')),slug+' example')
  for(const suffix of ['.svg','-icon.svg']){
    const asset='assets/'+slug+suffix
    assert.match(read(asset),/<svg\b/)
    assert.ok(read(suffix==='.svg'?path+'/README.md':'README.md').includes(asset),asset)
  }
  assert.ok(read(path+'/README.md').includes(pkg.homepage+'#api'),slug+' API')
  assert.ok(existsSync('scripts/smoke-'+slug+'.mjs'),slug+' smoke')
  assert.ok(read('scripts/check-package.mjs').includes("check('"+slug+"'"),slug+' archive check')
  for(const workflow of [publish,verify])assert.ok(workflow.includes('          - '+slug+'\n'),slug+' workflow')
  console.log('Launch files checked',slug)
}
