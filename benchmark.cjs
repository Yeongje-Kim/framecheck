'use strict'
const fs = require('node:fs')
const {load,compare,run,digest}=require('./check.cjs')
const e=require('./engine.js')
const saved = new Map()
const decode=path=>{if(!saved.has(path)) saved.set(path,load(path)); return saved.get(path)}
const read=path=>JSON.parse(fs.readFileSync(path))
const write=(path,obj)=>fs.writeFileSync(path,JSON.stringify(obj,null,2))
const n=160,cutoff=450
const truth=map=>map.map((j,i)=>(i-j)*e.step>=cutoff)
function freeze(path) {
  const log=run('ffmpeg',['-v','error','-nostdin','-i',path,'-vf',
    'freezedetect=n=-60dB:d=0.45,metadata=mode=print:file=-','-an','-f','null','-']).toString()
  const m=log.match(/lavfi\.freezedetect\.freeze_start=([0-9.]+)/)
  return m?Math.round(Number(m[1])*20)+9:null
}
function evaluate(r,t) {
  const bad=t.indexOf(true)
  const positive=bad!==-1
  const record={status:r.status,first:r.first,exact:positive && bad===r.first,
    outcome:r.status==='hold'?(positive?'holdPositive':'holdNegative'):
    r.status==='flag'?(positive?'tp':'fp'):(positive?'fn':'tn')}
  if(!r.rows)return record
  const samples={tp:0,fp:0,fn:0,tn:0,holdPositive:0,holdNegative:0}
  for (let i=0;i<n;i++) {
    const s=r.rows[i].status
    samples[s==='hold'?(t[i]?'holdPositive':'holdNegative'):s==='flag'?(t[i]?'tp':'fp'):(t[i]?'fn':'tn')]++
  }
  return {...record,samples}
}
function totals(cases,key) {
  const all=cases.map(c=>c[key])
  const fields=['tp','fp','tn','fn','holdPositive','holdNegative']
  const result=Object.fromEntries(fields.map(k=>[k,all.filter(r=>r.outcome===k).length]))
  result.exact=all.filter(r=>r.exact).length
  if(all[0].samples) {
    const s=result.samples=Object.fromEntries(fields.map(k=>[k,all.reduce((a,r)=>a+r.samples[k],0)]))
    result.review=s.tp+s.fp+s.holdPositive+s.holdNegative
    result.included=s.tp+s.holdPositive
    result.positives=s.tp+s.holdPositive+s.fn
  }
  return result
}
const cases=[]
const manifest=read('cases/manifest.json')
for(const id of manifest) {
  const [src]=id.split('-')
  const path='cases/'+id+'.mp4'
  const a=decode('media/'+src+'.mp4'),b=decode(path)
  const samples=compare(a,b)
  const bounds=e.decide(samples,cutoff),nearest=e.decide(samples,cutoff,'nearest')
  const start=freeze(path)
  const base={status:start===null?'clear':'flag',first:start}
  const t=truth(read('cases/'+id+'.json').map)
  const real=t.indexOf(true)
  const row={id,expected:real<0?null:real,bounds:evaluate(bounds,t),nearest:evaluate(nearest,t),freeze:evaluate(base,t)}
  cases.push(row)
  fs.writeFileSync('cases/'+id+'.match.json',JSON.stringify({ref:a.meta,out:b.meta,samples}))
  console.log(id,real,bounds.first,bounds.status,bounds.counts.hold,start)
}
const stress=[]
for (const [id,a,b] of [['static','cases/static','cases/static'],['shift','media/traffic','cases/shift'],
                         ['future','media/traffic','cases/future'],['other','media/traffic','media/boat']]) {
  const ref=decode(a+'.mp4'),out=decode(b+'.mp4')
  const result=e.decide(compare(ref,out))
  stress.push({id,status:result.status,counts:result.counts,first:result.first,firstHold:result.firstHold})
}
const summary=Object.fromEntries(['bounds','nearest','freeze'].map(k=>[k,totals(cases,k)]))
write('benchmark.json',{version:e.version,engineHash:digest('engine.js'),cutoff,caseCount:cases.length,
  sampleCount:n*cases.length,summary,cases,stress})
console.log(JSON.stringify({summary,stress},null,1))
