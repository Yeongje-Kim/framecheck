'use strict'
// Run from any directory with node --test path/to/test.cjs. No fixture writes.
const test = require('node:test')
const assert = require('node:assert/strict')
const {spawnSync} = require('node:child_process')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const engine = require('./engine.js')
const {load, compare, digest} = require('./check.cjs')

const file = name => join(__dirname, name)
const json = name => JSON.parse(readFileSync(file(name), 'utf8'))
const gray = value => new Uint8Array(64 * 36).fill(value)
const ramp = (n = 14) => Array.from({length: n}, (_, i) => gray(12 * i))
function examine(ref, output, cutoff = 450) {
  return engine.decide(engine.measure(ref, output), cutoff)
}

function consistency(result) {
  const {rows, counts, first, firstHold, status} = result
  assert.equal(counts.clear + counts.flag + counts.hold, rows.length)
  for (const key of ['clear','flag','hold']) {
    assert.equal(counts[key], rows.filter(r => r.status === key).length)
  }
  assert.equal(first, rows.find(r => r.status === 'flag')?.i ?? null)
  assert.equal(firstHold, rows.find(r => r.status === 'hold')?.i ?? null)
  assert.equal(status, counts.flag ? 'flag' : counts.hold ? 'hold' : 'clear')
  rows.forEach((r, i) => assert.equal(r.i, i))
}

test('reject unequal, undersized, oversized, sparse and malformed pixel arrays', () => {
  const good = ramp(2), long = Array(601).fill(good[0])
  for (const [a,b] of [
    [[], []], [ramp(1), ramp(1)], [good, ramp(3)], [long, long], [good, Array(2)],
    [good, [gray(0), new Uint8Array(2303)]], [[gray(0), new Float32Array(2304)], good],
  ]) assert.throws(() => engine.measure(a, b))
})

test('cutoff is an integer multiple of 50 ms and must fit inside the recording', () => {
  const ref = ramp(10), frames = engine.measure(ref, ref)
  for (const value of [0, -50, 49, 51, 449.9, 3050, NaN, Infinity, null, '450']) {
    assert.throws(() => engine.decide(frames, value))
  }
  assert.throws(() => engine.decide(frames, 500))
  assert.throws(() => engine.decide(frames, 450, 'arbitrary'))
  assert.equal(engine.decide(frames, 50).status, 'clear')
  assert.equal(engine.decide(frames, 450).status, 'clear')
  const long = Array.from({length:61}, (_,i) => gray(i*4))
  assert.equal(examine(long, long, 3000).status, 'clear')
})

test('sparse measurement arrays cannot be reported as a clean comparison', () => {
  assert.throws(() => engine.decide(new Array(11)))
  const frames = engine.measure(ramp(), ramp())
  delete frames[7]
  assert.throws(() => engine.decide(frames))
})

test('inconsistent matches are rejected before assigning a verdict', () => {
  const frames = engine.measure(ramp(), ramp())
  for (const change of [
    {i:6}, {error:NaN}, {error:-1}, {count:-1}, {count:.5}, {count:0},
    {count:0, oldest:null, newest:null}, {nearest:8}, {nearest:6}, {oldest:-1},
    {newest:8}, {count:2}, {reason:'unmatched'}, {reason:'clear'},
  ]) {
    const edited = frames.slice()
    edited[7] = {...frames[7], ...change}
    assert.throws(() => engine.decide(edited))
  }
  assert.throws(() => engine.decide(Array.from({length:601}, (_,i) => ({
    ...frames[0], i, oldest:i, newest:i, nearest:i,
  }))))
})

test('aspect ratio and duration must be finite, positive and matched', () => {
  const clip = (duration=2, aspect=16/9) => ({meta:{duration, aspect}, samples:ramp()})
  for (const invalid of [NaN, Infinity, -1, 0]) {
    assert.throws(() => compare(clip(invalid), clip(invalid)))
    assert.throws(() => compare(clip(2,invalid), clip(2,invalid)))
  }
  assert.throws(() => compare(clip(), clip(2.006)))
  assert.throws(() => compare(clip(), clip(2, 4/3)))
})

