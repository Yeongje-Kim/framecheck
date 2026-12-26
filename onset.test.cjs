'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const engine = require('./engine.js')
const review = require('./review-ui.js')
const read = file => readFileSync(join(__dirname,file),'utf8')
const data = file => JSON.parse(read(file))
// A generated ramp keeps this regression independent of study materials.
// Each level is unique. A 12-sample delay starts at #79 and includes #99.
const map = Array.from({length:160}, (_,i)=> i>=79 && i<109 ? i-12 : i)
const source = map.map((_,i)=>new Uint8Array(engine.size).fill(i))
const delayed = engine.measure(source,map.map(j=>source[j]))
const fixture = {id:'generated',ref:{file:'source'},out:{file:'output'},samples:delayed}
const report = engine.decide(fixture.samples)
const examples = [fixture, ...['boat-boundary','boat-brief','traffic-short','traffic-brief'].map(id =>
  ({id,...data('cases/'+id+'.match.json')})
)].map(pair => ({...pair,a:'videoA',b:'videoB'}))

test('the #79 to #99 regression is a one-second position error inside a 600 ms delay', () => {
  const first = map.findIndex((src,i) => (i-src)*50 >= 450)
  assert.equal(first,79)
  assert.equal(report.first,first)
  assert.equal(report.rows[first-1].status,'clear')
  for (const i of [79,99]) {
    assert.equal(report.rows[i].status,'flag')
    assert.equal(report.rows[i].nearest,map[i])
    assert.equal((i-map[i])*50,600)
  }
  assert.equal(review.observation(report,99).review,null)
  const state = review.observation(report,78,99)
  assert.equal(state.viewing.distance,-1)
  assert.equal(state.selected.distance,20)
  assert.deepEqual(state.review,{
    first_output:99,time_ms:4950,offset_samples:20,offset_ms:1000,sample_status:'flag'
  })
  assert.equal(report.first,79)
})

test('signed distances are based on output time, including the preceding and recovered frames', () => {
  for(let i=0;i<map.length;i++){
    const state=review.observation(report,159-i,i)
    assert.equal(state.first,79)
    assert.equal(state.viewing.index,159-i)
    assert.equal(state.review.offset_samples,i-79)
    assert.equal(state.review.offset_ms,50*(i-79))
    assert.equal(state.review.time_ms,50*i)
    assert.equal(state.review.sample_status,(i-map[i])*50>=450?'flag':'clear')
  }
})

test('an explicit #0 is not an empty choice and a start at #0 has no predecessor', () => {
  assert.equal(review.observation(report,79,0).review.first_output,0)
  // Boundary for a report beginning at detection. Real synchronized recordings
  // cannot show pre-roll and the detector never infers a negative source index.
  const atStart={...report,first:0,rows:report.rows.slice(79,81).map((row,i)=>({...row,i}))}
  const state=review.observation(atStart,1,0)
  assert.equal(review.summarize(atStart).before,null)
  assert.equal(review.limits(atStart).before,null)
  assert.equal(state.first,0)
  assert.equal(state.viewing.distance,1)
  assert.equal(state.review.offset_ms,0)
})

test('invalid frame numbers and clips without a confirmed problem cannot acquire a manual onset', () => {
  for(const i of [-1,0.1,NaN,Infinity,160,'79']){
    assert.throws(()=>review.observation(report,i),RangeError)
    assert.throws(()=>review.observation(report,79,i),RangeError)
  }
  for(const pair of examples.filter(x=>x.id==='boat-brief'||x.id==='traffic-short')){
    const r=engine.decide(pair.samples)
    assert.equal(r.first,null)
    assert.equal(review.observation(r,0).review,null)
    assert.throws(()=>review.observation(r,0,0),RangeError)
  }
})

