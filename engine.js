/* Shared by the offline page and the command line. No video labels or time maps here. */
(function (root) {
  'use strict'
  const step = 50, size = 64 * 36, limit = 600
  const version = '1.0'
  function score(a, b) {
    let sum = 0, squares = 0
    for (let k = 0; k < size; k++) {
      const d = a[k] - b[k]
      sum += Math.abs(d)
      squares += d*d
    }
    return .45 * sum / size + .55 * Math.sqrt(squares / size)
  }
  function measure(ref, out) {
    const n = ref.length
    if (n < 2 || n > limit || n !== out.length ||
        ![...ref,...out].every(a => a instanceof Uint8Array && a.length === size))
      throw Error('Expected two equal sets of 2–600 luminance samples.')
    const scores = new Float64Array(n)
    return out.map((pic,i) => {
      let best = Infinity, future = Infinity, nearest = -1
      for (let j=0; j<n; j++) {
        const d = scores[j] = score(pic,ref[j])
        if (j<=i && d<=best) { best=d; nearest=j }
        if (j>i && d<future) future=d
      }
      const slack = Math.min(1.5, .2 + .65*best)
      const cap = Math.min(8,best+slack)
      let oldest = null, newest = null, count = 0
      for(let j=0;j<=i;j++) if(scores[j]<=cap) {
        if (!count++) oldest = j
        newest = j
      }
      const reason = future+slack<best && future<=8 ? 'future' : !count ? 'unmatched' : ''
      return {i, oldest, newest, count, nearest, error:+best.toFixed(4), reason}
    })
  }
  function decide(samples, cutoff = 450, method = 'bounds') {
    if (!Number.isInteger(cutoff) || cutoff<step || cutoff>3000 || cutoff%step!==0)
      throw Error('Use 50–3000 ms, in steps of 50 ms.')
    if (!['bounds','nearest'].includes(method)) throw Error('Invalid method')
    if (samples.length * step <= cutoff) throw Error('Choose a clip longer than the limit.')
    if(!Array.isArray(samples) || samples.length>limit) throw Error('Invalid sample set.')
    for(let i=0;i<samples.length;i++){
      const s=samples[i]
      const validIndex=k=>Number.isInteger(k)&&k>=0&&k<=i
      if(!s || s.i!==i || !Number.isInteger(s.count) || s.count<0 || s.count>i+1 ||
         !Number.isFinite(s.error) || s.error<0 || !validIndex(s.nearest) ||
         !['','unmatched','future'].includes(s.reason) ||
         (s.count===0 && (!s.reason || s.oldest!==null || s.newest!==null)) ||
         (s.count>0 && (s.reason==='unmatched' || !validIndex(s.oldest) || !validIndex(s.newest) ||
          s.oldest>s.nearest || s.nearest>s.newest || s.count>s.newest-s.oldest+1 ||
          (s.count===1 && s.newest!==s.oldest)))) throw Error('Invalid evidence at sample '+i)
    }
    let first = null, firstHold = null
    const counts = {flag:0, hold:0, clear:0}
    const rows = samples.map(s=>{
      const single = method==='nearest'
      const reason = single && s.count ? '' : s.reason
      const min = reason ? null : (s.i - (single?s.nearest:s.newest))*step
      const max = reason ? null : (s.i - (single?s.nearest:s.oldest))*step
      const status = reason ? 'hold' : min>=cutoff ? 'flag' : max<cutoff ? 'clear' : 'hold'
      counts[status]++
      if (first===null && status==='flag') first=s.i
      if (firstHold===null && status==='hold') firstHold=s.i
      return {...s, min,max,status,reason:reason || (status==='hold'?'ambiguous':'')}
    })
    return {version,step,method,cutoff,status:first!==null?'flag':firstHold!==null?'hold':'clear',
            first, firstHold, counts, rows}
  }
  function spans(rows) {
    const groups=[]
    for (const row of rows) {
      const prev=groups[groups.length-1]
      if(prev && prev.status===row.status && prev.reason===row.reason) prev.end=row.i
      else groups.push({status:row.status, reason:row.reason, start:row.i, end:row.i})
    }
    return groups
  }
  const api={measure,decide,spans,step,size,limit,version}
  if(typeof module==='object' && module.exports) module.exports=api
  else root.FrameCheck=api
})(globalThis)