test('one frame at exactly 450 ms counts even if the previous frame is 400 ms behind', () => {
  const ref = ramp(), out = ref.slice()
  out[8] = out[9] = ref[0]
  const samples = engine.measure(ref, out)
  const r = engine.decide(samples)
  consistency(r)
  assert.equal(r.rows[8].status, 'clear')
  assert.equal(r.rows[8].max, 400)
  assert.equal(r.rows[9].min, 450)
  assert.equal(r.rows[9].max, 450)
  assert.equal(r.first, 9)
  assert.deepEqual(r.counts, {clear:13, hold:0, flag:1})
  assert.equal(engine.decide(samples, 500).status, 'clear')
  assert.equal(engine.decide(samples, 400).first, 8)
  assert.deepEqual(engine.decide(samples), r)
})

test('the initial hold remains visible after a later confirmed incident', () => {
  const ref = ramp(), out = ref.slice()
  out[0] = out[1] = gray(250) // no possible match
  out[2] = ref[3] // from the future
  out[9] = ref[0]
  out[10] = ref[1]
  const r = examine(ref, out)
  consistency(r)
  assert.equal(r.status, 'flag')
  assert.equal(r.firstHold, 0)
  assert.equal(r.first, 9)
  assert.deepEqual(engine.spans(r.rows), [
    {start:0, end:1, status:'hold', reason:'unmatched'},
    {start:2, end:2, status:'hold', reason:'future'},
    {start:3, end:8, status:'clear', reason:''},
    {start:9, end:10, status:'flag', reason:''},
    {start:11, end:13, status:'clear', reason:''},
  ])
})

test('uninformative or unrelated frames get no invented bounds', () => {
  const r = examine(ramp(), Array(14).fill(gray(254)))
  consistency(r)
  assert.equal(r.status, 'hold')
  assert.deepEqual(r.counts, {clear:0, flag:0, hold:14})
  for (const row of r.rows) {
    assert.equal(row.reason, 'unmatched')
    assert.equal(row.count, 0)
    assert.equal(row.min, null)
    assert.equal(row.max, null)
  }
})

test('a much closer future frame vetoes a plausible previous frame', () => {
  const ref = ramp()
  ref[10] = gray(113) // only 5 levels away from frame 9
  const out = ref.slice()
  out[9] = ref[10]
  const r = examine(ref, out)
  assert.equal(r.status, 'hold')
  assert.equal(r.rows[9].count, 1)
  assert.equal(r.rows[9].reason, 'future')
  assert.equal(r.rows[9].min, null)
  assert.equal(r.rows[9].max, null)
})

test('a static scene becomes undecidable as soon as the oldest match reaches the limit', () => {
  const ref = Array(14).fill(gray(80))
  const samples = engine.measure(ref, ref)
  const r = engine.decide(samples)
  consistency(r)
  assert.equal(r.status, 'hold')
  assert.equal(r.firstHold, 9)
  assert.deepEqual(r.counts, {clear:9, hold:5, flag:0})
  assert.equal(r.rows[9].reason, 'ambiguous')
  assert.equal(r.rows[9].count, 10)
  assert.equal(r.rows[9].min, 0)
  assert.equal(r.rows[9].max, 450)
  // A nearest-only tie would incorrectly resolve this uncertainty.
  assert.equal(engine.decide(samples, 450, 'nearest').status, 'clear')
})

test('multiple matches can still prove a violation if every candidate is old', () => {
  const ref = ramp()
  ref[2] = ref[0]
  const out = ref.slice()
  out[10] = out[11] = ref[0]
  const r = examine(ref, out)
  assert.equal(r.firstHold, 10)
  assert.equal(r.first, 11)
  const row = r.rows[11]
  assert.deepEqual([row.count, row.oldest, row.newest, row.min, row.max], [2,0,2,450,550])
  assert.equal(row.status, 'flag')
})

