// Camera-only expression response. Never retain a frame or a point cloud.
// The tracker reports normalized x and y in different units on a 4:3 feed.
const unit=x=>Math.max(0,Math.min(1,x))
function ramp(a,b,x){
 const t=unit((x-a)/(b-a))
 return t*t*(3-2*t)
}
const right=[33,133,160,144,159,145,158,153]
const left=[362,263,385,380,386,374,387,373]
const lips=[61,291,82,87,13,14,312,317]

// Mean perpendicular separation divided by corner distance. The middle
// pair gets twice the weight. Rotating or scaling the face preserves it.
function gap(points,indices,aspect){
 const [a,b,c,d,e,f,g,h]=indices.map(i=>points[i])
 if(!a||!b||!c||!d||!e||!f||!g||!h)return null
 const x=b.x-a.x,y=(b.y-a.y)*aspect,span=x*x+y*y
 if(!(span>1e-5))return null
 const dist=(u,v)=>Math.abs(x*(u.y-v.y)*aspect-y*(u.x-v.x))
 const ratio=(dist(c,d)+2*dist(e,f)+dist(g,h))/(4*span)
 return Number.isFinite(ratio)&&ratio<=1.2?ratio:null
}
// Compare mouth width with an independent scale on the same face. Curl
// measures how far the centre is below the corners, independent of roll.
function corners(points,aspect){
 const [l,r,a,b,u,d]=[33,263,61,291,13,14].map(i=>points[i])
 if(!l||!r||!a||!b||!u||!d)return {}
 const across=Math.hypot(r.x-l.x,(r.y-l.y)*aspect)
 const x=b.x-a.x,y=(b.y-a.y)*aspect,span=Math.hypot(x,y)
 const width=span/across
 const curl=((u.y+d.y-a.y-b.y)*aspect*x-(u.x+d.x-a.x-b.x)*y)/(2*span*span)
 return width>.18&&width<1&&Math.abs(curl)<.5?{width,curl}:{}
}
// Project each iris onto its own eye-corner axis, not the camera frame.
// This removes scale, image aspect and head roll from the eye movement.
function iris(points,indices,center,aspect,mirror,axes){
 const [a,b]=indices.map(i=>points[i]),c=points[center]
 if(!a||!b||!c)return {}
 const dx=b.x-a.x,dy=(b.y-a.y)*aspect,span=dx*dx+dy*dy
 if(!(span>1e-5))return {}
 const x=c.x-(a.x+b.x)/2,y=(c.y-(a.y+b.y)/2)*aspect
 const length=Math.sqrt(span),ax=axes?.x??dx/length,ay=axes?.y??dy/length
 const u=(x*ax+y*ay)/length,v=(y*ax-x*ay)/length
 if(!Number.isFinite(u)||!Number.isFinite(v)||Math.abs(u)>.52||Math.abs(v)>.45)return {}
 return {x:u*(mirror?-1:1),y:-v}
}
// The two commissures relative to the inner-lip centre and the face axis.
// Positive means the corner rises. Use the full face axis so head roll
// does not become an asymmetric expression.
function lipCorners(points,aspect,axes,mirror){
 const [l,r,u,d]=[61,291,13,14].map(i=>points[i])
 if(!axes||!l||!r||!u||!d)return {}
 const span=Math.hypot(r.x-l.x,(r.y-l.y)*aspect)
 if(!(span>.01))return {}
 const mid={x:(u.x+d.x)/2,y:(u.y+d.y)/2}
 const rise=p=>((p.x-mid.x)*axes.y-(p.y-mid.y)*aspect*axes.x)/span
 const a=rise(l),b=rise(r)
 if(![a,b].every(x=>Number.isFinite(x)&&Math.abs(x)<.5))return {}
 return {cornerL:mirror?b:a,cornerR:mirror?a:b}
}
export function measureFace(points,width,height,mirror=true,sample){
 if(!points?.length||!(width>0&&height>0))return null
 const aspect=height/width
 // Use the same side assignment as computeEyeAndGazeParams.
 const ax=points[263]?.x-points[33]?.x,ay=(points[263]?.y-points[33]?.y)*aspect
 const len=Math.hypot(ax,ay),axes=len>.01?{x:ax/len,y:ay/len}:null
 const l=iris(points,mirror?right:left,mirror?468:473,aspect,mirror,axes)
 const r=iris(points,mirror?left:right,mirror?473:468,aspect,mirror,axes)
 const eyeSpan=(a,b)=>points[a]&&points[b]&&len>.01?Math.hypot(points[b].x-points[a].x,(points[b].y-points[a].y)*aspect)/len:undefined
 const m={eyeL:gap(points,mirror?right:left,aspect),eyeR:gap(points,mirror?left:right,aspect),
  irisLX:l.x,irisLY:l.y,irisRX:r.x,irisRY:r.y,
  spanL:eyeSpan(mirror?33:362,mirror?133:263),
  spanR:eyeSpan(mirror?362:33,mirror?263:133),
  lip:gap(points,lips,aspect),...corners(points,aspect),...lipCorners(points,aspect,axes,mirror)}
 if(sample&&axes&&Math.min(m.eyeL,m.eyeR)>.07&&Number.isFinite(m.irisLX)&&Number.isFinite(m.irisRX))sample(points,width,height,axes,mirror,m)
 return m
}

