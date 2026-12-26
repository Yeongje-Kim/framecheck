'use strict'
const fs=require('node:fs')
const e=require('./engine.js')
const {compare,load,digest}=require('./check.cjs')
const read=p=>fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'')
const data=p=>JSON.parse(read(p))
const report=data('benchmark.json')
if(report.engineHash!==digest('engine.js')) throw Error('Rerun benchmark with current engine.')
const sources=data('media/sources.json')
const media=new Map(),examples=[]
function mediaId(p,m) {
  if(m.sha256!==digest(p)) throw Error('Stale measurements for '+p)
  if(!media.has(m.sha256)) media.set(m.sha256,{id:'asset'+media.size,path:p})
  return media.get(m.sha256).id
}
function add(id,ref,out,result,record=null) {
  const {samples}=result
  const a=mediaId(ref,result.ref),b=mediaId(out,result.out)
  examples.push({id,a,b,...result,record})
}
for(const mode of ['fifo','latest','idle']) {
  const base='loopback/runs/1-'+mode+'/'
  const ref=base+'ref.mp4',out=base+'out.mp4'
  const a=load(ref),b=load(out)
  const record=read(base+'samples.csv').trim().split(/\r?\n/).slice(1).map(line=>{
    const fields=line.split(',').map(Number)
    return [fields[2],fields[3],fields[4]/1e6]
  })
  const samples=compare(a,b)
  if(samples.length!==record.length) throw Error('Bad clock log.')
  const log=data(base+'summary.json')
  add('local-'+mode,ref,out,{ref:a.meta,out:b.meta,samples,skipped:log.skippedBeforeDecode,late:log.deliveredAfterWindow},record)
}
for(const id of data('cases/manifest.json')) {
  const [src]=id.split('-')
  const pair=data('cases/'+id+'.match.json')
  const r=e.decide(pair.samples)
  const trial=report.cases.find(c=>c.id===id)
  if(r.status!==trial.bounds.status||r.first!==trial.bounds.first)throw Error('Stale report '+id)
  add(id,'media/'+src+'.mp4','cases/'+id+'.mp4',pair)
}
const bundle=JSON.stringify({examples,sources,benchmark:report}).replaceAll('<','\\u003c')
const assets=Array.from(media.values(),({id,path})=>'<script type="application/octet-stream" id="'+id+'">'+fs.readFileSync(path).toString('base64')+'</script>').join('\n')
const html=read('app.html.in').replace('/*CORE*/',()=>read('engine.js')).replace('/*CLIENT*/',()=>read('app.js'))
  .replace('/*REVIEW*/',()=>read('review-ui.js'))
  .replace('<!--STYLES-->',()=>'<style>'+read('app.css')+'</style>')
  .replace('<!--DATA-->',()=>'<script type="application/json" id="data">'+bundle+'</script>\n'+assets)
fs.writeFileSync('FrameCheck.html',html)
// The separate QNX case note is supplied alongside the source.
console.log(examples.length+' pairs, '+media.size+' files, '+(Buffer.byteLength(html)/1048576).toFixed(1)+' MiB offline')
