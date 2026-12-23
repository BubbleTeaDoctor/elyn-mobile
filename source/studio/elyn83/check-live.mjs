import {strict as assert} from 'node:assert'
import {rest} from './rig.mjs'
const origin=process.argv.includes('--verify')?'http://127.0.0.1:48187':'http://127.0.0.1:48186'
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
const url=origin+'/live'
for(const name of ['/','/app.js','/art.js','/style.css','/rig.json','/mediapipe/face_landmarker.task',
  ...['internal','module_internal','nosimd_internal'].flatMap(n=>['js','wasm'].map(ext=>'/mediapipe/wasm/vision_wasm_'+n+'.'+ext))]){
 const res=await fetch(origin+name,{method:'HEAD'})
 assert.equal(res.status,200,name)
 assert.ok(+res.headers.get('content-length')>0,name)
}
assert.equal((await fetch(origin+'/studio/package.json')).status,404)
const packet={pose:{...rest,yaw:-.16234},zoom:1.13,hidden:['pendant_l']}
const live=await fetch(url,{signal:AbortSignal.timeout(6000)})
assert.equal(live.headers.get('content-type'),'text/event-stream')
const reader=live.body.pipeThrough(new TextDecoderStream()).getReader()
const send=(info,src=origin)=>fetch(url,{method:'POST',headers:{Origin:src,'Content-Type':'application/json'},body:JSON.stringify(info)})
try{
 assert.equal((await send(packet,'https://example.invalid')).status,403)
 assert.equal((await send({...packet,pose:{}})).status,400)
 assert.equal((await send(packet)).status,204)
 const match='data: '+JSON.stringify(packet)+'\n\n'
 let received=''
 while(!received.includes(match)){
  const {done,value}=await reader.read()
  assert.ok(!done);received+=value
 }
 console.log('OK — 12 local resources, blocked foreign origin and invalid packets, stage received same pose, zoom and visibility')
}finally{await reader.cancel()}
