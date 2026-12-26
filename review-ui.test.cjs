'use strict'
// Run node --test review-ui.test.cjs after building FrameCheck.html.
// Only public example data is read here. No participant records are needed.
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const engine = require('./engine.js')
const {summarize, point, limits} = require('./review-ui.js')
const read = path => readFileSync(join(__dirname, path), 'utf8').replace(/\r\n/g, '\n')
const html = read('FrameCheck.html')
const start = '<script type="application/json" id="data">'
const from = html.indexOf(start)
assert.ok(from >= 0, 'Missing built-in recordings in FrameCheck.html')
const {examples} = JSON.parse(html.slice(from + start.length, html.indexOf('</script>', from)))
const byName = new Map(examples.map(x => [x.id, x]))
const report = (id, ms = 450) => engine.decide(byName.get(id).samples, ms)
const expectedPairs = ['local-fifo', 'local-latest', 'local-idle', ...JSON.parse(read('cases/manifest.json'))]

function expectFields(actual, expected, description) {
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(actual[key], value, description + ' / ' + key)
  }
}

// Derive an expected UI verdict straight from the saved match candidates,
// independently of the engine's summary, selected position and warning order.
function statusOf(s, cutoff) {
  if (s.reason || s.count === 0) return 'hold'
  if ((s.i - s.newest) * 50 >= cutoff) return 'flag'
  if ((s.i - s.oldest) * 50 < cutoff) return 'clear'
  return 'hold'
}

test('the shipped HTML embeds the tested review logic and all 27 recording pairs', () => {
  assert.ok(html.includes(read('engine.js').trim()), 'The detector in the page is stale')
  assert.ok(html.includes(read('review-ui.js').trim()), 'Run node build.cjs to refresh the UI')
  const controller = read('app.js').trim()
  assert.ok(html.includes(controller), 'The controller in the page is stale')
  const ids = Array.from(html.slice(0, from + start.length).matchAll(/\sid="([\w-]+)"/g), m => m[1])
  for (const match of controller.matchAll(/\$\('([\w-]+)'\)/g)) {
    assert.equal(ids.filter(id => id === match[1]).length, 1, 'Controller needs one #' + match[1])
  }
  assert.equal(examples.length, 27)
  assert.deepEqual([...byName.keys()].sort(), expectedPairs.sort())
  for (const x of examples) assert.equal(x.samples.length, 160, x.id)
})

test('every 50–3000 ms setting keeps the clip verdict independent of the playhead', () => {
  let combinations = 0, positions = 0
  for (const {id, samples} of examples) {
    for (let cutoff = 50; cutoff <= 3000; cutoff += 50) {
      const key = id + ' at ' + cutoff + ' ms'
      const statuses = samples.map(s => statusOf(s, cutoff))
      const first = samples[statuses.indexOf('flag')]?.i ?? null
      const firstHold = samples[statuses.indexOf('hold')]?.i ?? null
      const expected = {
        status: first !== null ? 'flag' : firstHold !== null ? 'hold' : 'clear',
        first, firstHold, earlierHold: first !== null && firstHold !== null && firstHold < first,
        firstMs: first === null ? null : first * 50,
        before: first === null || first === 0 ? null : first - 1,
        target: first ?? firstHold ?? 0
      }
      const r = report(id, cutoff)
      expectFields(summarize(r), expected, key)
      for (const [index, status] of statuses.entries()) {
        const relation = first === null ? 'none' : index === first ? 'first' : index < first ? 'before' : 'after'
        const distance = first === null ? null : index - first
        expectFields(point(r, index), {index, status, relation, distance, ms: index * 50}, key + ' #' + index)
        positions++
      }
      expectFields(summarize(r), expected, key + ' after seeking')
      combinations++
    }
  }
  assert.equal(combinations, 1620)
  assert.equal(positions, 259200)
})

test('manual review regression: #68 is delayed but the first delayed output is #42', () => {
  const r = report('traffic-moving')
  expectFields(point(r, 68), {status: 'flag', relation: 'after', distance:26, ms: 3400}, 'later delayed frame')
  const v = summarize(r)
  expectFields(v, {status:'flag', first:42, before:41, firstMs:2100, target:42}, 'clip result')
  assert.equal((point(r, 68).ms - v.firstMs) / 50, 26)
  expectFields(point(r, v.before), {status:'clear', relation:'before'}, 'one frame before onset')
  expectFields(point(r, v.target), {status:'flag', relation:'first'}, 'first delayed frame')
  assert.equal(r.rows[v.first].nearest, 29, 'source match and output position must differ')
  assert.equal(r.rows[v.first].min, 650, 'delay duration must not be used as the timeline position')
})

test('assisted review regression: an early or recovered frame cannot override the #76 finding', () => {
  const r = report('boat-moving')
  const v = summarize(r)
  expectFields(v, {status:'flag', first:76, firstMs:3800, before:75, target:76}, 'clip result')
  for (const i of [0, 75, 76, 111, 112, 159, 0]) {
    assert.equal(point(r, i).status, i >= 76 && i <= 111 ? 'flag' : 'clear')
    assert.deepEqual(summarize(r), v)
  }
  expectFields(point(r, v.target), {index:76, status:'flag', relation:'first'}, 'return to first finding')
})

