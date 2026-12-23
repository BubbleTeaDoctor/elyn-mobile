// Measured lip commissures and nine samples of the oral fissure on the
// 1254-pixel source canvas. Each pair marks the upper/lower inner lip.
// End samples are 1 px thick, retaining the direction of each painted tip.
export const lipKeys={
 mouth:[580,697, 738.5,739.5,739.5,741,738,740,736.5,738.5,739,741,736.5,738.5,737,739,738,740,737.5,738.5],
 speak:[578,698, 740.5,741.5,741,743,738,743,734,745,736,747,734,745,736,742,740,742,738.5,739.5],
 open: [582,694, 745.5,746.5,743,752,738,758,734,762,736,764,734,762,737,758,743,751,745.5,746.5],
 round:[587,690, 741.5,742.5,743,745,742,744,736,746,736,749,736,746,741,743,742,744,741.5,742.5],
 smile:[571,704, 729.5,730.5,735,737,736,738,735.5,737.5,738,741,736,738,736,738,734,736,727.5,728.5]
}
export function lipAtlas(){
 const atlas=new Float32Array(120)
 // Source positions name pixels. The textures use pixel centres.
 atlas.set(Object.values(lipKeys).flat().map(x=>x+.5))
 return atlas
}
export function mixContours(atlas,[a,b,c,d],smile=0,detail){
 for(let i=0;i<20;i++){
  atlas[100+i]=atlas[i]*(1-a-b-c-d)+atlas[20+i]*a+atlas[40+i]*b+atlas[60+i]*c+atlas[80+i]*d
 }
 // Lift and spread mouth corners independently of the open texture.
 if(smile>0){
  const extra=smile*(1-d*.45)
  atlas[100]-=3*extra;atlas[101]+=3*extra
  for(let i=0;i<9;i++){
   const k=102+2*i,raise=extra*8*Math.pow(Math.abs(i-4)/4,2)
   atlas[k]-=raise;atlas[k+1]-=raise
  }
 }
 // Retarget each lip corner independently. Keep the oral aperture positive
 // so a narrow purse or asymmetrical grin cannot invert the texture.
 if(detail){
  const c=(v,lo=-1,hi=1)=>Math.max(lo,Math.min(hi,Number.isFinite(v)?v:0))
  const w=c(detail.lipWidth),purse=c(detail.purse,0),x=c(detail.lipX)*6
  const width=11*w-9*purse
  atlas[100]=Math.max(557,atlas[100]-width+x)
  atlas[101]=Math.min(718,atlas[101]+width+x)
  for(let i=0;i<9;i++){
   const k=102+2*i,u=i/8,center=Math.sin(Math.PI*u),l=(1-u)**3,r=u**3
   // The symmetric smile texture already raises both corners. Additional
   // one-sided deformation is only the excess above that common smile.
   const common=Math.max(0,Math.min(c(detail.cornerL),c(detail.cornerR)))
   const shift=-15*(l*(c(detail.cornerL)-.55*common)+r*(c(detail.cornerR)-.55*common))
   const a=atlas[k]+shift,b=atlas[k+1]+shift,mid=(a+b)/2
   const gap=Math.max(.8,b-a),active=c(detail.open,0)
   const press=c(detail.lipPress,0),upper=c(detail.lipUpper,0),lower=c(detail.lipLower,0)
   const reduction=1-.30*press*(1-active)
   // Upper/lower lift only exposes the already visible cavity, never
   // generates a hole when a person is visibly pressing closed lips.
   const lift=active*center*4*upper,drop=active*center*4*lower
   atlas[k]=mid-gap*reduction*.5-lift
   atlas[k+1]=mid+gap*reduction*.5+drop
  }
 }
 return atlas
}
// Keep the same cubic interpolation on the CPU and GPU. This is also used to
// check the full path of moving lip corners, including blends and round lips.
export function contourAt(atlas,form,u){
 const x=Math.min(8,Math.max(0,u*8)),j=Math.min(7,Math.floor(x)),f=x-j
 const sample=(i,k)=>atlas[form*20+2+2*Math.max(0,Math.min(8,i))+k]
 const p=[0,1].map(k=>{
  const a=sample(j-1,k),b=sample(j,k),c=sample(j+1,k),d=sample(j+2,k)
  return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
 })
 p[1]=Math.max(p[1],p[0]+.75)
 return p
}
export function mapLip(atlas,form,x,y){
 const u=(x-atlas[100])/(atlas[101]-atlas[100])
 const [a,b]=contourAt(atlas,5,u),[c,d]=contourAt(atlas,form,u)
 const s=Math.min(1,Math.max(0,(y-a)/(b-a)))
 return [atlas[form*20]*(1-u)+atlas[form*20+1]*u,y+(c-a)*(1-s)+(d-b)*s]
}
