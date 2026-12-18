import {globSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
async function get(url) {
  const r=await fetch(url,{signal:AbortSignal.timeout(20000)})
  if(!r.ok)throw Error(r.status+' '+url)
  return r
}
console.log('| Package | Latest | JS (B) | Types (B) | README (B) | Archive (B) |')
console.log('| --- | --- | --- | --- | --- | --- |')
for(const manifest of globSync('packages/*/package.json').sort()){
  const pkg=JSON.parse(readFileSync(manifest))
  if(pkg.private)continue
  const slug=pkg.name.slice('@akariworks/'.length)
  const next=JSON.parse(readFileSync('artifacts/'+slug+'.json'))
  const registry='https://registry.npmjs.org/@akariworks/'+slug
  const response=await fetch(registry+'/latest',{signal:AbortSignal.timeout(20000)})
  if(response.status===404 && (slug==='subscription'||slug==='batch')){
    console.log('| '+[slug,'unpublished',next.javascript,next.declarations,next.readme,next.packed].join(' | ')+' |')
    continue
  }
  if(!response.ok)throw Error(response.status+' '+registry)
  const latest=await response.json()
  const file=registry+'/-/'+slug+'-'+latest.version+'.tgz'
  const input=Buffer.from(await (await get(file)).arrayBuffer())
  if(latest.dist.integrity!=='sha512-'+createHash('sha512').update(input).digest('base64'))throw Error(file)
  const bytes=glob=>execFileSync('tar',['-xzOf','-',...glob.map(path=>'package/'+path)],{input}).length
  const names=slug==='single-flight'?['index','abortable']
    :slug==='subscription'?['index','reader','scope','wait-for']:['index']
  const dist=ext=>bytes(names.map(n=>'dist/'+n+ext))
  const diff=(after,before)=>after+' ('+(after>=before?'+':'')+(after-before)+')'
  console.log('| '+[slug,latest.version,diff(next.javascript,dist('.js')),diff(next.declarations,dist('.d.ts')),diff(next.readme,bytes(['README.md'])),diff(next.packed,input.length)].join(' | ')+' |')
}
