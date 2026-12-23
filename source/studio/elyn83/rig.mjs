import {captureExpression,captureGaze,captureMouthDetail} from './capture.mjs'
import {skinTurn,hairTurn,skinEdges,drops,nasalBand} from './turn.mjs'
import {frames,frameVertex,headVertex,opticalTransform,bindHead,cardinals,rigidOffset,projectFrame} from './optics.mjs'
// Original Dot canvas, pixels, origin top left. l/r refer to SCREEN sides.
export const side=1254
export const stack=[
 'back_hair','neck','body','ear_l','ear_r','pendant_l','pendant_r','face','nose','brow_l','brow_r',
 'eye_l','eye_r','mouth','crown','side_l','side_r','bang_l','bang_r','glasses']
// The right lock is dense enough to cover the full arm in the left view.
// Pass the arm between the main lock and its thin foreground strands.
// Draw the independent brows above the cleaned upper eye patches, below hair and glasses.
const paintStack=stack.filter(k=>!k.startsWith('brow_')).flatMap(k=>k==='eye_r'?[k,'brow_l','brow_r']:[k])
export const drawOrder=paintStack.flatMap(k=>k==='crown'?['back_hair:liner',k,'glasses:l']:
 k==='bang_r'?['bang_r:under','glasses:r',k]:k==='glasses'?['glasses:front']:[k])
export const variants={eye_l:['eye_l','blink_l','wide_l'],eye_r:['eye_r','blink_r','wide_r'],
 mouth:['mouth','speak','open','round','smile']}
export const textures=[...new Set(stack.flatMap(k=>variants[k]||[k]))]
export const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
export function smooth(a,b,v){const k=clamp((v-a)/(b-a));return k*k*(3-2*k)}
const sq=x=>x*x
const bell=(x,y,w,h)=>Math.exp(-sq(x/w)-sq(y/h))
// The projected outline slides over the cheek as the head turns. These
// offsets describe the moving silhouette, not the eyes or the mouth.
function cornerWeights(x,y){
 const out=[]
 for(const side of [-1,1]){
  const t=(x-631)*side
  const lower=smooth(565,845,y)
  const jaw=bell(t+144,y-720,71,93)
  const near=bell(t+170,y-666,64,91)
  const far=bell(t-123,y-721,78,112)
  const underside=bell(t+48,y-818,48,35)
  const upX=side*(-11*lower+7*jaw+4*near+3*far)
  const upY=2*jaw-2*far-2*underside
  const downX=side*(6*lower+11*jaw+6*near+3*far)
  const downY=-5*jaw-4*near-2*underside
  out.push(upX,upY,downX,downY)
 }
 return out
}
// A single convex dome for all six hair layers. Smooth the depth at the
// tangent of the fitted ellipsoid, so projecting the outer locks cannot
// flatten one shoulder of the cap or pull the vertex against the turn.
// The outline and the part have the same direction of travel.
function scalp(x,y){
 const u=(x-626)/289,v=Math.max(0,(482-y)/386)
 const q=1-u*u-v*v
 const z=q<-.16?0:q<.16?(q+.16)**2/.64:q
 const depth=z*(1.07-.07*z)
 // Continue the same cap down both temples. Releasing the outer mass at
 // forehead height makes the skull narrow as the fringe passes the ears.
 const edge=smooth(152,263,Math.abs(x-626))
 const cap=1-smooth(304+190*edge,555+190*edge,y)
 // The painted right ear is shorter. Carry the dense outer arc slightly
 // left in both side views, keeping the part aligned to the forehead.
 const travel=30+67*depth
 const skew=depth*(4-8*u)-10*(1-depth)
 const lift=-4-3*depth
 return {cap,z:62+163*depth,up:-8-44*depth,down:5+25*depth,
  turn:[-travel+skew,lift,travel+skew,lift-2*depth]}
}
const zeroCorners=Array(8).fill(0)
export const shape=Object.freeze({ParamJawSoftness:.16,ParamFaceLength:.08})
export const rest=Object.freeze({yaw:0,pitch:0,tilt:0,lookX:0,lookY:0,shutL:0,shutR:0,wide:0,
 browL:0,browR:0,open:0,round:0,smile:0,lipWidth:0,cornerL:0,cornerR:0,lipX:0,purse:0,lipPress:0,lipUpper:0,lipLower:0,breath:0,sway:0,pendulum:0,body:0})