// At a shallow vertical angle the tracker can place the iris almost at
// the centre of the visible slit. Compare the lower iris with the adjacent
// sclera in each eye. Only two scalar contrasts per eye enter calibration.
function eyeContrast(pixels,offset,pupil,row){
 const band=(cx,half)=>{
  let sum=0,weight=0
  for(let j=Math.max(0,Math.floor(row-5));j<Math.min(32,row+5);j++){
   const wy=Math.max(0,5-Math.abs(j+.5-row))
   for(let k=Math.max(0,Math.floor(cx-half));k<Math.min(48,cx+half);k++){
    const w=wy*Math.max(0,half-Math.abs(k+.5-cx))
    sum+=w*pixels[4*(j*96+offset+k)+1]
    weight+=w
   }
  }
  return sum/weight
 }
 const low=25+band(11,5),high=25+band(37,5)
 return {vertical:Math.log((25+band(pupil,8))/(.5*(low+high))),horizontal:Math.log(high/low)}
}
export function createIrisSampler(video){
 let ctx,disabled=false
 return (points,width,height,axes,mirror,m)=>{
  if(disabled)return
  const patches=[]
  for(const pair of [right,left]){
   const [a,b,,,t,l]=pair.map(i=>points[i])
   const span=Math.hypot((a.x-b.x)*width,(a.y-b.y)*height)
   if(!(span>=18))return
   const x=.5*(a.x+b.x)*width,y=.5*(a.y+b.y)*height
   const c=48*axes.x/span,s=48*axes.y/span
   const row=20+((.38*t.y+.62*l.y)*height-y)*c-((.38*t.x+.62*l.x)*width-x)*s
   const side=(pair===right)===mirror?'L':'R'
   const pupil=24+(mirror?-48:48)*m['iris'+side+'X']
   if(!(row>=5&&row<=27&&pupil>=8&&pupil<=40))return
   const offset=patches.length*48
   patches.push({c,s,tx:offset+24-c*x-s*y,ty:20+s*x-c*y,offset,pupil,row,side})
  }
  try{
   if(!ctx){
    const canvas=document.createElement('canvas')
    canvas.width=96;canvas.height=32
    ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
    if(!ctx){disabled=true;return}
   }
   for(const {offset,c,s,tx,ty} of patches){
    ctx.save()
    try{
     ctx.beginPath();ctx.rect(offset,0,48,32);ctx.clip()
     ctx.setTransform(c,-s,s,c,tx,ty)
     ctx.drawImage(video,0,0)
    }finally{ctx.restore()}
   }
   const {data}=ctx.getImageData(0,0,96,32)
   for(const {offset,pupil,row,side} of patches){
    const {vertical,horizontal}=eyeContrast(data,offset,pupil,row)
    m['contrast'+side]=vertical
    m['balance'+side]=mirror?horizontal:-horizontal
   }
  }catch(e){
   // A restricted canvas or a temporarily unavailable frame must not stop
   // normal landmark-based tracking, winks, or speech.
   if(e.name!=='InvalidStateError')disabled=true
  }finally{ctx?.clearRect(0,0,96,32)}
 }
}

