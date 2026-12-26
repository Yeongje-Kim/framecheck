#!/usr/bin/env node
'use strict'
const {spawnSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const engine = require('./engine.js')
function run(cmd,args) {
  const r = spawnSync(cmd,args,{maxBuffer:16*1024*1024,timeout:60000,windowsHide:true})
  if (r.error) throw r.error
  if(r.status!==0) throw Error(r.stderr.toString().slice(0,500)||'Decoder failed.')
  return r.stdout
}
function digest(file) {
  const hash = createHash('sha256')
  const fd=fs.openSync(file,'r')
  try {
    const buf=Buffer.alloc(1048576)
    for(;;) {
      const n=fs.readSync(fd,buf,0,buf.length,null)
      if(!n) return hash.digest('hex')
      hash.update(buf.subarray(0,n))
    }
  } finally {fs.closeSync(fd)}
}
function load(file) {
  const src=path.resolve(file)
  if(!fs.statSync(src).isFile()) throw Error('Use local files only.')
  const opts=['-v','error','-protocol_whitelist','file','-format_whitelist','mov,matroska,webm,avi']
  const data=JSON.parse(run('ffprobe',[...opts,'-select_streams','v:0','-show_entries',
    'stream=width,height,start_time,duration,sample_aspect_ratio:frame=best_effort_timestamp_time,duration_time',
    '-read_intervals','%+31','-of','json',src]))
  const stream=data.streams?.[0]
  if(!stream || !data.frames?.length) throw Error('No video track.')
  const pts=data.frames.map(f=>Number(f.best_effort_timestamp_time))
  if(pts.some((t,i)=>!Number.isFinite(t)||(i>0 && t<=pts[i-1]))) throw Error('Invalid frame timing.')
  if(Math.abs(pts[0])>.002) throw Error('Rebase both tracks to the same zero origin first.')
  const end=pts.at(-1) + Number(data.frames.at(-1).duration_time || pts.at(-1)-pts.at(-2))
  const duration=Number(stream.duration||end)
  if(!Number.isFinite(duration)||duration<=.05||duration>30.001||!Number.isFinite(end)||Math.abs(end-duration)>.051)
    throw Error('Use a complete clip of up to 30 s with valid timestamps.')
  const sar=(stream.sample_aspect_ratio||'1:1').split(':').map(Number)
  const aspect=stream.width*(sar[0]/sar[1]||1)/stream.height
  const bytes=run('ffmpeg',[...opts,'-xerror','-nostdin','-noautorotate','-i',src,'-map','0:v:0','-an','-vf',
    'fps=fps=20:start_time=0:round=up,scale=64:36:flags=area:in_color_matrix=bt601:out_color_matrix=bt601,format=gray','-frames:v','601','-f','rawvideo','pipe:1'])
  const n=bytes.length/engine.size
  if(!Number.isInteger(n)||n>engine.limit||Math.abs(n-duration*20)>1.01) throw Error('Incomplete decode.')
  const samples=Array.from({length:n},(_,i)=>bytes.subarray(i*engine.size,(i+1)*engine.size))
  return {samples,meta:{file:path.basename(file),sha256:digest(src),width:stream.width,height:stream.height,
           duration,aspect,frames:pts.length,samples:n}}
}
function compare(a,b) {
  if(![a.meta.aspect,b.meta.aspect,a.meta.duration,b.meta.duration].every(v=>Number.isFinite(v) && v>0) ||
     Math.abs(a.meta.aspect/b.meta.aspect-1)>.01 || Math.abs(a.meta.duration-b.meta.duration)>.005)
    throw Error('Match the aspect ratios and durations before comparing.')
  return engine.measure(a.samples,b.samples)
}
if (require.main===module) {
  const args=process.argv.slice(2)
  if(args.includes('--help')||args.length<3||args.length>4||args[0]!=='--aligned') {
    console.error('node check.cjs --aligned reference.mp4 output.mp4 [450]\nConfirm matched start, speed, framing and no pre-roll backlog with --aligned. Outputs JSON. Exit 0 clear, 1 flag, 2 hold, 3 error.')
    process.exitCode=args.length===1 && args[0]==='--help'?0:3
  } else try {
    const a=load(args[1]),b=load(args[2])
    const report=engine.decide(compare(a,b),Number(args[3]??450))
    console.log(JSON.stringify({input:[a.meta,b.meta],alignment:'user asserted',decoder:'ffmpeg, 20 Hz',...report}))
    process.exitCode={clear:0,flag:1,hold:2}[report.status]
  } catch (e) {
    console.error(e.message)
    process.exitCode=3
  }
}
module.exports={load,compare,run,digest}
