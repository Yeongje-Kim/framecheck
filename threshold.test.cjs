'use strict'
// Only shipped examples and predetermined test schedules. No participant data.
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {decide} = require('./engine.js')
const {limits, gap} = require('./review-ui.js')
const read = name => JSON.parse(readFileSync(join(__dirname, name), 'utf8'))
const fields = (actual, expected, context = '') => {
  for (const [key, value] of Object.entries(expected))
    assert.equal(actual[key], value, context + ' ' + key)
}
const sample = (i, low = 0, high = low) => ({
  i, newest: i - low, oldest: i - high, nearest: i - low,
  count: high - low + 1, error: 0, reason: ''
})
const missing = i => ({i, newest:null, oldest:null, nearest:i, count:0, error:12, reason:'unmatched'})
const sequence = (n, exceptions = {}) => Array.from({length:n}, (_,i) => exceptions[i] ?? sample(i))

test('one sample under, exactly on, and one over every selectable threshold', () => {
  for (let frames = 1; frames <= 60; frames++) {
    const cutoff = frames * 50
    const r = decide(sequence(65, {
      60: sample(60, frames - 1),
      61: sample(61, frames),
      62: sample(62, frames + 1),
      63: sample(63, frames + 1)
    }), cutoff)
    fields(limits(r), {steps:frames, maxOK:frames - 1, kind:'flag', peak:62, upperPeak:62, target:61, before:60})
    fields(gap(r.rows[60], cutoff), {kind:'clear', delta:-50})
    fields(gap(r.rows[61], cutoff), {kind:'flag', delta:0})
    fields(gap(r.rows[62], cutoff), {kind:'flag', delta:50})
  }
})

test('use the conservative edge of each range and recalculate it for a changed limit', () => {
  const r = decide(sequence(20, {
    10: sample(10, 2, 8), 11: sample(11, 8, 9), 12: sample(12, 9, 11)
  }))
  fields(gap(r.rows[10],450), {kind:'clear',delta:-50})
  fields(gap(r.rows[11],450), {kind:'hold',delta:null})
  fields(gap(r.rows[12],450), {kind:'flag',delta:0})
  fields(gap(r.rows[11],400), {kind:'flag',delta:0})
  fields(gap(r.rows[11],500), {kind:'clear',delta:-50})
  fields(gap(r.rows[12],500), {kind:'hold',delta:null})
  fields(limits(r), {peak:12, target:12, before:11, kind:'flag'})
  assert.equal(r.firstHold,11)
  assert.equal(r.rows[11].status,'hold', 'Changing the comparison must not modify stored evidence')
})

test('inspect confirmed nonzero delay and separate larger possible range', () => {
  const samples = sequence(21, {
    8: sample(8,1,8), 9: sample(9,5), 10: sample(10,5), 11: sample(11,4)
  })
  const r = decide(samples)
  fields(limits(r), {steps:9, maxOK:8, peak:9, upperPeak:8, possible:8, target:9, before:8, kind:'clear'})
  assert.equal(r.first,null)
  assert.equal(r.rows[limits(r).possible].max,400)
  assert.equal(r.rows[limits(r).target].min,250)
  const onlyRange=decide(sequence(12,{8:sample(8,0,6)}))
  fields(limits(onlyRange), {kind:'clear', target:8, before:7, possible:null})
  fields(gap(r.rows[9],450), {kind:'clear',delta:-200})
  fields(limits({...r, cutoff:400}), {kind:'hold', peak:9, upperPeak:8, target:8, before:7})
  fields(limits({...r, cutoff:250}), {kind:'flag', peak:9, upperPeak:8, target:9, before:8})
})

test('frame zero is a valid target, never a negative previous frame', () => {
  fields(limits(decide(sequence(12))), {kind:'clear', target:0, before:null, peak:0})
  fields(limits(decide(sequence(12,{0:missing(0), 9:sample(9,5)}))),
    {kind:'hold', target:0, before:null, peak:9})
  const r = decide(sequence(12,{0:missing(0), 10:sample(10,9)}))
  fields(limits(r), {kind:'flag', target:10, before:9, peak:10})
  assert.equal(r.firstHold,0)
})

test('unknown and future matches cannot invent a measured zero or a positive peak', () => {
  const allMissing = Array.from({length:18}, (_,i) => missing(i))
  allMissing[12] = {...sample(12,11), reason:'future'}
  const r = decide(allMissing)
  fields(limits(r), {kind:'hold', target:0, before:null, peak:null, upperPeak:null})
  for (const row of r.rows) fields(gap(row,450), {kind:'hold',delta:null})
  const some = decide(sequence(20,{7:missing(7), 12:sample(12,7,11), 13:sample(13,6)}))
  fields(limits(some), {kind:'hold', target:7, before:6, peak:12})
  fields(gap(some.rows[12],450), {kind:'hold',delta:null})
})

test('invalid bounds are held even if stale measurements look conclusive', () => {
  const rows = [
    {min:0, max:100, reason:'unmatched'}, {min:900, max:950, reason:'future'},
    {min:-50, max:0}, {min:900, max:800}, {min:NaN, max:0}, {min:0, max:Infinity}
  ]
  for (const row of rows) fields(gap(row,450), {kind:'hold',delta:null})
  fields(limits({rows, cutoff:450, step:50}), {kind:'hold', target:0, peak:null, upperPeak:null})
  for (const cutoff of [NaN, Infinity, 0, -50]) assert.throws(() => gap(rows[0],cutoff), RangeError)
})

test('replay a single-frame breach and earlier uncertainty from recorded examples', () => {
  const isolated = decide(read('cases/traffic-brief.match.json').samples)
  assert.equal(isolated.counts.flag,1)
  const v = limits(isolated)
  assert.equal(v.target,isolated.first)
  assert.equal(v.before,v.target - 1)
  assert.equal(gap(isolated.rows[v.target+1],450).kind,'clear')
  assert.equal(limits(isolated).kind,'flag')
  const compressed = decide(read('cases/boat-lossy.match.json').samples)
  assert.ok(compressed.firstHold !== null && compressed.firstHold < compressed.first)
  fields(limits(compressed),{kind:'flag',target:compressed.first,before:compressed.first - 1})
  fields(gap(compressed.rows[compressed.firstHold],450), {kind:'hold',delta:null})
})