// Hold only recent scalar measurements. Ignore a short blink or a word
// just before calibration and count each camera exposure once.
const typical=Object.freeze({eyeL:.205,eyeR:.205,lip:0})
const relaxed=m=>m.eyeL>=.065&&m.eyeR>=.065&&m.lip!=null&&m.lip<=.05&&Math.max(m.blinkL??0,m.blinkR??0)<.72&&
 Math.min(m.eyeL,m.eyeR)>.55*Math.max(m.eyeL,m.eyeR)
function estimate(usable){
 const quantile=(k,q)=>{
  const values=usable.map(m=>m[k]).filter(Number.isFinite).sort((a,b)=>a-b)
  return values[Math.round((values.length-1)*q)]
 }
 return {eyeL:Math.min(.34,quantile('eyeL',.60)),eyeR:Math.min(.34,quantile('eyeR',.60)),
  lip:Math.min(.03,quantile('lip',.25)),width:quantile('width',.5),curl:quantile('curl',.5),
  pucker:quantile('pucker',.5),funnel:quantile('funnel',.5),
  spanL:quantile('spanL',.5),spanR:quantile('spanR',.5),
  angleX:quantile('angleX',.5),angleY:quantile('angleY',.5),
  irisLX:quantile('irisLX',.5),irisLY:quantile('irisLY',.5),
  irisRX:quantile('irisRX',.5),irisRY:quantile('irisRY',.5),
  gazeX:quantile('gazeX',.5),gazeY:quantile('gazeY',.5),
  rawLookX:quantile('rawLookX',.5),rawLookY:quantile('rawLookY',.5),
  rawSmile:quantile('rawSmile',.5),rawJaw:quantile('rawJaw',.5),
  contrastL:quantile('contrastL',.5),contrastR:quantile('contrastR',.5),
  blinkL:quantile('blinkL',.5),blinkR:quantile('blinkR',.5),form:quantile('form',.5),
  ...Object.fromEntries(['cornerL','cornerR','smileL','smileR','frownL','frownR','stretch','rawPucker','rawFunnel','rawPress','rawUpper','rawLower','rawMouthX'].map(k=>[k,quantile(k,.5)]))}
}
export function createCalibration(){
 let history=[],reference=typical,manual=false,closedSession=null
 function clear(){
  history=[];closedSession=null
  if(!manual)reference=typical
 }
 function observe(m,time,frame,params={}){
  if(!m||!Number.isFinite(frame)||history.at(-1)?.frame===frame)return
  const angleX=params.ParamAngleX??0,angleY=params.ParamAngleY??0
  const frontal=Math.abs(angleX)<18&&Math.abs(angleY)<40
  const quiet=relaxed(m)&&m.lip<=.03&&frontal&&
   (params.ParamMouthOpenY??0)<.17&&(params.ParamMouthForm??0)<.4&&(m.curl??0)<.06
  history.push({...m,time,frame,quiet,frontal,angleX,angleY,pucker:params.ParamMouthPucker,funnel:params.ParamMouthFunnel,form:params.ParamMouthForm,gazeX:params.ParamEyeBallX,gazeY:params.ParamEyeBallY})
  if(closedSession&&time>=closedSession.start&&time-closedSession.start<=5000&&Math.abs(angleX-(reference.angleX??0))<15&&Math.abs(angleY-(reference.angleY??0))<15){
   closedSession.samples.push(history.at(-1))
   if(closedSession.samples.length>300)closedSession.samples.shift()
  }
  while(history.length>96||(history.length>3&&history[0].time<time-900))history.shift()
  // Learn once, without redefining "straight ahead". Never adapt to a
  // sustained expression or a closed eye after a reference has been set.
  if(reference!==typical||!quiet||history.length<3||time-history[0].time<360)return
  const recent=history.filter(m=>m.quiet)
  if(recent.length<3||time-recent[0].time<360||recent.length<history.length*.85)return
  const next=estimate(recent)
  if(!recent.every(s=>Math.abs(s.eyeL/next.eyeL-1)<.24&&Math.abs(s.eyeR/next.eyeR-1)<.24))return
  reference=next
  return true
 }
 function calibrate(now){
  const last=history.at(-1)
  if(!last||now-last.time>1100||!last.frontal||!relaxed(last))return false
  const next=estimate(history.filter(m=>last.time-m.time<=1200&&m.frontal&&Math.abs(m.angleX-last.angleX)<12&&Math.abs(m.angleY-last.angleY)<12&&relaxed(m)))
  if(last.eyeL<.7*next.eyeL||last.eyeR<.7*next.eyeR||last.lip>next.lip+.025)return false
  reference=next;manual=true
  return true
 }
 function resetPoseReference(){
   reference={...reference,angleX:0,angleY:0}
   history=[]
   closedSession=null
 }
 function beginClosed(now){
  if(reference===typical||!Number.isFinite(now))return false
  closedSession={start:now,samples:[]}
  return true
 }
 function calibrateClosed(now){
  const session=closedSession
  closedSession=null
  if(!session||!Number.isFinite(now)||now-session.start<2800)return false
  const frames=session.samples.filter(m=>m.time>=session.start&&m.time<=now)
  const last=frames.at(-1)
  if(!last||now-last.time>1100)return false
  const isClosed=m=>['L','R'].every(side=>{
   const gap=m['eye'+side],base=reference['eye'+side],blink=m['blink'+side],rawBase=reference['blink'+side]??0
   return Number.isFinite(gap)&&Number.isFinite(base)&&base>0&&
    (gap<=base*.78||(Number.isFinite(blink)&&blink>=rawBase+.18))
  })
  const early=frames.findIndex(m=>isClosed(m)&&m.time-session.start<=1350)
  if(early<0||!isClosed(last))return false
  const held=frames.slice(early),candidates=held.filter(isClosed)
  if(candidates.length<3||candidates.length<.85*held.length||last.time-candidates[0].time<1500)return false
  if(candidates.some((m,i)=>i>0&&m.time-candidates[i-1].time>1250))return false
  const c=estimate(candidates)
  reference={...reference,closedL:c.eyeL,closedR:c.eyeR,closedBlinkL:c.blinkL,closedBlinkR:c.blinkR};manual=true
  return true
 }
 return {clear,observe,calibrate,resetPoseReference,beginClosed,calibrateClosed,get reference(){return reference}}
}