export const springTypes={hair:[6.2,.78],ear:[8.7,.58],head:[14,.88]}
export class Spring {
 constructor([w,z]){this.w=w;this.z=z;this.reset()}
 reset(x=0){this.x=x;this.v=0}
 step(goal,dt){
   const h=Math.min(dt,.06),n=Math.ceil(h*120)
   for(let i=0;i<n;i++){
     this.v+=(this.w*this.w*(goal-this.x)-2*this.z*this.w*this.v)*h/n
     this.x+=this.v*h/n
   }
   return this.x
 }
}
// A pinna has its own plane. Anchor a longitudinal axis between the helix
// and the piercing, with transverse foreshortening on the far side. Using
// the scalp spline here made the top edge bend around the glasses hinge.
function earWeights(left,x,y,drop){
 const side=left?-1:1
 const pin=drops[left?'l':'r'].pin
 const [px,py]=drop?pin:[x,y]
 const u=(px-pin[0])*side/(left?186:167)
 const v=(pin[1]-py)/(left?173:170)
 const earTip=clamp(.66*u+.34*v)
 const arch=Math.sin(Math.PI*earTip)
 const upper=smooth(584,514,py)
 // Keep the stud fixed at the rounded base. The far ear disappears
 // behind the face by occlusion, without collapsing its internal folds.
 const nearTip=left?26:-9,nearStud=left?43:-36
 const farTip=left?44:-45,farStud=left?-10:12
 const nearX=nearStud+(nearTip-nearStud)*u+side*2.5*arch
 const farX=farStud+(farTip-farStud)*u+side*4*arch
 const nearY=-2-(left?5:7)*v-5*arch*upper
 const farY=-2+8*v+2*arch
 const up=2+18*earTip-10*upper*arch
 const down=3-21*earTip+4*upper*arch
 const swivel=drop?smooth(666,674,y):0
 const dx=drop?(x-drop.swivel[0])*swivel:0,dy=drop?(y-drop.swivel[1])*swivel:0
 const depth=(farX-nearX)*side*.5,skew=(farY-nearY)*side*.5
 // The near root follows the rising jaw. The tip remains on the pinna
 // plane. Use the very same return for the pivot of the hanging earring.
 const seat=-side*(left?13:10)*(1-smooth(.02,.8,u))*smooth(510,633,py)
 const corners=left?[0,0,0,0,seat,0,0,0]:[seat,0,0,0,0,0,0,0]
 return [x,y,depth,(nearX+farX)*.5,up,down,(nearY+farY)*.5,1,
  0,0,0,dy,1,dx,.5,skew,0,0,0,0,0,0,0,0,...corners]
}
// Each mesh shares the projected skull at rest. Values are precomputed in
// the same coordinate system, so changing mesh density doesn't move a joint.
export function weights(name,x,y){
 if(name==='glasses')return [x,y,0,0,0,0,0,1,0,0,0,0,1,0,0,0,...frameVertex(x,y),1,0,0,0,0,...zeroCorners]
 if(name==='neck'){
  // Independent cervical chain. The base shares only torso translation.
  // The chin slides over the skin instead of dragging its texture upward.
  const n=1-smooth(683,842,y)
  // Tuck only the upper, near-side attachment behind the mandible. The
  // original side views have asymmetric jaw angles. Keep the midline free
  // of these offsets and end the entire correction above the visible root.
  const socket=1-smooth(681,764,y)
  const lift=12*socket*smooth(40,96,Math.abs(x-628))
  const left=47*socket*(1-smooth(515,628,x)),right=36*socket*smooth(628,740,x)
  // Keep a small overlap under the cheek at maximum downward roll.
  const overlap=3*(1-smooth(681,713,y))*(1-smooth(523,564,x))
  return [x,y,13*n+overlap,overlap,-1.6*n-lift,1.2*n,0,0,0,0,0,0,1,0,0,0,0,0,0,-1,48*n,left,right,0,...zeroCorners]
 }
 const left=name.endsWith('_l')
 const drop=name.startsWith('pendant')?drops[left?'l':'r']:null
 if(drop||name.startsWith('ear_'))return earWeights(left,x,y,drop)
 const rear=name==='back_hair',sideHair=name.startsWith('side_'),bang=name.startsWith('bang_')
 const hair=rear||sideHair||bang||name==='crown'
 const garb=name==='body'
 const px=x,py=y
 const d=px-638,dist=Math.abs(d)
 const length=smooth(666,1130,py)
 const cheek=1-smooth(675,841,py)
 const jawRound=shape.ParamJawSoftness*smooth(706,793,py)*(1-smooth(795,842,py))
 const reach=garb?0:hair?1-length:1
 const roll=garb?0:hair?1-smooth(666,1080,py):1
 const outer=hair
 const shell=Math.exp(-sq(d/226))
 // The hair, ear and temple occupy the same material coordinates around
 // the face seam. They separate gradually towards the tips of the ears.
 const [edgeL,edgeR]=skinEdges(py)
 const edge=px<632?edgeL:edgeR
 const lock=outer?smooth(374,480,py)*(1-smooth(618,720,py))*
  (1-smooth(6,96,Math.abs(px-edge))):0
 const turn=garb?[0,0,0,0]:outer?hairTurn(px,py):skinTurn(px,py)
 if(lock){
  const face=skinTurn(px,py)
  // Weld the visible ear. The far ear must be free to pass behind the cheek.
  const first=px<632?2:0
  for(let i=first;i<first+2;i++)turn[i]+=0.73*lock*(face[i]-turn[i])
 }
 // Crown, roots, fringe and back hair ride the SAME cap. Distribute the
 // motion through a broad shallow arc, with a common translation at the
 // silhouette. Only the loose lengths get an independent spring.
 const dome=hair?scalp(px,py):null,cap=dome?.cap||0
 if(cap){
  for(let i=0;i<4;i++)turn[i]+=cap*(dome.turn[i]-turn[i])
 }
 // Carry the outer roots with the occiput behind the ears. Do not pull on
 // the glasses hinges, studs or the locks at the edge of the cheek.
 const occiput=hair?smooth(520,645,py)*(1-smooth(677,891,py))*smooth(209,288,Math.abs(px-627)):0
 if(occiput){
  const carry=.88*occiput
  turn[0]+=(-23-turn[0])*carry;turn[2]+=(25-turn[2])*carry
 }
 const sideDist=Math.abs(px-628),sidewall=smooth(132,285,sideDist)
 const tip=bell(d-5,py-653,66,52),midface=bell(d,py-700,119,82)
 const [bridge,off,along,crest]=outer||garb?[0,0,0,638]:nasalBand(px,py)
 const midline=638+9*along
 const peak=bridge*(midline-crest)*(1-smooth(640,670,y))*0.94
 // Rigid eye band and brow, convex nose with a common volume for both
 // nostrils, then the shallower upper lip and chin. The moving outer
 // contour retains the calibrated 2-D silhouette in the side paintings.
 const nasalZ=215+60*along
 const grade=.002+.0023*smooth(568,751,y)
 const frontalZ=215-grade*d*d+3*midface-30*smooth(741,842,y)
 const yDepth=(turn[2]-turn[0])/(2*Math.sin(.44))
 const mid=(1-smooth(78,234,dist))*smooth(336,456,y)*(1-smooth(681,869,y))
 const saddle=smooth(511,554,y)*(1-smooth(656,727,y))*Math.exp(-sq(off/70))
 const faceDepth=yDepth+mid*(frontalZ+saddle*(nasalZ-frontalZ)-yDepth)
 const surface=clamp(outer?yDepth+cap*(dome.z-yDepth):faceDepth,-125,315)
 const point=headVertex(px,py,surface)
 const reference=garb?null:cardinals(px,py,point)
 if(!outer&&!garb){
  const mix=mid*(.55+.45*bridge)
  for(let i=0;i<4;i++)turn[i]+=mix*(reference[i]+(i%2?0:peak)-turn[i])
  // The nasal base remains forward of the philtrum. Let the visible
  // ala wrap around it before blending back to the cheek. Returning to
  // the lip depth at the nostrils shears the opening towards the mouth.
  const base=smooth(658,689,y)*(1-smooth(697,734,y))
  const wing=smooth(653,676,y)*(1-smooth(687,720,y))
  turn[0]+=-9*base*Math.exp(-sq((x-639)/25))+7*wing*Math.exp(-sq((x-676)/17))
  turn[2]+=11*base*Math.exp(-sq((x-635)/27))-4*wing*Math.exp(-sq((x-602)/16))
  const lift=2.5*base*(1-smooth(19,52,dist))
  turn[1]-=lift;turn[3]-=lift
 }
 const [lx,ly,rx,ry]=turn
 const depth=(rx-lx)*.5
 const curve=(rx+lx)*.5+(!outer?jawRound*clamp(d/98,-1,1)*9:0)
 const yawY=(ly+ry)*.5,yawSkew=reach*(ry-ly)*.5
 let faceUp=-53-15*tip-7*midface-(1-cheek)+43*sidewall
 let faceDown=30+8*tip+5*midface-6*(1-cheek)-31*sidewall
 faceUp+=bridge*(-53-22*along-faceUp)
 faceDown+=bridge*(30+10*along-faceDown)
 // The tip reveals the underside on the way up and covers it on the way
 // down. Keep the movement local to the alar base, clear of the upper lip.
 const alae=outer||garb?0:smooth(658,686,y)*(1-smooth(687,723,y))*(1-smooth(19,58,dist))
 faceUp+=2*alae
 faceDown-=5*alae
 // The pinna pivots around its attachment to the skull. A stud on the
 // earlobe cannot rise as far as the nose tip when the head tilts upwards.
 const pinna=smooth(99,236,sideDist)*smooth(326,480,py)*(1-smooth(650,838,py))
 const rimUp=clamp(-13+.26*(sideDist-245)+.155*(py-515),-28,23)
 const rimDown=clamp(9-.175*(sideDist-245)-.073*(py-515),-20,18)
 const up=outer?((faceUp*(1-pinna)+rimUp*pinna)*(1-cap)+(dome?.up||0)*cap-9*occiput):faceUp
 const down=outer?((faceDown*(1-pinna)+rimDown*pinna)*(1-cap)+(dome?.down||0)*cap+4*occiput):faceDown
 const lower=smooth(711,830,py)*(1-smooth(70,170,dist))*(1-smooth(850,900,py))
 const jaw=garb||hair?0:lower*(4.6+5*shape.ParamFaceLength)
 const brow=name.startsWith('brow_')?(left?-1:1):0
 const swing=hair?(rear?8:sideHair?15:bang?5:0)*smooth(708,bang?885:1125,y):0
 const baseLift=1-smooth(955,1254,y)
 const coupling=reach*(outer?(1-.47*pinna)*(1-.88*cap):1-.38*smooth(660,829,y))
 const corners=outer||garb?zeroCorners:cornerWeights(x,y)
 // Joint slots hold temple weights for hair, and the horizontal component
 // of the two pitch keyforms for skin. Keep the painted ridge continuous
 // through the centre of a lifted turn as well as at the two endpoints.
 let joint=[0,0,0,0]
 if(outer){
  // Only the inner lock bears on the frame. The temple must not drag
  // the outline of the skull when its back end moves through the hair.
  const inner=(.9*smooth(0,65,Math.abs(px-edge))+.1)*(1-smooth(223,301,Math.abs(px-626)))
  const mounts=Object.values(frames).map(({pin:[ax,ay]})=>
   inner*(1-smooth(0,108,Math.hypot(px-ax,py-ay))))
  joint=[...mounts,0,0]
 }else if(!garb){
  const jawWidth=smooth(575,786,y)*clamp((x-632)/94,-1,1)
  joint=[11*jawWidth+peak,-3*jawWidth+peak,0,2]
  // The painted glint is aligned only once even at a two-axis end stop.
  for(let i=0;i<8;i+=2)corners[i]-=peak
 }
 return bindHead([x,y,reach*depth,reach*curve,reach*up,reach*down,reach*yawY,roll,
   jaw,brow,swing,0,baseLift,0,reach*shell,yawSkew,...joint,...point,coupling,...corners],reference)
}
export const stride=32
function headPosition(w,p,m){
 const a=p.yaw,b=p.pitch
 const [cx,cy]=m&&w[23]?rigidOffset(w,m):[0,0]
 const up=.5*b*(1+b),down=.5*b*(b-1)
 const left=.5*a*(a-1),right=.5*a*(a+1)
 const arc=i=>up*(left*w[i]+right*w[i+4])+down*(left*w[i+2]+right*w[i+6])
 const pitchX=w[19]===2?w[16]*up+w[17]*down:0
 return [w[0]+w[2]*a+w[3]*a*a*(1.46-.46*Math.abs(a))+cx+arc(24)+pitchX,
  w[1]+w[4]*up+w[5]*down+w[6]*a*a+w[15]*a+w[8]*p.open+cy+arc(25)]
}
const pins=Object.values(frames).map(({pin})=>weights('back_hair',...pin))
export function attachments(p){
 const model=opticalTransform(p),mounts=[]
 for(let i=0;i<2;i++){
  const w=pins[i],[X,Y]=headPosition(w,p,model),[x,y]=model.at(w[0],w[1])
  const hidden=smooth(.43,.82,i===0?-p.yaw:p.yaw)
  mounts.push((x-X)*(1-hidden),(y-Y)*(1-hidden))
 }
 return {...model,mounts}
}
// The CPU evaluator and GPU renderer share the same per-vertex influences.
// Keep the two in sync and check for foldovers before packaging.
export function project(w,p,model){
 const [,,,,,,,roll,,brow,swing,dy,lift,dx,,,pl,pr,z,joint]=w
 if(!model&&((joint===0&&(pl||pr))||joint===1||w[23]))model=attachments(p)
 let [X,Y]=joint===1?projectFrame(model.matrix,pl,pr,z):headPosition(w,p,model)
 if(joint<0){
  // Ease into each side socket with a continuous slope at the horizon.
  const q=t=>t*(1-sq(1-clamp(t/.24)))
  X+=w[20]*p.tilt*Math.PI/180+q(p.pitch)*(q(p.yaw)*w[21]-q(-p.yaw)*w[22])
 }
 if(joint===0&&(pl||pr)){
  const [lx,ly,rx,ry]=model.mounts
  X+=pl*lx+pr*rx;Y+=pl*ly+pr*ry
 }
 if(brow)Y-=10*(brow<0?p.browL:p.browR)
 // Rotate the complete assembly about the projected eye band, including
 // ear pins, temples and roots. The neck and costume keep their own pivot.
 const a=p.yaw,b=p.pitch
 const bank=roll*a*b*.015
 const x0=637+96*a,y0=568-42*b-10*b*b
 const bc=Math.cos(bank),bs=Math.sin(bank)
 ;[X,Y]=[x0+bc*(X-x0)-bs*(Y-y0),y0+bs*(X-x0)+bc*(Y-y0)]
 const r=roll*p.tilt*Math.PI/180,c=Math.cos(r),s=Math.sin(r)
 const U=X-632-dx,V=Y-665-dy
 return [632+c*U-s*V+Math.cos(p.pendulum)*dx-Math.sin(p.pendulum)*dy+swing*p.sway+lift*p.body,
         665+s*U+c*V+Math.cos(p.pendulum)*dy+Math.sin(p.pendulum)*dx-lift*p.breath]
}
// Adjacent layers share a regular lattice and exact pin rows even when their
// texture bounds differ. The movable temples have separate index ranges.
function grid(lo,hi,interval,extra=[]){
 const values=new Set([lo,hi,...extra.filter(x=>lo<x&&x<hi)])
 for(let x=Math.ceil(lo/interval)*interval;x<hi;x+=interval)values.add(x)
 return [...values].sort((a,b)=>a-b)
}
// Only the narrow chain crosses the swivel. Pull the *transparent* outer
// vertices into the joint as well, so no wide quad spans two moving links.
export function chainBounds(drop,y,l,r){
 const [x]=drop.swivel
 const fall=1-smooth(4,20,Math.abs(y-drop.swivel[1]))
 return [l+(x-6-l)*fall,r+(x+6-r)*fall]
}
export function makeMesh(name,rect){
 const glasses=name==='glasses',s=name.endsWith('_l')?'l':'r'
 const earring=name.startsWith('pendant')?drops[s]:null
 const hair=/^(ear_|side_|bang_|crown|back_hair)/.test(name)
 const interval=glasses?12:earring?4:name==='body'?18:hair?8:5
 // The ear atlas ends just inside the front-view cheek. Continue the
 // mesh behind the side-view cheek as well, without pulling on the lobe.
 const [l,t,r,b]=name==='ear_l'?[rect[0],rect[1],506,rect[3]]:
  name==='ear_r'?[748,rect[1],rect[2],rect[3]]:rect
 const pins=hair||earring||glasses?[frames.l.pin,frames.r.pin,drops.l.pin,drops.r.pin]:[]
 const xs=grid(l,r,interval,[...pins.map(p=>p[0]),...(glasses?[frames.l.hinge,frames.l.inner,frames.r.inner,frames.r.hinge]:[])])
 const ys=grid(t,b,interval,[...pins.map(p=>p[1]),...(earring?[666,670,674]:[])])
 const nx=xs.length-1,ny=ys.length-1
 if((nx+1)*(ny+1)>65535)throw Error('Mesh index overflow '+name)
 const data=new Float32Array((nx+1)*(ny+1)*stride)
 const indices=new Uint16Array(nx*ny*6)
 const lines=new Uint16Array(nx*ny*4)
 const split=glasses?{l:[],r:[],front:[]}:null
 for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
  const k=j*(nx+1)+i
  const v=ys[j]
  let u=xs[i]
  if(earring){
    const [start,end]=chainBounds(earring,v,l,r)
    u=start+(end-start)*(u-l)/(r-l)
  }
  if(name==='face'){
    const [l0,r0]=skinEdges(v)
    const start=Math.max(l,l0),end=Math.min(r,r0)
    u=start+(end-start)*i/nx
  }
  data.set(weights(name,u,v),k*stride)
  if(i===nx||j===ny)continue
  const bottom=k+nx+1,pos=j*nx+i
  const cell=[k,k+1,bottom,bottom,k+1,bottom+1]
  if(glasses)split[u<frames.l.hinge?'l':u>=frames.r.hinge?'r':'front'].push(...cell)
  else indices.set(cell,pos*6)
  lines.set([k,k+1,k,bottom],pos*4)
 }
 const ranges={}
 let offset=0
 if(split)for(const [section,list] of Object.entries(split)){
  ranges[section]={offset,count:list.length}
  indices.set(list,offset)
  offset+=list.length
 }
 return {name,data,indices,lines,nx,ny,ranges}
}
export function trackerPose(t,response){
 const get=(key,fallback=0)=>Number.isFinite(t['Param'+key])?t['Param'+key]:fallback
 const expression=captureExpression(get,response)
 const gaze=captureGaze(get,response,expression)
 const p={...rest,yaw:clamp(get('AngleX')/27,-1,1),pitch:clamp(get('AngleY')/19,-1,1),
 tilt:clamp(get('AngleZ')*.78,-10,10),...gaze,
 browL:clamp(get('BrowLY'),-1,1),browR:clamp(get('BrowRY'),-1,1),
 ...expression,...captureMouthDetail(get,response),body:clamp(get('BodyAngleX'),-12,12)}
 return p
}
export function demo(t){
 const v=Math.sin(t*Math.PI/8),y=Math.sin(t*Math.PI/4)
 const talk=smooth(4.2,5.3,t%16)*(1-smooth(9.2,10,t%16))
 const open=talk*(.15+.48*sq(Math.sin(6.6*t))+.2*Math.sin(t*9))
 return {...rest,yaw:.82*v,pitch:.66*y,tilt:-3.7*Math.sin(.7854*t),lookX:.45*v,lookY:.23*y,
   browL:.2*y,browR:.15*y,open:clamp(open),round:talk*smooth(.15,.94,Math.sin(t*3.2)),
   smile:.64*smooth(.45,1,Math.sin(.7854*t)),body:5*v}
}
export function automaticBlink(t){
 const u=t%13.8
 return Math.max(...[2.7,6.34,6.66,11.1].map(s=>smooth(s-.092,s,u)*(1-smooth(s+.024,s+.159,u))))
}
