import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {PNG} from 'pngjs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {stack,textures,makeMesh,shape,project,weights,rest,stride,trackerPose,automaticBlink,Spring,springTypes,attachments,drawOrder} from './rig.mjs'
import {drops} from './turn.mjs'
import {layerBytes,refined} from './sources.mjs'
import {mouthWeights} from './render.mjs'
const root=fileURLToPath(new URL('../../', import.meta.url))
const read=name=>readFileSync(resolve(root,name))
const rig=JSON.parse(read('player/v83/rig.json'))
const assets=JSON.parse(read('player/v83/art.js').toString().slice('window.ELYN8='.length,-1))
assert.deepEqual(rig.shape,shape)
assert.deepEqual(rig.stack,stack)
assert.deepEqual(rig.drawOrder,drawOrder)
assert.deepEqual(rig.drops,drops)
assert.deepEqual(rig.refined,refined)
assert.equal(rig.version,'8.3')
assert.deepEqual(assets.parts,rig.parts)
assert.deepEqual(assets.rects,rig.rects)
assert.equal(stack.length,20)
assert.equal(textures.length,28)
assert.equal(assets.originals,undefined)
for(const id of textures){
 const raw=layerBytes(id)
 assert.ok(raw.equals(Buffer.from(assets.sources[id].split(',')[1],'base64')),id)
 assert.equal(createHash('sha256').update(raw).digest('hex'),rig.parts[id].sha256)
}
const poses=[]
const inner=PNG.sync.read(layerBytes('back_hair'))
const alpha=([x,y])=>inner.data[4*(y*inner.width+x)+3]
for(const xy of [[242,458],[260,462],[955,470],[260,507]])assert.equal(alpha(xy),0,'ear halo '+xy)
for(const xy of [[620,400],[620,730],[620,840],[380,708],[810,761],[465,772],[628,499],[637,643]])assert.equal(alpha(xy),255,'inner hair '+xy)
for(const yaw of [-1,-.95,-.86,-.64,-.5,0,.5,.64,.86,.95,1])for(const pitch of [-1,-.5,0,.5,1])for(const tilt of [-10,0,10])for(const sign of [-1,1]){
 const p={...rest,yaw,pitch,tilt,sway:sign,pendulum:sign*.19,open:(sign+1)/2,breath:sign*3.4,body:sign*12,browL:sign,browR:-sign}
 poses.push(p)
 for(const [suffix,{pin}] of Object.entries(drops)){
  const ear=project(weights('ear_'+suffix,...pin),p),hook=project(weights('pendant_'+suffix,...pin),p)
  assert.ok(Math.hypot(ear[0]-hook[0],ear[1]-hook[1])<.001,'ear joint')
 }
 for(const [name,x,y] of [['eye_l',540,554],['eye_r',728,553],['nose',639,663],['mouth',638,740]]){
  const a=project(weights(name,x,y),p),b=project(weights('face',x,y),p)
  assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<.001,'facial anchor '+name)
 }
}
let min=Infinity,max=-Infinity,triangles=0,vertices=0,inverted=0,worst,occluded=0,templeMin=Infinity
const models=poses.map(p=>attachments(p))
for(const name of stack){
 const {data,indices,ranges}=makeMesh(name,rig.rects[name])
 const pts=[],coords=new Float64Array(data.length/stride*2)
 for(let i=0;i<data.length;i+=stride)pts.push(Array.from(data.subarray(i,i+stride)))
 vertices+=pts.length
 // Face rows, optical hinges and hook pins are not evenly spaced.
 const base=new Float64Array(indices.length/3)
 for(let j=0;j<indices.length;j+=3){
  const a=pts[indices[j]],b=pts[indices[j+1]],c=pts[indices[j+2]]
  base[j/3]=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
  assert.ok(base[j/3]>0,'degenerate rest triangle '+name)
 }
 for(const [n,p] of poses.entries()){
  const model=models[n]
  for(let i=0;i<pts.length;i++){
   const xy=project(pts[i],p,model)
   coords[i*2]=xy[0];coords[i*2+1]=xy[1]
  }
  for(let j=0;j<indices.length;j+=3){
   const temple=name==='glasses'&&j<ranges.front.offset
   if(temple&&!model.visible[j<ranges.r.offset?'l':'r']){occluded++;continue}
   const a=indices[j]*2,b=indices[j+1]*2,c=indices[j+2]*2
   const ratio=((coords[b]-coords[a])*(coords[c+1]-coords[a+1])-(coords[c]-coords[a])*(coords[b+1]-coords[a+1]))/base[j/3]
   triangles++
   assert.ok(Number.isFinite(ratio))
   if(temple)templeMin=Math.min(templeMin,ratio)
   else if(ratio<min){min=ratio;worst={name,xy:pts[a/2].slice(0,2).map(Math.round),yaw:p.yaw,pitch:p.pitch,tilt:p.tilt,sway:p.sway}}
   if(ratio<=0)inverted++
   max=Math.max(max,ratio)
  }
 }
}
assert.equal(vertices,rig.vertices)
console.log(JSON.stringify({poses:poses.length,vertices,triangles,occluded,inverted,min,templeMin,max,worst}))
assert.equal(inverted,0)
assert.ok(min>.095&&templeMin>.01,'near collapse or fold')
// Approximate landmarks observed on Dot and Antigravity reference sheets.
// Comparing landmarks tests perspective, not pixel-level identity.
const original=[[540,556],[730,556],[645,662],[639,840],[639,740],[228,462],[1004,465]]
const refs=[
 [1,0,[[638,545],[800,547],[768,651],[727,828],[740,726],[253,456],[947,470]]],
 [-1,0,[[470,550],[645,548],[522,660],[556,832],[551,733],[281,470],[998,456]]],
 [0,1,[[536,502],[728,502],[646,577],[636,797],[636,677],[228,485],[1008,488]]],
 [0,-1,[[538,585],[729,585],[646,705],[637,864],[637,775],[239,443],[999,446]]]
]
const deltas=refs.flatMap(([yaw,pitch,targets])=>original.map(([x,y],i)=>{
 const part=['eye_l','eye_r','nose','face','mouth','ear_l','ear_r'][i]
 const [u,v]=project(weights(part,x,y),{...rest,yaw,pitch})
 return Math.hypot(u-targets[i][0],v-targets[i][1])
}))
console.log('Reference anchors',deltas.length,'mean px',(deltas.reduce((t,n)=>t+n)/deltas.length).toFixed(2),'max px',Math.max(...deltas).toFixed(2))
assert.ok(Math.max(...deltas)<13)
for(let i=0;i<=100;i++)for(const round of [0,.25,.5,1])for(const smile of [0,.42,1]){
 const mix=mouthWeights({...rest,open:i/100,round,smile})
 assert.ok(mix.every(v=>v>=-1e-7&&v<=1)&&mix.reduce((a,b)=>a+b)<=1.000001)
}
assert.deepEqual(trackerPose({}),rest)
assert.ok(Math.abs(trackerPose({ParamAngleZ:10}).tilt-7.8)<1e-6)
assert.ok(automaticBlink(2.7)===1&&automaticBlink(3)===0)
for(const cfg of Object.values(springTypes)){
 const spring=new Spring(cfg)
 for(let i=0;i<360;i++)spring.step(1,1/60)
 assert.ok(Math.abs(1-spring.x)<.0001)
}
console.log('OK — 28 source hashes, mesh orientation, ear and face anchors, 1212 lip blends, neutral tracking, blink and springs')