// This DOM double supports events, text, media seek requests and the exported
// Blob. Decoding in a browser and visual layout are checked separately.
function openApp(hash=''){
  const urls=new Map(), controls=new Map()
  let id=0,download
  const URL={
    createObjectURL(blob){const key='blob:test-'+(++id);urls.set(key,blob);return key},
    revokeObjectURL(key){urls.delete(key)}
  }
  function element(tag){
    const attrs=new Map()
    let text=''
    return {
      tagName:tag.toUpperCase(),children:[],dataset:{},style:{setProperty(){}},
      disabled:false,hidden:false,currentTime:0,duration:8,readyState:1,
      setAttribute(k,v){attrs.set(k,String(v))},
      getAttribute(k){return attrs.get(k)??null},
      removeAttribute(k){attrs.delete(k)},
      get textContent(){return text+this.children.map(n=>n.textContent??n).join('')},
      set textContent(value){this.children=[];text=String(value)},
      get options(){return this.children},
      append(...nodes){this.children.push(...nodes)},
      replaceChildren(...nodes){text='';this.children=nodes},
      getBoundingClientRect:()=>({top:0,bottom:100}),
      scrollIntoView(){},focus(){},load(){},
      click(){
        if(tag==='a')download=urls.get(this.href)
        else if(!this.disabled)this.onclick()
      }
    }
  }
  for(const [,tag,key,attrs] of read('app.html.in').matchAll(/<(\w+)\b[^<>]*?\bid="([\w-]+)"([^<>]*)>/g)){
    controls.set(key,Object.assign(element(tag),{hidden:/\bhidden\b/.test(attrs),disabled:/\bdisabled\b/.test(attrs)}))
  }
  const get=key=>{assert.ok(controls.has(key),'Missing control #'+key);return controls.get(key)}
  controls.set('data',{textContent:JSON.stringify({examples,benchmark:data('benchmark.json'),sources:[]})})
  for(const key of ['videoA','videoB'])controls.set(key,{textContent:'AA=='})
  const document={documentElement:{},getElementById:get,createElement:element,querySelectorAll:()=>[],addEventListener(){}}
  vm.runInNewContext(read('app.js'),{
    window:{FrameCheck:engine,FrameReview:review},document,location:{hash},innerHeight:800,
    Blob,URL,atob,Option:class {},clearInterval(){},setTimeout(){}
  },{filename:'app.js'})
  const click=key=>{
    const button=get(key)
    assert.ok(!button.disabled&&!button.hidden,'Unavailable control #'+key)
    button.click()
  }
  const change=(key,value)=>{const el=get(key);el.value=String(value);el.onchange()}
  const seek=i=>{get('scrub').value=String(i);get('scrub').oninput()}
  const save=async key=>{download=null;click(key);assert.ok(download instanceof Blob);return download.text()}
  return {get,click,change,seek,save,json:async()=>JSON.parse(await save('json'))}
}

function thumbnail(button) {
  const videos=button.children.flatMap(n=>n.children).filter(n=>n.tagName==='VIDEO')
  assert.equal(videos.length,1)
  return videos[0]
}