test('every controlled sample is either correct or explicitly held, including short faults', () => {
  const benchmark = json('benchmark.json')
  const ids = json('cases/manifest.json')
  assert.equal(new Set(ids).size, 24)
  assert.equal(benchmark.engineHash, digest(file('engine.js')))
  let tp = 0, tn = 0, holdPositive = 0, holdNegative = 0
  for (const id of ids) {
    const {src, map} = json('cases/' + id + '.json')
    const pair = json('cases/' + id + '.match.json')
    assert.equal(pair.ref.sha256, digest(file('media/' + src + '.mp4')))
    assert.equal(pair.out.sha256, digest(file('cases/' + id + '.mp4')))
    const r = engine.decide(pair.samples)
    const reported = benchmark.cases.find(x => x.id === id)
    consistency(r)
    assert.equal(r.rows.length, 160)
    assert.equal(map.length, 160)
    assert.equal(r.first, reported.bounds.first, id)
    assert.equal(r.status, reported.bounds.status, id)
    for (const {i, status} of r.rows) {
      const late = (i - map[i]) * 50 >= 450
      if (status === 'hold') {
        if (late) holdPositive++
        else holdNegative++
      } else {
        assert.equal(status, late ? 'flag' : 'clear', id + ' sample ' + i)
        if (late) tp++
        else tn++
      }
    }
  }
  assert.deepEqual({tp,tn,holdPositive,holdNegative,fp:0,fn:0}, benchmark.summary.bounds.samples)
  assert.equal(tp + holdPositive, 351)
  assert.equal(tp + tn + holdPositive + holdNegative, 3840)
  assert.ok(holdPositive > 0 && holdNegative > 0)
})

// Exercise the actual process boundary. The input clips, oracles and hashes are read-only.
function cli(args, exit) {
  const proc = spawnSync(process.execPath, [file('check.cjs'), ...args], {
    cwd: __dirname, encoding:'utf8', timeout:90000, windowsHide:true, maxBuffer:2**20,
  })
  assert.ifError(proc.error)
  assert.equal(proc.status, exit, proc.stderr || args.join(' '))
  return proc
}

test('help is explicit and a missing alignment confirmation cannot produce a result', () => {
  assert.match(cli(['--help'], 0).stderr, /--aligned/)
  for (const args of [[], ['media/traffic.mp4', 'cases/traffic-moving.mp4'],
                     ['--aligned','one'], ['--aligned','a','b','450','extra']]) {
    const proc = cli(args, 3)
    assert.equal(proc.stdout, '')
    assert.match(proc.stderr, /--aligned/)
  }
})

test('help mixed with a comparison cannot signal successful analysis', () => {
  assert.equal(cli(['--aligned','media/traffic.mp4','media/traffic.mp4','--help'], 3).stdout, '')
})

test('missing, non-video and directory inputs return errors', () => {
  for (const bad of ['missing-case.mp4','test.cjs','cases']) {
    const proc = cli(['--aligned', bad, 'media/traffic.mp4'], 3)
    assert.equal(proc.stdout, '')
    assert.ok(proc.stderr.trim())
  }
  assert.throws(() => load(file('media')))
})

for (const trial of [
  // This re-encode used to trigger holds when FFmpeg inferred different color matrices.
  {src:'birds', id:'birds-clean', cutoff:450, exit:0, status:'clear', first:null},
  {src:'traffic', id:'traffic-boundary', cutoff:450, exit:1, status:'flag', first:42},
  {src:'traffic', id:'traffic-boundary', cutoff:500, exit:0, status:'clear', first:null},
  {src:'boat', id:'boat-brief', cutoff:450, exit:2, status:'hold', first:null},
  {src:'traffic', id:'future', cutoff:450, exit:2, status:'hold', first:null},
]) {
  const {src, id, cutoff, exit, status, first} = trial
  test('CLI ' + id + ' at ' + cutoff + ' ms exits ' + exit, () => {
    const inputs = ['media/' + src + '.mp4', 'cases/' + id + '.mp4']
    const args = ['--aligned', ...inputs]
    if (cutoff !== 450) args.push(String(cutoff))
    const result = JSON.parse(cli(args, exit).stdout)
    consistency(result)
    assert.equal(result.alignment, 'user asserted')
    assert.equal(result.status, status)
    assert.equal(result.first, first)
    assert.equal(result.cutoff, cutoff)
    assert.equal(result.rows.length, 160)
    for (const [idx, meta] of result.input.entries()) {
      assert.equal(meta.sha256, digest(file(inputs[idx])))
      assert.equal(meta.frames, 160)
      assert.equal(meta.samples, 160)
      assert.equal(meta.duration, 8)
    }
    if (id === 'boat-brief') assert.equal(result.rows[76].status, 'hold')
    if (id === 'future') assert.equal(result.firstHold, 0)
  })
}

test('CLI invalid cutoff returns a non-verdict exit and no JSON', () => {
  const proc = cli(['--aligned','media/traffic.mp4','media/traffic.mp4','451'], 3)
  assert.equal(proc.stdout, '')
  assert.ok(proc.stderr.trim())
})