function closure(open,gap,baseline,bias,raw,rawBase,closedGap,previous,down=0,closedBlink,ios=false){
 // A relaxed eye often has a substantial nonzero blink score. Give the
 // open pose a plateau without losing intermediate lids or a single wink.
 const score=1-ramp(.10,.65-bias,open)
 const base=rawBase??0
 const calibratedBlink=Number.isFinite(closedBlink)&&closedBlink-base>.10
 const blink=Number.isFinite(raw)?unit((raw-base)/Math.max(.12,calibratedBlink?closedBlink-base:1-base)):0
 if(gap==null)return Math.max(score,ramp(.25,.8,blink))
 const ratio=gap/Math.max(.04,baseline)
 // A real closed eyelid is a sustained state. The shape classifier can
 // fade on a long blink; the calibrated aperture must keep the lid shut.
 const calibrated=Number.isFinite(closedGap)&&closedGap/baseline<.90
 const personal=calibrated?closedGap/baseline:0
 const contact=Math.min(calibrated?.94:.76,Math.max(.43,calibrated?personal+(1-personal)*.25:.43)+bias)
 const downComp=calibrated?0:.075*ramp(.12,.65,down)
 // iPhone can report a small but repeatable change in blink score even
 // when its iris/lid landmarks are incorrectly placed. Respect the
 // user's measured closed state; never require both classifiers to agree.
 const rawThreshold=calibratedBlink?.73:ios?.48:.66
 const rawLimit=ios||calibratedBlink?.96:.75
 const began=ratio<=contact-downComp||(ratio<rawLimit+bias-downComp&&blink>rawThreshold+.10*ramp(.12,.65,down))||
  (calibratedBlink&&blink>.90&&down<.35)||(ios&&blink>.73&&down<.30)
 const reopen=calibrated?Math.min(.98,Math.max(.86,personal+(1-personal)*.68)):.86
 if(began||(previous>.96&&(ratio<Math.min(.97,contact+.23)||(blink>(calibratedBlink?.37:.36)&&ratio<reopen+.03))))return 1
 if(ratio>reopen+bias&&blink<.55)return 0
 const lid=(1-ramp(contact-downComp,Math.max(contact+.04,reopen+bias-downComp),ratio))*(1-(calibrated?0:.35*ramp(.10,.65,down)*(1-ramp(.25,.70,blink))*ramp(.27,.43,ratio)))
 // Trust visible contact and reopening even when the score lags a blink.
 // In the middle of a blink both observations help locate the eyelid.
 const weight=.08+.65*lid*(1-lid)
 return ramp(.08,.91,Math.max(lid+weight*(score-lid),ramp(.35,.9,blink)*ramp(.87,.54,ratio)))
}

