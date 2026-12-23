import {build} from 'vite'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {PNG} from 'pngjs'
import {strict as assert} from 'node:assert'
import {stack,variants,textures,makeMesh,shape,drawOrder} from './rig.mjs'
import {frames} from './optics.mjs'
import {drops} from './turn.mjs'
import {lipKeys} from './lips.mjs'
import {layerBytes,refined} from './sources.mjs'
const dir=fileURLToPath(new URL('./',import.meta.url))
const root=resolve(dir,'../..'),out=resolve(root,'player/v83')
mkdirSync(out,{recursive:true})
const data={version:'8.3',size:1254,shape,stack,drawOrder,frames,drops,lipKeys,refined,variants,rects:{},parts:{},sources:{}}
for(const id of textures){
 const bytes=layerBytes(id)
 const png=PNG.sync.read(bytes)
 assert.equal(png.width,1254);assert.equal(png.height,1254)
 let l=1254,t=1254,r=0,b=0,count=0,soft=0
 for(let i=0;i<1254*1254;i++){
   const alpha=png.data[4*i+3]
   if(alpha<1)continue
   const x=i%1254,y=Math.floor(i/1254)
   l=Math.min(x,l);r=Math.max(x+1,r);t=Math.min(y,t);b=Math.max(y+1,b)
   count++;if(alpha<255)soft++
 }
 assert.ok(count>120 && count<1254*1254*.9 && soft>0,id+' alpha')
 data.parts[id]={bbox:[l,t,r,b],count,soft,sha256:createHash('sha256').update(bytes).digest('hex')}
 data.sources[id]='data:image/png;base64,'+bytes.toString('base64')
}
let vertices=0
for(const name of stack){
 const list=(variants[name]||[name]).map(n=>data.parts[n].bbox)
 const rect=[0,1,2,3].map(k=>k<2?Math.max(0,Math.min(...list.map(r=>r[k]))-6):Math.min(1254,Math.max(...list.map(r=>r[k]))+6))
 data.rects[name]=rect
 const m=makeMesh(name,rect)
 vertices+=(m.nx+1)*(m.ny+1)
}
const {sources,...description}=data
const result=await build({configFile:false,root:dir,resolve:{dedupe:['@mediapipe/tasks-vision']},publicDir:false,logLevel:'warn',build:{
  target:'es2022',write:false,minify:'esbuild',lib:{entry:resolve(dir,'main.js'),formats:['iife'],name:'ElynV8'},
  rollupOptions:{output:{inlineDynamicImports:true}}
}})
const code=[result].flat().flatMap(r=>r.output).find(a=>a.type==='chunk'&&a.isEntry).code
writeFileSync(resolve(out,'app.js'),code)
writeFileSync(resolve(out,'art.js'),'window.ELYN8='+JSON.stringify(data)+';')
writeFileSync(resolve(out,'rig.json'),JSON.stringify({...description,vertices},null,2)+'\n')
for(const file of ['index.html','style.css'])copyFileSync(resolve(dir,file),resolve(out,file))
console.log('Elyn V8.3',textures.length,'source PNGs,',stack.length,'meshes,',vertices,'vertices',code.length,'JS bytes')
