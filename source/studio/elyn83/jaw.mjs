import {weights,project} from './rig.mjs'

// Edge of the painted jaw, ordered from screen left to right at rest. These
// landmarks use the face rig, including lip opening and the combined turn.
const contour=[
 [446,632],[457,660],[471,700],[481,720],[494,740],[511,760],[532,780],
 [557,800],[576,820],[589,830],[599,835],[610,840],[628,843],[645,840],
 [657,835],[666,830],[681,820],[707,800],[730,780],[752,760],[769,740],
 [782,720],[791,700],[805,660],[812,632]
].map(([x,y])=>weights('face',x,y))
export const jawSamples=21,originX=427,stepX=20
export function contactLine(p,model,result=new Float32Array(jawSamples)){
 const path=contour.map(w=>project(w,p,model))
 for(let i=0;i<jawSamples;i++){
  const x=originX+stepX*i
  let bottom=-Infinity
  for(let k=1;k<path.length;k++){
   const [a,t]=path[k-1],[b,u]=path[k]
   if(x<Math.min(a,b)||x>Math.max(a,b))continue
   bottom=Math.max(bottom,Math.abs(b-a)<.001?Math.max(t,u):t+(x-a)/(b-a)*(u-t))
  }
  result[i]=Number.isFinite(bottom)?bottom:Math.min(path[0][1],path.at(-1)[1])
 }
 return result
}