// Silence cannot mute a visible word, nor can background noise break a seal.
export function assistMouth(open,volume){
 return open+Math.min(.18,Math.max(0,unit(volume)-open)*.45)*ramp(.015,.2,open)
}
// A calibrated, visible iris is more direct than the blendshape classifier.
// Average the two eyes in face-local space, ignoring the closed eye on a wink.
// The model already limits eye excursion to its painted eye sockets.
// Suppress tiny frame-to-frame movements around fixation, while allowing
// intentional eye saccades to reach a new position in a few frames.
export function stabilizeGaze(next,previous,stability=.68){
 if(!previous)return next
 const filter=k=>{
  const old=previous[k]??0,delta=next[k]-old
  const dead=.055+.065*stability
  if(Math.abs(next[k])<dead&&Math.abs(old)<dead)return 0
  if(Math.abs(delta)<dead)return old
  const response=.16+.84*ramp(dead,.45,Math.abs(delta))
  return old+delta*response
 }
 return {lookX:filter('lookX'),lookY:filter('lookY')}
}
 // Head turning compresses the far eye even with both lids open. Use
 // corner span (not eyelid gap or iris position) to detect lost visibility.
 // Ratios relative to frontal calibration cancel natural asymmetry.
export function eyeVisibility(get,m,r=typical){
 const yaw=Math.abs(get('AngleX')-(r.angleX??0)),pitch=Math.abs(get('AngleY')-(r.angleY??0))
 const turn=Math.max(ramp(12,27,yaw),.85*ramp(12,27,pitch))
 const span=side=>Number.isFinite(m?.['span'+side])?m['span'+side]/(r['span'+side]>0?r['span'+side]:.24):m?0:1
 const l=span('L'),rr=span('R'),largest=Math.max(l,rr,.01)
 const confidence=v=>1-turn*(1-ramp(.48,.86,v/largest)*ramp(.42,.72,v))
 return {turn,L:confidence(l),R:confidence(rr),yaw,pitch}
}
export function captureGaze(get,{measure,reference=typical,previous,gazeGain=1.25,gazeStability=.68}={},expression={}){
 const limit=x=>Math.max(-1,Math.min(1,x))
 const soft=(x,dead)=>Math.sign(x)*Math.max(0,Math.abs(x)-dead)
 if(expression.shutL>.78&&expression.shutR>.78&&previous){
  return {lookX:previous.lookX,lookY:previous.lookY}
 }
 const gx=Number.isFinite(measure?.rawLookX)?measure.rawLookX-(reference.rawLookX??0):get('EyeBallX')-(reference.gazeX??0)
 const gy=Number.isFinite(measure?.rawLookY)?measure.rawLookY-(reference.rawLookY??0):get('EyeBallY')-(reference.gazeY??0)
 const fallback={lookX:limit(soft(gx,.035)*2.2*gazeGain),lookY:limit(soft(gy,.035)*2.2*gazeGain)}
 const quality=eyeVisibility(get,measure,reference)
 const values=[]
 for(const side of ['L','R']){
  const k='iris'+side, x=measure?.[k+'X'],y=measure?.[k+'Y']
  const baseX=reference[k+'X'],baseY=reference[k+'Y']
  const aperture=measure?.['eye'+side],baseGap=reference['eye'+side]
  if(![x,y,baseX,baseY,aperture,baseGap].every(Number.isFinite)||
    aperture<Math.max(.035,.30*baseGap)||expression['shut'+side]>.77||quality[side]<.64)continue
  values.push({x:x-baseX,y:y-baseY,weight:quality[side]})
 }
 if(!values.length)return quality.turn>.48?{lookX:previous?.lookX??0,lookY:previous?.lookY??0}:stabilizeGaze(fallback,previous,gazeStability)
 const mean=k=>values.reduce((s,v)=>s+v[k]*v.weight,0)/values.reduce((s,v)=>s+v.weight,0)
 // Use a small deadband for eye-landmark noise and retain useful small
 // motions; avoid driving the pupils against their socket at screen edges.
 const fused=(k,raw,dead,travel)=>{
  const diff=values.length===2?Math.abs(values[0][k]-values[1][k]):0
  const key=k==='x'?'lookX':'lookY'
  const opposite=values.length===2&&values[0][k]*values[1][k]<0
  // Reflections or a hidden iris can send one eye in the wrong direction.
  // For a conflict, require corroboration instead of averaging a false glance.
  if(opposite&&diff>.035){
   const corroborated=values.filter(v=>v[k]*raw>0&&Math.abs(v[k])>dead)
   if(Math.abs(raw)>.27&&corroborated.length===1)return limit(raw*.8)
   return (previous?.[key]??0)*.65
  }
  const shift=mean(k),geom=Math.sign(shift)*Math.tanh(Math.abs(soft(shift,dead+.23*Math.max(0,diff-.025)))/travel)*gazeGain
  // If the model's iris centre is nearly stationary, the raw eye-look
  // classifier provides an independent directional cue. Never reverse
  // a clearly measured glance on the strength of a noisy score.
  // At large angles a single iris or eye-look score is not sufficient
  // evidence of a saccade. Preserve stable gaze unless the remaining eye
  // and the independent look score agree. Normal head movement is not gaze.
  if(quality.turn>.48&&(values.length<2||quality.turn>.88)){
   if(Math.abs(geom)<.12&&Math.abs(raw)<.18)return 0
   if(Math.abs(raw)<.22||Math.abs(geom)<.12||geom*raw<=0)return previous?.[key]??0
   return limit(Math.sign(geom)*Math.min(Math.abs(geom),Math.abs(raw)*1.1))
  }
  if(Math.abs(geom)<.10)return limit(geom+.65*raw)
  if(geom*raw>0)return limit(Math.sign(geom)*Math.max(Math.abs(geom),Math.abs(raw)*.78))
  return limit(geom)
 }
 const x=fused('x',fallback.lookX,.004,.043)
 let y=fused('y',fallback.lookY,.0025+.003*Math.abs(x),.024)
 // If both eyes brighten or darken together beneath the iris, that is
 // additional evidence of a vertical glance even if landmark y is flat.
 const cL=measure?.contrastL-reference.contrastL,cR=measure?.contrastR-reference.contrastR
 if(Number.isFinite(cL)&&Number.isFinite(cR)&&cL*cR>0){
  const sign=Math.sign(cL),signal=Math.min(Math.abs(cL),Math.abs(cR))
  const cue=sign*Math.tanh(Math.max(0,signal-.025)/(sign>0?.055:.085))*gazeGain
  // Pixel contrast is a secondary cue, and can drift with reflections,
  // head turns, or lighting. Require matched open apertures and stable
  // face orientation; don't let contrast overwhelm a confident eye glance.
  const matched=Math.abs((measure.eyeL/reference.eyeL)-(measure.eyeR/reference.eyeR))<.32
  const poseWeight=1-ramp(9,24,Math.abs(get('AngleX')))
  const weight=(1-.85*Math.abs(x))*poseWeight*(matched?1:.15)
  if(y*cue>=0||Math.abs(y)<.18)y=limit(y+cue*weight*(1-Math.abs(y)))
 }
 // Weak vertical offsets during strong horizontal glances tend to be
 // cross-axis leakage. Keep actual diagonal gazes when both axes agree.
 y*=1-.72*ramp(.55,1,Math.abs(x))*(1-ramp(.28,.60,Math.abs(y)))
 return stabilizeGaze({lookX:x,lookY:y},previous,gazeStability)
}