test('both neighboring video previews seek the output and inspect without choosing an answer',async()=>{
  const {get,click,json}=openApp()
  assert.equal(get('lang').textContent,'한국어')
  assert.equal(get('onset').hidden,false)
  assert.equal(get('proposal').textContent,'#79')
  assert.match(get('onVideo').textContent,/#79\b/)
  for(const [id,i,src] of [['before',78,78],['jump',79,67]]){
    const button=get(id)
    const thumb=thumbnail(button)
    assert.equal(thumb.src,get('out').src)
    assert.notEqual(thumb.src,get('ref').src)
    assert.equal(thumb.muted,true)
    assert.equal(thumb.style.visibility,'hidden')
    thumb.onloadedmetadata()
    assert.equal(Math.floor(thumb.currentTime*20),i)
    thumb.onseeked()
    assert.equal(thumb.style.visibility,'visible')
    click(id)
    assert.equal(get('viewing').textContent,'#'+i)
    assert.equal(Math.floor(get('out').currentTime*20),i)
    assert.equal(Math.floor(get('ref').currentTime*20),src)
    assert.equal(get('selected').textContent,'Not set')
    assert.match(get('onVideo').textContent,/#79\b/)
  }
  assert.equal(Object.hasOwn(await json(),'review'),false)
})

test('a missing thumbnail preserves navigation and old video callbacks are released on a change',()=>{
  const {get,click,change}=openApp('#ko')
  assert.equal(get('lang').textContent,'English')
  const previous=thumbnail(get('before')),first=thumbnail(get('jump'))
  previous.onerror()
  assert.match(get('before').textContent,/미리보기 불가/)
  assert.match(get('before').textContent,/#78/)
  click('before')
  assert.equal(get('viewing').textContent,'#78')
  click('useCurrent')
  assert.match(get('selectedDelta').textContent,/1장.*0\.05초.*앞/)
  change('example','traffic-brief')
  for(const old of [previous,first]){
    assert.equal(old.onloadedmetadata,null)
    assert.equal(old.onseeked,null)
    assert.equal(old.onerror,null)
  }
  assert.notEqual(thumbnail(get('jump')).src,first.src)
  assert.equal(get('proposal').textContent,'#42')
})

test('the #99 selection survives a seek and translation until an explicit #79 correction',async()=>{
  const {get,click,seek,json,save}=openApp()
  seek(99)
  assert.equal(get('viewing').textContent,'#99')
  assert.match(get('viewingDelta').textContent,/20 samples.*1\.00 s.*later/i)
  assert.match(get('onVideo').textContent,/#79\b/)
  assert.equal(get('selected').textContent,'Not set')
  click('useCurrent')
  click('before')
  assert.equal(get('viewing').textContent,'#78')
  assert.match(get('viewingDelta').textContent,/1 sample.*0\.05 s.*earlier/i)
  assert.equal(get('selected').textContent,'#99')
  assert.match(get('selectedDelta').textContent,/20 samples.*1\.00 s.*later/i)
  click('lang')
  assert.match(get('selectedDelta').textContent,/20장.*1\.00초.*뒤/)
  click('lang')
  const saved=await json()
  assert.equal(saved.first,79)
  assert.equal(saved.review.first_output,99)
  assert.equal(saved.review.offset_ms,1000)
  click('useFirst')
  assert.equal(get('selected').textContent,'#79')
  assert.equal(get('viewing').textContent,'#78')
  assert.equal((await json()).review.offset_ms,0)
  click('clearChoice')
  assert.equal(Object.hasOwn(await json(),'review'),false)
  seek(0)
  click('useCurrent')
  assert.match(get('selectedDelta').textContent,/within limit/i)
  const atZero=JSON.parse(await save('jsonMobile'))
  assert.equal(atZero.first,79)
  assert.equal(atZero.review.first_output,0)
  assert.equal(atZero.review.offset_ms,-3950)
  assert.equal(atZero.review.sample_status,'clear')
})

test('CSV adds exactly one manual mark without changing any detector column',async()=>{
  const {save,seek,click}=openApp()
  const original=(await save('csv')).trimEnd().split(/\r?\n/)
  assert.doesNotMatch(original[0],/review_first_output/)
  seek(99)
  click('useCurrent')
  click('jump')
  const marked=(await save('csvMobile')).split(/\r?\n/)
  assert.equal(marked[0],original[0]+',review_first_output')
  for(let i=0;i<map.length;i++) assert.equal(marked[i+1],original[i+1]+','+(i===99?'1':''))
  click('clearChoice')
  assert.deepEqual((await save('csv')).trimEnd().split(/\r?\n/),original)
})

test('threshold and recording changes clear the choice even when both verdicts remain flagged',async()=>{
  const {get,click,change,json}=openApp()
  click('useFirst')
  change('cutoff',500)
  assert.equal(get('proposal').textContent,'#79')
  assert.equal(get('selected').textContent,'Not set')
  assert.equal(Object.hasOwn(await json(),'review'),false)
  click('useFirst')
  change('example','traffic-brief')
  assert.equal(get('proposal').textContent,'#42')
  assert.equal(get('selected').textContent,'Not set')
  assert.equal(Object.hasOwn(await json(),'review'),false)
  click('useFirst')
  change('cutoff',550)
  assert.equal(get('onset').hidden,true)
  assert.equal(Object.hasOwn(await json(),'review'),false)
  change('cutoff',500)
  assert.equal(get('selected').textContent,'Not set')
})

test('earlier uncertainty, a held video and a clear video retain distinct review paths',async()=>{
  const {get,click,change,json}=openApp()
  change('example','boat-boundary')
  assert.equal(get('proposal').textContent,'#78')
  assert.equal(get('warning').hidden,false)
  assert.match(get('uncertain').textContent,/unresolved/i)
  click('before')
  assert.equal(get('viewing').textContent,'#77')
  assert.equal(get('state').className,'hold')
  click('useCurrent')
  assert.match(get('selectedDelta').textContent,/unresolved/i)
  click('early')
  assert.equal(get('viewing').textContent,'#76')
  assert.equal(get('proposal').textContent,'#78')
  click('useFirst')
  for(const [pair,status] of [['boat-brief','hold'],['traffic-short','clear']]){
    change('example',pair)
    assert.equal(get('summary').className,status)
    assert.equal(get('onset').hidden,true)
    assert.equal(get('onVideo').hidden,true)
    assert.equal(get('onVideo').textContent,'')
    assert.equal(get('selected').textContent,'')
    click('jump')
    const record=await json()
    assert.equal(record.first,null)
    assert.equal(Object.hasOwn(record,'review'),false)
  }
})
