import {clamp,rest,smooth,Spring,springTypes} from './rig.mjs'

// Some embedded windows deliver frames at 1 Hz even while reporting
// focus. Preserve elapsed time across dropped frames, but keep the spring
// and moving target steps short. Never replay a whole system suspend.
export function advanceInterval(elapsed,step){
 if(!(elapsed>0)||!Number.isFinite(elapsed))return
 const span=Math.min(1.25,elapsed)
 const count=span<=.05?1:Math.ceil(span*60)
 for(let i=0;i<count;i++)step(span/count,i===0)
}

// Pointer distance is linear near the middle. A Hermite shoulder progressively
// reduces the gain without creating an infinite overscroll zone at either end.
export const FOLLOW_HEAD_RANGE=Object.freeze({yaw:.86,pitch:.8,tilt:3})
export function clampHead(p,range=FOLLOW_HEAD_RANGE){for(const k of Object.keys(range))p[k]=clamp(p[k],-range[k],range[k]);return p}
export function scaleHead(p,range=FOLLOW_HEAD_RANGE){return {...p,yaw:p.yaw*range.yaw,pitch:p.pitch*range.pitch,tilt:clamp(p.tilt,-range.tilt,range.tilt)}}
const knee=.62, end=1.26
export function dragValue(raw){
 const x=Math.min(end,Math.abs(raw))
 if(x<=knee)return raw
 const u=(x-knee)/(end-knee)
 return Math.sign(raw)*(knee+(1-knee)*u*u*(3-2*u)+(end-knee)*u*(1-u)*(1-u-.32*u))
}
function inverse(value){
 if(Math.abs(value)<=knee)return value
 if(Math.abs(value)>=1)return Math.sign(value)*end
 let lo=knee,hi=end
 for(let i=0;i<28;i++){
  const mid=(lo+hi)*.5
  if(dragValue(mid)<Math.abs(value))lo=mid
  else hi=mid
 }
 return Math.sign(value)*(lo+hi)*.5
}
export function startDrag(e,target,size,shown=target,range={yaw:1,pitch:1}){
 const slop=clamp(size*.003,1,3)
 return {id:e.pointerId,x:e.clientX,y:e.clientY,unit:Math.max(1,size*.31),
  a:inverse(target.yaw/range.yaw),b:inverse(target.pitch/range.pitch),shown,slop,range,
  grabX:shown.yaw!==target.yaw?slop:0,grabY:shown.pitch!==target.pitch?slop:0}
}
export function moveDrag(d,e,target){
 if(!d||d.id!==e.pointerId)return
 const dx=e.clientX-d.x,dy=d.y-e.clientY
 if(!Number.isFinite(dx+dy)||(d.slop&&Math.hypot(dx,dy)<d.slop))return
 d.slop=0
 // A new grip can catch a moving head. Reverse from its visible position
 // instead of fighting the previous throw. Keep an untouched axis and
 // successive swipes in the same direction on the original target.
 if(Math.abs(dx)>=d.grabX){
  if(d.grabX&&dx*(target.yaw-d.shown.yaw)<0)d.a=inverse(d.shown.yaw/d.range.yaw)
  d.grabX=0
  d.a=clamp(d.a+dx/d.unit,-end,end)
  d.x=e.clientX
  target.yaw=dragValue(d.a)*d.range.yaw
 }
 // Discard only the excess at the physical end stop. A change of direction
 // takes effect on the very next event even after dragging past the canvas.
 if(Math.abs(dy)>=d.grabY){
  if(d.grabY&&dy*(target.pitch-d.shown.pitch)<0)d.b=inverse(d.shown.pitch/d.range.pitch)
  d.grabY=0
  d.b=clamp(d.b+dy/d.unit,-end,end)
  d.y=e.clientY
  target.pitch=dragValue(d.b)*d.range.pitch
 }
}
// Critically damped head, in units of travel time. Limit the length of the
// velocity and acceleration vectors together. A diagonal throw follows one
// arc, and swapping direction no longer flips the speed instantaneously.
const axes=['yaw','pitch','tilt'],rates=[4.1,3.75,52],limits=[1,1,10]
export function headMotion(){
 const v=new Float64Array(3),delta=new Float64Array(3)
 const omega=24,acceleration=10
 function reset(){v.fill(0)}
 function step(p,goal,dt,range=null){
  if(!(dt>0))return
  const elapsed=Math.min(.06,dt),n=Math.ceil(elapsed*240),h=elapsed/n
  for(let j=0;j<n;j++){
   for(let i=0;i<3;i++)delta[i]=(goal[axes[i]]-p[axes[i]])/rates[i]
   const speed=Math.min(.5*omega,1/Math.max(1e-8,Math.hypot(...delta)))
   for(let i=0;i<3;i++)delta[i]=speed*delta[i]-v[i]
   // Brake more firmly only when opposing existing motion. On a quick
   // catch the head can settle without sliding past the user's hand.
   const brake=clamp(-v[0]*delta[0]-v[1]*delta[1]-v[2]*delta[2])
   const mix=Math.min(1-Math.exp(-2*omega*h),(acceleration+12*brake)*h/Math.max(1e-8,Math.hypot(...delta)))
   for(let i=0;i<3;i++){
    const k=axes[i],a=delta[i]*mix
    p[k]+=rates[i]*h*(v[i]+.5*a)
    v[i]+=a
    const cap=range?.[k]??limits[i]
    if(Math.abs(p[k])>=cap){
     p[k]=clamp(p[k],-cap,cap)
     if(p[k]*v[i]>0)v[i]=0
    }
    if(Math.abs(goal[k]-p[k])<.0001&&Math.abs(v[i])<.0005){
     p[k]=goal[k];v[i]=0
    }
   }
  }
 }
 return {step,reset}
}
export function followPose(point){
 return {...rest,yaw:FOLLOW_HEAD_RANGE.yaw*point.x,pitch:FOLLOW_HEAD_RANGE.pitch*point.y,tilt:FOLLOW_HEAD_RANGE.tilt*point.x,lookX:.88*point.x,lookY:.72*point.y,body:5*point.x}
}
// Full endpoint holds make both the shape and the subsequent settling visible.
export function inspectionPose(t){
 const yaw=-smooth(.7,2.4,t)+2*smooth(3.8,7.2,t)-smooth(8.6,10.3,t)
 return {...rest,yaw}
}
export const inspectionLength=11
// One clockwise circuit with a 1.6s hold at each true two-axis end stop.
// A 0.7s neutral hold lets the secondary joints settle before/after a pass.
export function cornerPose(t){
 const lead=smooth(.7,2.35,t),returning=smooth(14.75,16.4,t)
 const yaw=-lead+2*smooth(3.95,5.95,t)-2*smooth(11.15,13.15,t)+returning
 const pitch=lead-2*smooth(7.55,9.55,t)+returning
 return {...rest,yaw,pitch}
}
export const cornerLength=17.1
// Opt-in diagonal review. Send the same targets to the manual motor as a
// drag would. The two short reversals deliberately happen before settling.
// The last hold is the estimated end pose in the second screen recording.
const sweepKeys=[
 [0,0,0],[.5,0,0],[1.55,-1,1],[2.45,-1,1],[3.85,1,-1],[4.75,1,-1],
 [6.15,-1,1],[7.4,1,1],[8.3,1,1],[9.7,-1,-1],[10.6,-1,-1],
 [12,1,1],[12.5,1,1],[12.83,-.8,1],[13.15,.82,1],[13.64,-.88,0],
 [14.2,-.88,0]
]
const circleStart=sweepKeys.at(-1)[0],circleEnd=circleStart+3.5
export const sweepLength=circleEnd+4.7
export function sweepPose(t){
 if(t<circleStart){
  for(let i=1;i<sweepKeys.length;i++){
   const [start,x,y]=sweepKeys[i-1],[end,a,b]=sweepKeys[i]
   if(t<=end){
    const u=smooth(start,end,t)
    return {...rest,yaw:x+(a-x)*u,pitch:y+(b-y)*u}
   }
  }
 }
 if(t<circleEnd){
  // Two loops with a short acceleration ramp on entry and exit.
  const u=(t-circleStart)/(circleEnd-circleStart)
  const arc=u<.1 ? 5*u*u : u>.9 ? .9-5*(1-u)*(1-u) : u-.05
  const phase=4*Math.PI*arc/.9
  return {...rest,yaw:-.88*Math.cos(phase),pitch:.81*Math.sin(phase)}
 }
 const lift=smooth(circleEnd,circleEnd+.8,t),amount=1-smooth(circleEnd+2.8,circleEnd+4,t)
 return amount?{...rest,yaw:(-.88-.12*lift)*amount,pitch:.7875*lift*amount}:{...rest}
}
export const inspections={
 inspect:{at:inspectionPose,duration:inspectionLength},
 corners:{at:cornerPose,duration:cornerLength},
 sweep:{at:sweepPose,duration:sweepLength}
}
export function secondaryMotion(){
 const hair=new Spring(springTypes.hair),drop=new Spring(springTypes.ear)
 const drive=p=>p.yaw+.047*p.tilt
 return {
  reset(p=rest){hair.reset(drive(p));drop.reset(drive(p))},
  step(p,dt){
   const guide=drive(p)
   p.sway=Math.tanh((hair.step(guide,dt)-guide)*1.35)
   p.pendulum=.115*Math.tanh((drop.step(guide,dt)-guide)*2.25)
  }
 }
}