// Continuous oral motion independent of the five painted mouth variants.
// Shapes are calibrated relative to the person's neutral mouth: a naturally
// narrow mouth or an asymmetric rest position must not become a pout.
export function captureMouthDetail(get,{measure:m,reference:r=typical}={}){
 const signed=x=>Math.max(-1,Math.min(1,x))
 const delta=k=>Number.isFinite(m?.[k])?m[k]-(r[k]??0):0
 const positive=(key,lo,hi)=>ramp(lo,hi,delta(key))
 const yaw=Math.abs(get('AngleX'))
 const geomWeight=1-ramp(12,27,yaw)
 const visualWidth=r.width&&m?.width?signed((m.width/r.width-1)*7.2)*geomWeight:0
 const stretch=positive('stretch',.025,.42),purse=Math.max(positive('rawPucker',.035,.42),.72*ramp(.18,.8,-visualWidth)*(1-ramp(.035,.14,m?.lip??0)))
 const narrow=Math.max(purse,.65*positive('rawFunnel',.06,.65))
 const width=signed(Math.abs(visualWidth)>.13?visualWidth*.78+.22*(stretch-narrow):(stretch-narrow)*.86+visualWidth*.3)
 const corner=side=>{
  const geom=Number.isFinite(r['corner'+side])?signed(delta('corner'+side)*15)*geomWeight:0
  const scored=positive('smile'+side,.025,.55)-positive('frown'+side,.035,.55)
  if(geom*scored>=0)return signed(Math.sign(geom+scored)*Math.max(Math.abs(geom),Math.abs(scored)))
  return signed(.65*scored+.35*geom)
 }
 const sideward=Number.isFinite(m?.rawMouthX)?signed(delta('rawMouthX')*2.6):signed(get('MouthX')*1.5)
 return {lipWidth:width,cornerL:corner('L'),cornerR:corner('R'),lipX:sideward,
  purse,lipPress:Math.max(positive('rawPress',.035,.72),unit(get('MouthPress')*.65)),
  lipUpper:Math.max(positive('rawUpper',.04,.60),unit(get('MouthUpperUp')*.65)),
  lipLower:Math.max(positive('rawLower',.04,.60),unit(get('MouthLowerDown')*.65))}
}

