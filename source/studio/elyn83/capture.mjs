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
export function measureFace(points,width,height,mirror=true){
 if(!points?.length||!(width>0&&height>0))return null
 const aspect=height/width
 // Use the same side assignment as computeEyeAndGazeParams.
 return {eyeL:gap(points,mirror?right:left,aspect),eyeR:gap(points,mirror?left:right,aspect),
  lip:gap(points,lips,aspect),...corners(points,aspect)}
}

// Hold only recent scalar measurements. Ignore a short blink or a word
// just before calibration and count each camera exposure once.
const typical=Object.freeze({eyeL:.205,eyeR:.205,lip:0})
const relaxed=m=>m.eyeL>=.095&&m.eyeR>=.095&&m.lip!=null&&m.lip<=.05&&
 Math.min(m.eyeL,m.eyeR)>.55*Math.max(m.eyeL,m.eyeR)
function estimate(usable){
 const quantile=(k,q)=>{
  const values=usable.map(m=>m[k]).filter(Number.isFinite).sort((a,b)=>a-b)
  return values[Math.round((values.length-1)*q)]
 }
 return {eyeL:Math.min(.34,quantile('eyeL',.60)),eyeR:Math.min(.34,quantile('eyeR',.60)),
  lip:Math.min(.03,quantile('lip',.25)),width:quantile('width',.5),curl:quantile('curl',.5),
  pucker:quantile('pucker',.5),funnel:quantile('funnel',.5)}
}
export function createCalibration(){
 let history=[],reference=typical,manual=false
 function clear(){
  history=[]
  if(!manual)reference=typical
 }
 function observe(m,time,frame,params={}){
  if(!m||!Number.isFinite(frame)||history.at(-1)?.frame===frame)return
  const quiet=relaxed(m)&&m.lip<=.03&&Math.abs(params.ParamAngleX??0)<20&&
   (params.ParamMouthOpenY??0)<.17&&(params.ParamMouthForm??0)<.4&&(m.curl??0)<.06
  history.push({...m,time,frame,quiet,pucker:params.ParamMouthPucker,funnel:params.ParamMouthFunnel})
  while(history.length>96||history[0].time<time-600)history.shift()
  // Learn once, without redefining "straight ahead". Never adapt to a
  // sustained expression or a closed eye after a reference has been set.
  if(reference!==typical||!quiet||history.length<5||time-history[0].time<360)return
  const recent=history.filter(m=>m.quiet)
  if(recent.length<5||time-recent[0].time<360||recent.length<history.length*.85)return
  const next=estimate(recent)
  if(!recent.every(s=>Math.abs(s.eyeL/next.eyeL-1)<.24&&Math.abs(s.eyeR/next.eyeR-1)<.24))return
  reference=next
  return true
 }
 function calibrate(now){
  const last=history.at(-1)
  if(!last||now-last.time>300||!relaxed(last))return false
  const next=estimate(history.filter(m=>now-m.time<=600&&relaxed(m)))
  if(last.eyeL<.7*next.eyeL||last.eyeR<.7*next.eyeR||last.lip>next.lip+.025)return false
  reference=next;manual=true
  return true
 }
 return {clear,observe,calibrate,get reference(){return reference}}
}

function closure(open,gap,baseline,bias){
 // A relaxed eye often has a substantial nonzero blink score. Give the
 // open pose a plateau without losing intermediate lids or a single wink.
 const score=1-ramp(.10,.65-bias,open)
 if(gap==null)return score
 const lid=1-ramp(.24,.81-bias,gap/baseline)
 // Trust visible contact and reopening even when the score lags a blink.
 // In the middle of a blink both observations help locate the eyelid.
 const weight=.1+1.2*lid*(1-lid)
 return ramp(.1,.9,lid+weight*(score-lid))
}

// Silence cannot mute a visible word, nor can background noise break a seal.
export function assistMouth(open,volume){
 return open+Math.min(.18,Math.max(0,unit(volume)-open)*.45)*ramp(.015,.2,open)
}
export function captureExpression(get,{measure,reference=typical,eyeBias=0,mouthGain=1,roundGain=1}={}){
 const l=get('EyeLOpen',1),r=get('EyeROpen',1)
 const shutL=closure(l,measure?.eyeL,reference.eyeL,eyeBias)
 const shutR=closure(r,measure?.eyeR,reference.eyeR,eyeBias)
 const wide=unit((Math.min(l,r)-1.025)*4)*(1-Math.max(shutL,shutR))

 // A jaw can move behind closed lips. Prefer the inner-lip gap for the
 // seal and the first syllable, retaining the tracker for small movements.
 const press=unit(get('MouthPress'))
 const reveal=.07*unit(get('MouthUpperUp'))+.1*unit(get('MouthLowerDown'))
 const jaw=unit((get('MouthOpenY')-.018)*1.12+reveal)
 let amount=jaw*(1-press)
 if(measure?.lip!=null){
  const gap=Math.max(0,measure.lip-reference.lip)
  // Resolve a small speaking gap before jawOpen starts to rise. A soft
  // shoulder at the top avoids turning every stressed vowel into full A.
  const aperture=1-(1-unit((gap-.007)/.30))**2.1
  const seal=ramp(.007,.036,gap)
  amount=seal*(.78*aperture+.22*jaw)*(1-.65*press*(1-ramp(.035,.13,gap)))
 }
 const open=unit(amount*mouthGain)
 // The painted O already has a visible opening. A full O at rest would
 // unseal the lips, and a full O at a wide jaw would suppress the A layer.
 const funnel=get('MouthFunnel'),pucker=get('MouthPucker')
 const tube=ramp(.10,.78,funnel-(reference.funnel??0))
 const purse=ramp(.12,.80,pucker-(reference.pucker??0))
 let shape=Math.max(tube,.68*purse),smile=ramp(.075,.90,get('MouthForm'))
 if(reference.width&&measure?.width){
  const stretch=measure.width/reference.width-1
  const narrow=ramp(.025,.125,-stretch)
  // Some faces give almost full pucker even at rest. Real rounding also
  // pulls the corners together. A broad A or smile must keep its width.
  const visual=narrow*(.55+.45*unit(Math.max(funnel,pucker)))
  shape=Math.max(visual,shape*(.28+.72*narrow))*(1-ramp(.025,.105,stretch))
  if(Number.isFinite(measure.curl)&&Number.isFinite(reference.curl)){
   const raised=ramp(.008,.068,measure.curl-reference.curl)
   smile=Math.max(smile,raised*ramp(.015,.112,stretch))
  }
 }
 const round=unit(roundGain*shape)*ramp(.014,.19,open)*(1-.9*ramp(.38,.92,open))
 return {shutL,shutR,wide,open,round,smile}
}
