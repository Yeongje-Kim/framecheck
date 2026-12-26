/* A whole-recording result must survive inspection of any individual sample. */
(function(root){
  'use strict'
  function summarize(r){
    const {status,first,firstHold,step}=r
    const earlierHold=first!==null && firstHold!==null && firstHold<first
    const target=first??firstHold??0
    const before=first!==null && first>0 ? first-1 : null
    return {status,first,firstHold,earlierHold,target,before,firstMs:first===null?null:first*step}
  }
  function point(r,index){
    if(!Number.isInteger(index)||index<0||index>=r.rows.length)throw new RangeError('Invalid review index')
    const relation=r.first===null?'none':index<r.first?'before':index===r.first?'first':'after'
    return {index,status:r.rows[index].status,relation,ms:index*r.step,
      distance:r.first===null?null:index-r.first}
  }
  // Equality matters. The lower bound must reach the limit for a confirmed issue.
  function gap(row,cutoff){
    const {min,max}=row
    if(!Number.isFinite(cutoff)||cutoff<=0) throw new RangeError('Invalid delay limit')
    if(!Number.isFinite(min)||!Number.isFinite(max)||min<0||max<min||
       row.reason==='future'||row.reason==='unmatched')return {kind:'hold',delta:null}
    if(min>=cutoff)return {kind:'flag',delta:min-cutoff}
    if(max<cutoff)return {kind:'clear',delta:max-cutoff}
    return {kind:'hold',delta:null}
  }
  function limits(r){
    const steps=r.cutoff/r.step
    let peak=null, upperPeak=null, first=null, firstHold=null
    r.rows.forEach((row,i)=>{
      const kind=gap(row,r.cutoff).kind
      if(kind==='hold'&&firstHold===null)firstHold=i
      if(kind==='flag'&&first===null)first=i
      if(Number.isFinite(row.min)&&Number.isFinite(row.max)&&row.min>=0&&row.max>=row.min&&
         row.reason!=='future'&&row.reason!=='unmatched'){
        if(peak===null||row.min>r.rows[peak].min)peak=i
        if(upperPeak===null||row.max>r.rows[upperPeak].max)upperPeak=i
      }
    })
    // Prefer the strongest supported gap. A large uncertainty range can
    // include zero even when a different sample has a clear nonzero gap.
    const target=first??firstHold??(r.rows[peak]?.min>0?peak:upperPeak)
    const possible=first===null&&firstHold===null&&r.rows[upperPeak]?.max>r.rows[target]?.max?upperPeak:null
    return {steps,maxOK:steps-1,peak,upperPeak,possible,target,before:target>0?target-1:null,
      kind:first!==null?'flag':firstHold!==null?'hold':'clear'}
  }
  // Moving the playhead must never change an explicit reviewer selection.
  // A clear or unresolved clip has no confirmed onset to review.
  function observation(r,index,selected=null){
    const viewing=point(r,index)
    if(selected!==null && r.first===null)throw new RangeError('No confirmed problem')
    const choice=selected===null?null:point(r,selected)
    const review=choice===null?null:{
      first_output:choice.index,
      time_ms:choice.ms,
      offset_samples:choice.distance,
      offset_ms:choice.distance*r.step,
      sample_status:choice.status
    }
    return {first:r.first,viewing,selected:choice,review}
  }
  const api={summarize,point,limits,gap,observation}
  if(typeof module==='object' && module.exports) module.exports=api
  else root.FrameReview=api
})(globalThis)