export function captureExpression(get,{measure,reference=typical,previous,eyeBias=0,mouthGain=1.15,roundGain=1,smileGain=1.35,ios=false}={}){
 const l=get('EyeLOpen',1),r=get('EyeROpen',1)
 const down=Math.max(0,-(Number.isFinite(measure?.rawLookY)?measure.rawLookY-(reference.rawLookY??0):get('EyeBallY')))
 let shutL=closure(l,measure?.eyeL,reference.eyeL,eyeBias,measure?.blinkL,reference.blinkL,reference.closedL,previous?.shutL,down,reference.closedBlinkL,ios)
 let shutR=closure(r,measure?.eyeR,reference.eyeR,eyeBias,measure?.blinkR,reference.blinkR,reference.closedR,previous?.shutR,down,reference.closedBlinkR,ios)
 const quality=eyeVisibility(get,measure,reference)
 if(quality.turn>.35){
  // At steep angles, a small apparent aperture alone is not a wink.
  // A visible eye can still close when there is genuine lid contact
  // or independent blink evidence; a hidden eye follows that eye.
  const reliable=(side,predicted)=>{
   const gap=measure?.['eye'+side],base=reference['eye'+side]
   const raw=measure?.['blink'+side],rawBase=reference['blink'+side]??0
   const ratio=Number.isFinite(gap)&&base>0?gap/base:NaN
   const blink=Number.isFinite(raw)?raw-rawBase:0
   const closeEvidence=Number.isFinite(ratio)&&(ratio<.32||(ratio<.82&&blink>.16))||
     (Number.isFinite(reference['closedBlink'+side])&&blink>Math.max(.18,(reference['closedBlink'+side]-rawBase)*.80)&&ratio<.96)
   if(predicted>.55&&!closeEvidence)return ratio>.78&&blink<.15?0:(previous?.['shut'+side]??0)
   if(predicted<.45&&Number.isFinite(ratio)&&ratio>.78&&blink<.15)return 0
   return predicted
  }
  const goodL=quality.L>=.64,goodR=quality.R>=.64
  if(goodL)shutL=reliable('L',shutL)
  if(goodR)shutR=reliable('R',shutR)
  if(!goodL&&!goodR){shutL=previous?.shutL??0;shutR=previous?.shutR??0}
  else if(!goodL)shutL=shutR
  else if(!goodR)shutR=shutL
 }
 const wide=unit((Math.min(l,r)-1.025)*4)*(1-Math.max(shutL,shutR))*(1-.75*quality.turn)

 // A jaw can move behind closed lips. Prefer the inner-lip gap for the
 // seal and the first syllable, retaining the tracker for small movements.
 const press=unit(get('MouthPress'))
 const reveal=.07*unit(get('MouthUpperUp'))+.1*unit(get('MouthLowerDown'))
 const jaw=unit((get('MouthOpenY')-.018)*1.12+reveal)
 let amount=jaw*(1-press)
 if(measure?.lip!=null){
  const span=reference.width&&measure?.width?Math.max(.75,Math.min(1.25,measure.width/reference.width)):1
  const gap=Math.max(0,measure.lip*span-reference.lip)
  // Resolve a small speaking gap before jawOpen starts to rise. A soft
  // shoulder at the top avoids turning every stressed vowel into full A.
  const aperture=1-(1-unit((gap-.004)/.26))**2.1
  const seal=ramp(.004,.021,gap)
  const rawJaw=Number.isFinite(measure?.rawJaw)?unit((measure.rawJaw-(reference.rawJaw??0))*1.35):0
  amount=seal*Math.max(.78*aperture+.22*jaw,.73*rawJaw)*(1-.65*press*(1-ramp(.035,.13,gap)))
 }
 const open=unit(amount*mouthGain)
 // The painted O already has a visible opening. A full O at rest would
 // unseal the lips, and a full O at a wide jaw would suppress the A layer.
 const funnel=get('MouthFunnel'),pucker=get('MouthPucker')
 const tube=ramp(.10,.78,funnel-(reference.funnel??0))
 const purse=ramp(.12,.80,pucker-(reference.pucker??0))
 let shape=Math.max(tube,.68*purse)
 const rawSmile=Number.isFinite(measure?.rawSmile)?ramp(.025,.48,measure.rawSmile-(reference.rawSmile??0)):0
 let smile=Math.max(rawSmile,ramp(.035,.6,get('MouthForm')-(reference.form??0)))
 if(reference.width&&measure?.width){
  const stretch=measure.width/reference.width-1
  const narrow=ramp(.025,.125,-stretch)
  // Some faces give almost full pucker even at rest. Real rounding also
  // pulls the corners together. A broad A or smile must keep its width.
  const visual=narrow*(.55+.45*unit(Math.max(funnel,pucker)))
  shape=Math.max(visual,shape*(.28+.72*narrow))*(1-ramp(.025,.105,stretch))
  if(Number.isFinite(measure.curl)&&Number.isFinite(reference.curl)){
   const raised=ramp(.004,.045,measure.curl-reference.curl)
   smile=Math.max(smile,raised*(.35+.65*ramp(.006,.070,stretch)),
     ramp(.025,.135,stretch)*ramp(-.005,.026,measure.curl-reference.curl))
  }
 }
 const round=unit(roundGain*shape)*ramp(.014,.19,open)*(1-.9*ramp(.38,.92,open))
 return {shutL,shutR,wide,open,round,smile:unit(smile*smileGain)}
}
