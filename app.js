'use strict'
const $=id=>document.getElementById(id)
const el=(name,txt)=>{const item=document.createElement(name);if(txt!==undefined)item.textContent=txt;return item}
const E=window.FrameCheck, db=JSON.parse($('data').textContent)
let ko=location.hash==='#ko', pair=db.examples[0], r, index=0, matching=false, token=0, activeURLs=[], local=null
let selectedOutput=null
const tr=(a,b)=>ko?b:a
const second=i=>fmt(i)
const label=s=>({flag:tr('Delay flagged','문제 지연'),clear:tr('Within limit','허용 범위'),hold:tr('Unresolved','판단 보류')})[s]
const names=()=>({
  fifo:tr('In order · 65 ms load','순서대로 처리 · 65 ms 부하'),latest:tr('Latest first · 65 ms load','최신 우선 · 65 ms 부하'),idle:tr('In order · no added load','순서대로 처리 · 추가 부하 없음'),
  clean:tr('Re-encoded','재인코딩'),freeze:tr('Frozen output','정지'),moving:tr('Moving delay','움직이는 지연'),brief:tr('Single stale sample','표본 한 장 지연'),boundary:tr('At the boundary','경계값'),below:tr('Near the boundary','경계 근처'),short:tr('Short delay','짧은 지연'),lossy:tr('Heavy compression','강한 압축'),
  local:tr('Local TCP','로컬 TCP'),traffic:tr('Munich traffic','뮌헨 교통'),birds:tr('Mockingbirds','흉내지빠귀'),boat:tr('Speedboat','쾌속정')
})
function nameOf(p){
  if(p.user)return tr('Local video pair','내 영상')+' · '+p.out.file
  const [a,b]=p.id.split('-'),v=names()
  return v[a]+' · '+v[b]
}
function menus(){
  const sel=$('example');sel.replaceChildren()
  let group,prefix
  for(const p of [...db.examples,...(local?[local]:[])]){
    const src=p.id.split('-')[0]
    if(prefix!==src){
      group=el('optgroup')
      group.label=src==='local'?tr('Measured on Windows','Windows 실측'):p.user?tr('Browser analysis','브라우저 분석'):names()[src]+tr(' · controlled test',' · 주입 시험')
      sel.append(group);prefix=src
    }
    group.append(new Option(nameOf(p),p.id))
  }
  sel.value=pair.id
}
function blobFor(id){
  const raw=atob($(id).textContent)
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
  return new Blob([bytes],{type:'video/mp4'})
}
const {summarize,limits,gap,observation}=window.FrameReview
const fmt=(i)=> (i*E.step/1000).toFixed(2)+tr(' s','초')
const frames=n=>n+tr(n===1?' sample':' samples','장')
const span=(row,divisor=1)=>row.min===row.max?String(row.min/divisor):row.min/divisor+'–'+row.max/divisor
const usableRow=row=>row.reason!=='unmatched'&&row.reason!=='future'&&Number.isFinite(row.min)
function amount(row){
  if(!usableRow(row))return tr('Unknown gap','차이 미확인')
  const ms=span(row)+' ms'
  return span(row,r.step)+tr(row.max===r.step&&row.min===row.max?' sample':' samples','장')+' · '+ms
}
function explainGap(row){
  const {kind,delta}=gap(row,r.cutoff)
  const many=row.min!==row.max
  if(kind==='hold')return usableRow(row)?
    tr('Possible delays fall on both sides of the limit.','후보에 허용 범위와 문제 지연이 섞여 있어요.'):
    tr('No reliable match. Check the timestamps.','원본 시각 기록이 필요해요.')
  if(row.max===0)return tr('Same time as the source.','원본과 같은 시각이에요.')
  if(delta<0)return tr((many?'At least ':'')+frames(-delta/r.step)+' below the limit.',(many?'최소 ':'')+frames(-delta/r.step)+' 더 늦어야 문제예요.')
  if(delta===0)return tr((many?'Even the shortest delay reaches the limit.':'At the limit. This counts as a problem.'),many?'가장 짧은 지연도 기준에 닿아 문제예요.':'기준에 딱 맞아도 문제 지연이에요.')
  return tr((many?'At least ':'')+frames(delta/r.step)+' over the limit.', '기준보다 '+(many?'최소 ':'')+frames(delta/r.step)+' 더 늦어요.')
}
function inspect(i){
  matching=usableRow(r.rows[i])
  go(i)
  const box=$('summary').getBoundingClientRect()
  if(box.top<0||box.bottom>innerHeight)$('summary').scrollIntoView({block:'start'})
}
// Two independent, paused output previews keep the crossing visible during review.
// Seek with the same offset as the main output, including for imported files.
const previews=new Map()
function releasePreview(id){
  const v=previews.get(id)
  if(!v)return
  v.onloadedmetadata=v.onseeked=v.onerror=null
  v.removeAttribute('src')
  v.load()
  previews.delete(id)
}
function outputPreview(id,i){
  const box=el('span'),v=el('video')
  box.className='still'
  box.setAttribute('aria-hidden','true')
  v.muted=true;v.playsInline=true;v.preload='auto'
  v.setAttribute('aria-hidden','true')
  v.style.visibility='hidden'
  v.onloadedmetadata=()=>seekPreview(v,i)
  v.onseeked=()=>{v.style.visibility='visible'}
  v.onerror=()=>box.replaceChildren(el('small',tr('No preview','미리보기 불가')))
  box.append(v)
  previews.set(id,v)
  v.src=activeURLs[1]
  return box
}
function destination(id,i,title){
  const btn=$(id)
  releasePreview(id)
  btn.hidden=i===null
  btn.replaceChildren()
  if(i===null){btn.onclick=null;delete btn.dataset.target;btn.removeAttribute('aria-current');return}
  const row=r.rows[i]
  btn.dataset.target=i
  btn.className=row.status
  const n=usableRow(row)?span(row,r.step)+tr(row.min===r.step&&row.max===r.step?' sample':' samples','장'):tr('Unknown','미확인')
  const state=({clear:tr('allowed','허용'),flag:tr('problem','문제'),hold:tr('review','보류')})[row.status]
  const text=el('span')
  text.className='jumpLabel'
  text.append(el('b',title),el('span','#'+i+' · '+n+' · '+state))
  btn.append(outputPreview(id,i),text)
  btn.title=fmt(i)+' · '+amount(row)+' · '+label(row.status)
  btn.onclick=()=>inspect(i)
}
function showResult(){
  const s=summarize(r), {target,before,steps,maxOK,upperPeak,possible}=limits(r)
  const flagged=s.status==='flag', held=s.status==='hold'
  const hasRange=!flagged&&!held&&(possible!==null||r.rows[target].max!==r.rows[target].min)
  const zero=!flagged&&!held&&r.rows[upperPeak].max===0
  $('summary').className=s.status
  $('scope').textContent=tr('Whole video','영상 전체')
  $('verdict').textContent=label(s.status)
  $('okRule').textContent=tr('Allowed · ','허용 범위 · ')+(maxOK?'0–':'')+maxOK+tr(' samples (< '+r.cutoff+' ms)','장 ('+r.cutoff+' ms 미만)')
  $('badRule').textContent=tr('Problem · '+steps+'+ samples (≥ '+r.cutoff+' ms)','문제 지연 · '+steps+'장부터 ('+r.cutoff+' ms 이상)')
  $('whenLabel').textContent=flagged?tr('First confirmed problem','처음 문제가 확인된 시점'):
    held?tr('First unresolved output','처음 판단을 보류한 시점'):tr('All '+r.rows.length+' samples checked','출력 '+r.rows.length+'장 모두 기준 미만')
  $('when').replaceChildren()
  if(flagged||held)$('when').append(el('b',tr('Output #','출력 #')+target),el('span',fmt(target)))
  else $('when').textContent=zero?tr('No gap measured','시간 차이 없음'):
    hasRange?tr('Output #','출력 #')+target+' · '+amount(r.rows[target]):
    tr('Peak gap ','가장 큰 차이 ')+amount(r.rows[target])
  destination('before',before,tr('View prior output','직전 장면 보기'))
  destination('jump',target,flagged?s.earlierHold?tr('View first confirmed','첫 확인 장면 보기'):tr('View first problem','첫 문제 장면 보기'):
    held?tr('Review unknown','보류 장면 보기'):zero?tr('View first frame','첫 장면 보기'):
    hasRange?tr('View this gap','이 장면 비교하기'):tr('View largest gap','가장 큰 차이 보기'))
  $('warning').hidden=s.firstHold===null&&possible===null
  $('early').hidden=held
  if(s.firstHold!==null){
    $('uncertain').textContent=s.earlierHold?
      tr('Earlier samples are unresolved. The problem may have started sooner.','앞에 보류된 장면이 있어 실제 문제는 더 일찍 시작됐을 수 있습니다.'):
      held?tr('Check the source timing before deciding.','기준 이상인지 확인하려면 원본 시각 기록이 필요합니다.'):
      tr(r.counts.hold+' other samples still need review.','별도로 확인해야 할 장면이 '+r.counts.hold+'장 있습니다.')
    $('early').textContent=tr('Review #','보류 #')+s.firstHold+tr('',' 보기')
    $('early').onclick=()=>inspect(s.firstHold)
  }
  if(possible!==null){
    $('uncertain').textContent=tr('Another scene has several possible matches. All are within the limit.',
      '비슷한 원본이 여러 개 있는 장면도 모두 허용 범위예요.')
    $('early').textContent=tr('View range #','후보 #')+possible+' · '+amount(r.rows[possible])+tr('',' 보기')
    $('early').onclick=()=>inspect(possible)
  }
  const ratio=target/Math.max(1,r.rows.length-1)
  const mark=flagged?tr('First confirmed','첫 문제 확인'):held?tr('Check','보류'):zero?tr('Start','시작'):hasRange?tr('Compare','비교 장면'):tr('Largest gap','가장 큰 차이')
  $('marker').replaceChildren(el('b',mark+' #'+target))
  $('marker').className=s.status
  $('marker').style.left=ratio*100+'%'
  $('marker').style.setProperty('--shift',(-100*ratio)+'%')
}
function relativeTime(position){
  const n=Math.abs(position.distance)
  if(!n)return tr('Same as suggested','제안과 같은 위치')
  return frames(n)+' · '+fmt(n)+(position.distance>0?tr(' later',' 뒤'):tr(' earlier',' 앞'))
}
function renderChoice(view){
  const {first,selected,viewing}=view
  $('onset').hidden=$('onVideo').hidden=first===null
  if(first===null){
    for(const id of ['proposal','proposalTime','viewing','viewingDelta','selected','selectedDelta','onVideo'])$(id).textContent=''
    $('clearChoice').hidden=true
    return
  }
  const atFirst=viewing.relation==='first'
  const title=tr('First confirmed #','첫 확인 #')+first
  $('onVideo').className=atFirst?'atFirst':''
  $('onVideo').textContent=atFirst?title:
    title+' · '+frames(Math.abs(viewing.distance))+(viewing.distance>0?tr(' later',' 뒤'):tr(' earlier',' 앞'))
  $('proposal').textContent='#'+first
  $('proposalTime').textContent=tr('First confirmed · ','첫 문제 확인 · ')+fmt(first)
  $('viewing').textContent='#'+viewing.index
  $('viewingDelta').textContent=relativeTime(viewing)
  const number=selected?'#'+selected.index:tr('Not set','미선택')
  const delta=selected?relativeTime(selected)+(selected.status==='flag'?'':' · '+label(selected.status)):
    tr('Choose where the problem began.','처음 문제가 된 출력을 골라주세요.')
  // Only announce a change of answer. Ordinary playback is silent.
  if($('selected').textContent!==number)$('selected').textContent=number
  if($('selectedDelta').textContent!==delta)$('selectedDelta').textContent=delta
  $('choice').className=selected?(selected.distance?'different':'same'):''
  $('useFirst').setAttribute('aria-pressed',String(selected?.index===first))
  $('useCurrent').setAttribute('aria-pressed',String(!atFirst&&selected?.index===viewing.index))
  $('clearChoice').hidden=!selected
  $('clearChoice').setAttribute('aria-label',tr('Clear my first output','첫 위치 선택 취소'))
}
function chooseOutput(i){
  if(r.first===null)return
  pause()
  const view=observation(r,index,i)
  selectedOutput=i
  renderChoice(view)
  if(i===null)$('useFirst').focus()
}
function describePoint(row,where){
  const i=where.index
  $('sample').textContent=tr('Viewing output #','현재 출력 #')+i
  $('state').className=where.status
  $('state').textContent=label(where.status)
  $('age').textContent=amount(row)
  $('why').className=where.status
  $('why').textContent=explainGap(row)
  $('compactWhy').textContent=$('why').textContent
  $('compactPlace').textContent=$('sample').textContent
  $('compactAge').className=where.status
  $('compactAge').textContent=label(where.status)+(row.min===null?'':' · '+$('age').textContent)
  $('relative').textContent=where.relation==='first'?tr('First confirmed problem in this video.','문제가 처음 확인된 장면입니다.'):
    where.relation!=='none'?tr(relativeTime(where)+' than the first confirmed problem (#'+r.first+').','첫 문제 확인 위치 #'+r.first+'보다 '+relativeTime(where)+'입니다.'):
    r.firstHold!==null?tr('The video still needs review.','영상 전체 판정은 보류입니다.'):tr('Every output is below the limit.','영상 전체가 기준 미만입니다.')
  let message=''
  if(row.reason==='unmatched')message=tr('No close source image. Check cropping, compression and timing.','일치하는 장면이 없습니다. 잘림, 압축과 녹화 시작 시각을 확인하세요.')
  else if(row.reason==='future')message=tr('A later source image is closer. Check synchronization.','더 나중에 나온 원본 화면이 비슷합니다. 두 영상의 시계를 확인하세요.')
  else if(row.count>1){
    message=tr(row.count+' possible matches between source #'+row.oldest+' and #'+row.newest+'. ',
      '원본 #'+row.oldest+'~#'+row.newest+' 사이에 비슷한 장면이 '+row.count+'개 있습니다. ')
    if(row.reason==='ambiguous')message+=tr('The range crosses the limit.','기준 이상인지 확정할 수 없습니다.')
    if(matching)message+=tr(' Showing closest match #',' 지금 보는 원본 후보는 #')+row.nearest+tr('.','입니다.')
  }else{
    const frames=i-row.nearest
    message=frames===0?tr('Matches the source at the same time.','같은 시각의 원본과 일치합니다.'):
      tr('Source #'+row.nearest+' ('+fmt(row.nearest)+') appears '+frames+' sample'+(frames===1?'':'s')+' later in the output.',
        '원본 #'+row.nearest+'('+fmt(row.nearest)+') 장면이 출력에서 '+frames+'장 늦게 보입니다.')
  }
  $('detail').textContent=message
  $('logged').textContent=pair.record?tr('Independent log · ','별도 기록 · ')+pair.record[i][2]+' ms':''
}
let playing=null
function pause(){
  clearInterval(playing)
  playing=null
  $('play').textContent=tr('Slow replay','느린 재생')
}
function selectPair(p){
  pause()
  pair=p;matching=false
  $('problem').textContent=''
  releasePreview('before');releasePreview('jump')
  for(const url of activeURLs)URL.revokeObjectURL(url)
  activeURLs=(p.user?p.files:[blobFor(p.a),blobFor(p.b)]).map(f=>URL.createObjectURL(f))
  for(const [k,id] of ['ref','out'].entries()){
    const v=$(id)
    v.onloadedmetadata=()=>paint()
    v.onerror=()=>{$('problem').textContent=tr('This browser cannot preview this video.','이 브라우저에서는 영상을 표시할 수 없습니다.')}
    v.src=activeURLs[k]
  }
  menus()
  if(Number($('cutoff').value)>=p.samples.length*50)$('cutoff').value='50'
  for(const opt of $('cutoff').options) opt.disabled=Number(opt.value)>=p.samples.length*50
  refresh(true)
}
function seekPreview(v,i){
  if(v.readyState>=1) {
    const t=Math.min(v.duration-.0001,i*.05+(pair.user ? .002 : .017))
    if(Math.abs(v.currentTime-t)>.0005) v.currentTime=t
  }
}
function paint(){
  const row=r.rows[index], usable=usableRow(row)
  if(!usable)matching=false
  const left=matching?row.nearest:index
  $('refLabel').textContent=matching?tr('Closest source','가장 비슷한 원본'):tr('Source · same time','같은 시각의 원본')
  $('rt').textContent='#'+left+' · '+fmt(left)
  $('ot').textContent='#'+index+' · '+fmt(index)
  seekPreview($('ref'),left);seekPreview($('out'),index)
  for(const id of ['before','jump']){
    const btn=$(id)
    if(!btn.hidden)btn.setAttribute('aria-current',String(+btn.dataset.target===index))
  }
  const comparing=matching?
    tr('Comparing output #'+index+' with source #'+left+'.','출력 #'+index+'에 맞춘 원본 #'+left+' 비교 중'):
    tr('Choose a scene to see the closest source, if available.','장면을 누르면 가장 비슷한 원본을 찾아 보여줘요.')
  if($('hint').textContent!==comparing)$('hint').textContent=comparing
  $('match').disabled=!usable
  $('match').setAttribute('aria-pressed',String(matching))
  $('match').textContent=!usable?tr('No match','원본 미확인'):matching?tr('Restore same time','같은 시각으로 복귀'):tr('Find matching source','비슷한 원본 찾기')
  $('scrub').value=index
  $('scrub').setAttribute('aria-valuetext','#'+index+' · '+second(index)+', '+label(row.status))
  $('position').textContent='#'+index+' / #'+(r.rows.length-1)
  $('back').disabled=index===0
  $('forward').disabled=index===r.rows.length-1
  const view=observation(r,index,selectedOutput)
  describePoint(row,view.viewing)
  renderChoice(view)
  for(const btn of $('events').children)btn.setAttribute('aria-current',String(+btn.dataset.start<=index&&index<=+btn.dataset.end))
}
function go(i){pause();index=Math.min(Math.max(0,i),r.rows.length-1);paint()}
function refresh(reset=false){
  r=E.decide(pair.samples,Number($('cutoff').value))
  const dest=limits(r).target
  if(reset){matching=false;selectedOutput=null}
  showResult()
  const spans=E.spans(r.rows)
  $('scrub').max=r.rows.length-1
  $('tone').replaceChildren();$('events').replaceChildren()
  for(const {status,start,end} of spans){
    const block=el('i');block.className=status;block.style.flex=String(end-start+1);$('tone').append(block)
    if(status==='clear')continue
    const btn=el('button');btn.className=status
    const range='#'+start+(end>start?'–'+end:'')
    btn.append(el('span',label(status)+' '+range),el('span',fmt(start)))
    btn.setAttribute('aria-label',label(status)+' '+range+' · '+fmt(start))
    btn.dataset.start=start;btn.dataset.end=end
    btn.onclick=()=>inspect(start)
    $('events').append(btn)
  }
  for(const [k,id] of [['flag','nf'],['clear','nc'],['hold','nh']]){
    $(id).className=k;$(id).textContent=label(k)+' '+r.counts[k]
  }
  $('length').textContent=second(r.rows.length)+' · 20 Hz'
  $('partial').textContent=spans.every(v=>v.status==='clear')?tr('No intervals to check.','다시 볼 구간이 없습니다.'):tr('Select an interval to view its start.','구간을 누르면 첫 장면으로 이동합니다.')
  $('back').setAttribute('aria-label',tr('Previous sample, back 50 ms','이전 장면, 50 ms 전'))
  $('forward').setAttribute('aria-label',tr('Next sample, forward 50 ms','다음 장면, 50 ms 후'))
  $('scrub').setAttribute('aria-label',tr('Output position','출력 위치'))
  $('comparison').setAttribute('aria-label',tr('Compare source and output','원본과 출력 비교'))
  $('desc').textContent=pair.user?tr('Local browser estimate. Frame seeks may differ from FFmpeg. Clock alignment was confirmed by the reviewer.','브라우저 추정치입니다. FFmpeg와 탐색 결과가 다를 수 있습니다. 동기화는 사용자가 확인했습니다.'):
    pair.record?tr('Live-action traffic sent over local TCP. Both views were sampled from logged playback. The independent log measures source-index gaps, excluding physical display time.','실사 영상을 로컬 TCP로 전송했습니다. 두 화면은 기록된 재생 상태에서 추출했습니다. 별도 기록은 원본 번호 차이로 물리적 표시 시간은 포함하지 않습니다.'):
    tr('Controlled test on external footage. We inserted the timing change before encoding. The detector only reads the two videos.','외부 실사 영상의 인코딩 전에 시간 조건을 설정했습니다. 판정에는 두 영상만 사용합니다.')
  $('provenance').textContent=pair.ref.file+' + '+pair.out.file+' · '+(pair.user?tr('Browser seeks','브라우저 탐색'):tr('Saved FFmpeg measurements','저장된 FFmpeg 측정값'))
  $('recheck').hidden=Boolean(pair.user)
  $('policy').hidden=!pair.record
  if(pair.record){
    const gaps=pair.record.map(rec=>rec[2]),peak=Math.max(...gaps)
    const latest=pair.id==='local-latest', idle=pair.id==='local-idle'
    $('queueInfo').textContent=tr(
      'Run 1 · '+pair.skipped+' skipped before decode, '+pair.late+' delivered after the 8 s window.',
      '1차 실측 · 디코딩 전 '+pair.skipped+'장 생략, 8초 관측 종료 후 '+pair.late+'장 도착.')
    $('swap').textContent=latest?tr('Compare in order','순서대로 처리와 비교'):
      idle?tr('Add 65 ms load','65 ms 부하 적용'):tr('Compare latest first','최신 우선과 비교')
    $('swap').onclick=()=>{const before=index;selectPair(db.examples[latest||idle?0:1]);go(before)}
    $('peak').textContent=tr('View log peak · ','기록상 최대 차이 보기 · ')+peak.toLocaleString('en-US')+' ms'
    $('peak').onclick=()=>go(gaps.indexOf(peak))
  }
  go(reset?dest:index)
}
function renderInfo(){
  $('metrics').replaceChildren()
  for(const [key,title] of [['bounds','FrameCheck'],['nearest',tr('Closest frame','최근접 한 장')],['freeze',tr('FFmpeg freeze','FFmpeg 정지')]]){
    const x=db.benchmark.summary[key],row=el('tr')
    for(const val of [title,x.tp,x.fp,x.holdPositive+x.holdNegative,x.exact])row.append(el('td',val))
    $('metrics').append(row)
  }
  const x=db.benchmark.summary.bounds
  $('workload').textContent=tr('Reviewing flags and unresolved samples keeps '+x.included+' of '+x.positives+' delayed samples in a queue of '+x.review+' out of 3,840. This measures queue size. Human time savings remain a separate question.',
    '전체 3,840개 중 지연·보류 '+x.review+'개를 남기면 지연 표본 '+x.positives+'개 중 '+x.included+'개가 포함됩니다. 검토 목록의 크기이며 사람의 소요 시간은 별도 측정 대상입니다.')
  $('localSummary').textContent=tr('The same 65 ms processing load produced a peak gap of 2,250 ms in order and 150 ms with latest-first decoding across three runs. Latest-first skipped 123 of 480 frames before decoding.',
    '65 ms 처리 부하에서 3회 최대 격차는 순서대로 처리할 때 2,250 ms, 최신 우선일 때 150 ms였습니다. 최신 우선은 디코딩 전에 480장 중 123장을 생략했습니다.')
  $('credits').replaceChildren()
  for(const s of db.sources){
    const p=el('p'),a=el('a',s.title),b=el('a',s.license)
    a.href=s.source;b.href=s.licenseUrl
    p.append(a,' · '+s.author+' · ',b,' · 480 × 270, 20 fps, 8 s')
    $('credits').append(p)
  }
}
function download(csv=false){
  const {review}=observation(r,index,selectedOutput)
  const columns=['i','time_ms','status','min','max','count','oldest','newest','nearest','error','reason','limit_ms','log_gap_ms']
  if(review)columns.push('review_first_output')
  const txt=csv?[columns.join(','),...r.rows.map(row=>{
    const v={...row,time_ms:row.i*E.step,limit_ms:r.cutoff,log_gap_ms:pair.record?.[row.i][2]}
    if(row.i===review?.first_output)v.review_first_output=1
    return columns.map(k=>v[k]??'').join(',')
  })].join('\r\n'):JSON.stringify({id:pair.id,inputs:[pair.ref,pair.out],decoder:pair.user?'browser seek estimate':'FFmpeg',
    alignment:pair.user?'confirmed by user':'paired experiment',units:'ms',record:pair.record??null,
    recordColumns:['source_id','output_id','source_gap_ms'],...r,...(review?{review}:{})},null,2)
  const a=el('a')
  a.download='FrameCheck-'+pair.id+'-'+r.cutoff+(csv?'.csv':'.json')
  a.href=URL.createObjectURL(new Blob([txt],{type:csv?'text/csv':'application/json'}))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

function waitEvent(v,type,id){
  return new Promise((yes,no)=>{
    const timer=setTimeout(fail,12000)
    function release(){clearTimeout(timer);v.removeEventListener(type,ready);v.removeEventListener('error',fail)}
    function ready(){release();if(id!==token)no(Error('Cancelled'));else yes()}
    function fail(){release();no(Error(tr('Video seek failed. Try a short H.264 MP4.','영상을 읽지 못했습니다. 짧은 H.264 MP4를 사용하세요.')))}
    v.addEventListener(type,ready);v.addEventListener('error',fail)
  })
}
function signature(v,ctx){
  ctx.drawImage(v,0,0,320,180)
  const a=ctx.getImageData(0,0,320,180).data
  const luma=new Uint8Array(E.size)
  for(let y=0;y<36;y++)for(let x=0;x<64;x++){
    let total=0
    for(let k=0;k<5;k++)for(let j=0;j<5;j++){
      const p=((y*5+k)*320+x*5+j)*4
      total+=a[p]*77+a[p+1]*150+a[p+2]*29
    }
    luma[y*64+x]=Math.round(total/6400)
  }
  return luma
}
async function analyze(files,replay=false){
  const id=++token
  const tracks=files.map(()=>el('video'))
  const urls=files.map(f=>URL.createObjectURL(f))
  $('form').hidden=true
  $('meter').hidden=false;$('meter').value=0
  $('progress').textContent=tr('Reading both tracks…','영상 두 개를 읽고 있습니다…')
  try{
    await Promise.all(tracks.map((v,k)=>{
      v.muted=true;v.playsInline=true;v.preload='auto'
      const p=waitEvent(v,'loadeddata',id)
      v.src=urls[k]
      return p
    }))
    const [a,b]=tracks
    if(tracks.some(v=>!Number.isFinite(v.duration)||v.duration<.11||v.duration>30.001||!v.videoWidth||!v.videoHeight))
      throw Error(tr('Use playable clips between 0.11 and 30 seconds.','0.11~30초 길이의 재생 가능한 영상을 선택하세요.'))
    if(Math.abs(a.duration-b.duration)>.005||Math.abs(a.videoWidth*b.videoHeight/(b.videoWidth*a.videoHeight)-1)>.01)
      throw Error(tr('Durations or aspect ratios differ. Align both videos first.','길이나 화면 비율이 다릅니다. 먼저 두 영상을 맞추세요.'))
    const n=Math.ceil((Math.min(a.duration,b.duration)-.002)*20)
    if(n*50<=Number($('cutoff').value))throw Error(tr('Choose a lower limit or longer recordings.','지연 기준을 낮추거나 더 긴 영상을 선택하세요.'))
    const c=el('canvas');c.width=320;c.height=180
    const ctx=c.getContext('2d',{willReadFrequently:true})
    const frames=[[],[]]
    for(let i=0;i<n;i++){
      await Promise.all(tracks.map(v=>{
        const p=waitEvent(v,'seeked',id)
        v.currentTime=i*.05+.002
        return p
      }))
      if(id!==token)return
      tracks.forEach((v,k)=>frames[k].push(signature(v,ctx)))
      $('meter').value=(i+1)/n
      $('progress').textContent=tr('Comparing samples ','표본 비교 중 ')+(i+1)+' / '+n
    }
    const meta=k=>({file:files[k].name,width:tracks[k].videoWidth,height:tracks[k].videoHeight,
      duration:tracks[k].duration,samples:n,bytes:files[k].size})
    const result={id:'browser',user:true,ref:meta(0),out:meta(1),files,samples:E.measure(...frames)}
    const previous=r
    local=result
    $('modal').close()
    selectPair(local)
    if(replay){
      const changed=r.rows.filter((v,i)=>v.status!==previous.rows[i]?.status).length+Math.max(0,previous.rows.length-r.rows.length)
      $('problem').textContent=tr('Browser versus saved FFmpeg result · '+changed+' sample labels differ. For repeatable results use the CLI.',
        '브라우저와 저장된 FFmpeg 결과의 판정 차이 '+changed+'개. 동일한 조건으로 재현하려면 명령줄 도구를 사용하세요.')
    }
    $('example').scrollIntoView({block:'nearest'})
  }catch(err){
    if(id===token){$('progress').textContent=err.message;$('meter').hidden=true;$('form').hidden=false}
  }finally{
    tracks.forEach((v,k)=>{v.removeAttribute('src');v.load();URL.revokeObjectURL(urls[k])})
  }
}
$('form').onsubmit=ev=>{
  ev.preventDefault();analyze([$('inputA').files[0],$('inputB').files[0]])
}
$('open').onclick=()=>{
  pause()
  $('form').reset();$('form').hidden=false;$('meter').hidden=true;$('progress').textContent=''
  $('modal').showModal()
}
$('recheck').onclick=()=>{
  pause()
  $('modal').showModal()
  analyze([new File([blobFor(pair.a)],pair.ref.file,{type:'video/mp4'}),new File([blobFor(pair.b)],pair.out.file,{type:'video/mp4'})],true)
}
$('close').onclick=()=>$('modal').close()
$('modal').onclose=()=>{token++}
$('play').onclick=()=>{
  if(playing!==null)return pause()
  matching=false;paint()
  if(index>=r.rows.length-1)go(0)
  $('play').textContent=tr('Pause','일시정지')
  playing=setInterval(()=>{
    if(index>=r.rows.length-1)return pause()
    if(!$('ref').seeking&&!$('out').seeking){index++;paint()}
  },200)
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
$('back').onclick=()=>go(index-1)
$('forward').onclick=()=>go(index+1)
$('match').onclick=()=>{pause();matching=!matching;paint()}
$('useFirst').onclick=()=>chooseOutput(r.first)
$('useCurrent').onclick=()=>chooseOutput(index)
$('clearChoice').onclick=()=>chooseOutput(null)
$('scrub').oninput=()=>go(Number($('scrub').value))
$('json').onclick=()=>download()
$('csv').onclick=()=>download(true)
$('jsonMobile').onclick=$('json').onclick
$('csvMobile').onclick=$('csv').onclick
$('example').onchange=()=>selectPair([...db.examples,local].find(p=>p?.id===$('example').value))
for(let ms=50;ms<=3000;ms+=50)$('cutoff').append(new Option(ms+' ms',String(ms)))
$('cutoff').value='450'
$('cutoff').onchange=()=>refresh(true)
$('compare').onclick=()=>{
  const i=index,wasLocal=pair.record
  $('cutoff').value='450'
  selectPair(db.examples[pair.id==='local-fifo'?1:0])
  if(wasLocal)go(i)
  $('example').scrollIntoView({block:'center'})
}
const translate=Array.from(document.querySelectorAll('[data-ko]')).map(n=>[n,n.textContent])
function translateUI(){
  document.documentElement.lang=ko?'ko':'en'
  document.title=tr('FrameCheck · Video delay review','FrameCheck · 영상 지연 검토')
  for(const [n,en] of translate)n.textContent=tr(en,n.dataset.ko)
  $('lang').textContent=tr('한국어','English')
  $('lang').lang=ko?'en':'ko'
  $('trialLink').hash=ko?'ko':''
  renderInfo()
}
$('lang').onclick=()=>{
  ko=!ko;translateUI();menus();refresh()
}
translateUI()
selectPair(pair)