test('uncertainty before a flag cannot be mistaken for a known onset', () => {
  const r = report('boat-boundary')
  const v = summarize(r)
  expectFields(v, {status:'flag', first:78, firstHold:76, earlierHold:true, target:78, before:77}, 'boundary')
  assert.equal(point(r, v.before).status, 'hold')
  assert.equal(point(r, v.firstHold).status, 'hold')
  assert.equal(point(r, v.target).status, 'flag')
  expectFields(summarize(report('boat-lossy')), {earlierHold:true, firstHold:9, first:96}, 'compressed')
})

test('an unresolved clip offers a review location, never a confirmed first time', () => {
  const r = report('boat-brief')
  const v = summarize(r)
  expectFields(v, {status:'hold', target:76, firstHold:76, first:null, firstMs:null, before:null}, 'hold')
  expectFields(point(r, v.target), {status:'hold', relation:'none'}, 'review target')
  assert.equal(point(r, 0).status, 'clear')
})

test('switching policy or limit clears obsolete findings and keeps equality inclusive', () => {
  const fifo = summarize(report('local-fifo'))
  expectFields(fifo, {status:'flag', first:31, firstMs:1550, before:30}, 'loaded FIFO')
  const fresh = report('local-latest')
  assert.equal(point(fresh, fifo.target).status, 'clear')
  expectFields(summarize(fresh), {status:'clear', target:0, first:null, firstHold:null, before:null, firstMs:null}, 'latest first')
  for (const ms of [400, 450, 500, 450]) {
    const v = summarize(report('traffic-boundary', ms))
    expectFields(v, ms <= 450 ? {status:'flag', first:42} : {status:'clear', first:null}, 'threshold ' + ms)
  }
})

test('a one-sample fault retains its exact location even after advancing once', () => {
  const r = report('traffic-brief')
  assert.equal(r.counts.flag, 1)
  const v = summarize(r)
  assert.equal(v.first, 42)
  assert.deepEqual([41,42,43].map(i => point(r, i).status), ['clear','flag','clear'])
  assert.deepEqual(summarize(r), v)
})

test('off-clip or malformed playhead values cannot select a frame', () => {
  const r = report('local-idle')
  for (const invalid of [-1, 0.1, 160, Infinity, NaN, null, undefined, '31']) {
    assert.throws(() => point(r, invalid), RangeError)
  }
  assert.equal(point(r, 0).index, 0)
  assert.equal(point(r, 159).index, 159)
})

test('fallback at zero and an unresolved sample after the first flag', () => {
  const clean = Array.from({length:12}, (_,i) => ({i, oldest:i, newest:i, nearest:i, error:0, count:1, reason:''}))
  const unknown = i => ({...clean[i], reason:'unmatched', count:0, oldest:null, newest:null, error:23})
  const beLate = i => ({...clean[i], oldest:0, newest:0, nearest:0})
  const fromStart = engine.decide(clean.map(s => s.i === 0 ? unknown(0) : s))
  expectFields(summarize(fromStart), {status:'hold', first:null, firstHold:0, target:0, firstMs:null}, 'unmatched start')
  const early = engine.decide(clean.map(s => s.i === 0 ? unknown(0) : s.i === 11 ? beLate(11) : s))
  expectFields(summarize(early), {firstHold:0, earlierHold:true, first:11, target:11}, 'uncertainty at frame zero')
  const late = engine.decide(clean.map(s => s.i === 9 ? beLate(9) : s.i === 10 ? unknown(10) : s))
  expectFields(summarize(late), {status:'flag', firstHold:10, earlierHold:false, first:9, target:9}, 'later uncertainty')
})

test('every inspection button opens the evidence named in its summary across all limits', () => {
  let differentBounds=0
  for(const {id,samples} of examples){
    for(let cutoff=50;cutoff<=3000;cutoff+=50){
      const r=engine.decide(samples,cutoff)
      const anchor=limits(r)
      const statuses=samples.map(s=>statusOf(s,cutoff))
      const issue=statuses.indexOf('flag'), hold=statuses.indexOf('hold')
      const upper=samples.map(s=>s.i-s.oldest)
      const lower=samples.map(s=>s.i-s.newest)
      const earliestBest=Math.max(...lower)>0?lower.indexOf(Math.max(...lower)):upper.indexOf(Math.max(...upper))
      const expected=issue>=0?issue:hold>=0?hold:earliestBest
      const key=id+' at '+cutoff+' ms'
      expectFields(anchor,{kind:statuses[expected],target:expected,before:expected===0?null:expected-1},key)
      if(issue<0 && hold<0){
        assert.equal(r.rows[anchor.possible??anchor.target].max,50*Math.max(...upper),key)
        assert.equal(r.rows[anchor.target].min,50*Math.max(...lower),key)
        if(anchor.possible!==null)assert.ok(upper[anchor.possible]>upper[anchor.target],key)
        if(upper[lower.indexOf(Math.max(...lower))]!==Math.max(...upper))differentBounds++
      }
      else assert.equal(anchor.possible,null,key)
      if(expected>0)assert.equal(r.rows[anchor.before].status,statuses[expected-1],key)
    }
  }
  assert.ok(differentBounds>0,'Fixtures must exercise conflicting upper and lower peaks')
})
