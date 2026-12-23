// One rigid 3-D frame. The bridge, both optical planes and both arms
// meet along fixed seams. A shallow face-form angle keeps the far hinge
// near the temple, rather than floating beyond the cheek at 25 degrees.
export const frames=Object.freeze({
 l:{pin:[378,517],hinge:448,inner:612},
 r:{pin:[880,510],hinge:828,inner:660}
})
const cx=637,cy=568,F=2600,D=236,back=139,wrap=31
export function headVertex(x,y,z){
 const scale=1+(D-z)/F
 return [(x-cx)*scale,(y-cy)*scale,z]
}
export function frameVertex(x,y){
 const {pin,hinge,inner}=x<cx?frames.l:frames.r
 // Interpolate reciprocal distance, so each lens is exactly planar in 3-D.
 // All three transitions meet at the same points even at grazing angles.
 const t=Math.max(0,(x-inner)/(hinge-inner))
 const corner=wrap/(F+wrap)
 const arm=(x-hinge)/(pin[0]-hinge)
 const ratio=t<=1?t*corner:corner+arm*(back/(F+back)-corner)
 const scale=1/(1-ratio)
 return [(x-cx)*scale,(y-cy)*scale,D+F*(1-scale)]
}
export function opticalTransform(p){
 const a=p.yaw,b=p.pitch
 // C1 through the horizon, keeping both measured pitch endpoints.
 const yaw=.44*a,pitch=b*(.1745+.0475*b),roll=-a*(.003+.008*a)
 const c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch)
 const r=Math.cos(roll),t=Math.sin(roll)
 // Pitch, yaw, then the small in-plane head rotation in the two Dot poses.
 // Columns are orthonormal. The roll slider is applied to the whole head later.
 const rotation=[[c*r,c*t,-s],[s*v*r-u*t,s*v*t+u*r,c*v],[s*u*r+v*t,s*u*t-v*r,c*u]]
 const translation=[a*a,-7*a*a-3*a,0]
 const matrix=new Float32Array(16)
 for(const [i,[X,Y,Z]] of [...rotation,translation].entries()){
  const w=(i===3?1+D/F:0)-Z/F
  matrix.set([X+cx*w,Y+cy*w,Z,w],i*4)
 }
 const at=(x,y)=>projectFrame(matrix,...frameVertex(x,y))
 const visible={}
 for(const [k,{pin:[x,y],hinge}] of Object.entries(frames)){
  const A=at(x,y),B=at(hinge,y),C=at(hinge,y+40)
  // When a temple turns edge-on, it passes behind its end piece. Its reverse
  // face is inside the head. Never mirror the front paint back across the lens.
  const ratio=((B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0]))/(40*(hinge-x))
  visible[k]=ratio>.018
 }
 return {rotation,translation,matrix,at,visible}
}
export function projectFrame(m,x,y,z){
 const d=m[3]*x+m[7]*y+m[11]*z+m[15]
 return [(m[0]*x+m[4]*y+m[8]*z+m[12])/d,(m[1]*x+m[5]*y+m[9]*z+m[13])/d]
}
// At rest, the 3-D surface projects exactly to the painted UV. Subtract
// its four endpoint displacements once when binding the mesh. Only the
// residual registration to the source views needs to be interpolated.
// All inner features then rotate with the real frame, including mid-turns.
const axisViews=[[-1,0],[1,0],[0,1],[0,-1]].map(([yaw,pitch])=>opticalTransform({yaw,pitch}).matrix)
export function cardinals(x,y,point){
 return axisViews.flatMap(m=>{
  const [u,v]=projectFrame(m,...point)
  return [u-x,v-y]
 })
}
export function bindHead(w,reference){
 const scale=w[23]
 if(!scale)return w
 const [lx,ly,rx,ry,ux,uy,dx,dy]=reference||cardinals(w[0],w[1],w.slice(20,23))
 w[2]-=.5*scale*(rx-lx);w[3]-=.5*scale*(rx+lx)
 w[15]-=.5*scale*(ry-ly);w[6]-=.5*scale*(ry+ly)
 w[4]-=scale*uy;w[5]-=scale*dy
 if(w[19]===2){w[16]-=scale*ux;w[17]-=scale*dx}
 return w
}
export function rigidOffset(w,m){
 if(!w[23])return [0,0]
 const [x,y]=projectFrame(m.matrix,w[20],w[21],w[22])
 return [(x-w[0])*w[23],(y-w[1])*w[23]]
}
