// Screen-space keyforms. Columns: rest x,y, looking left x,y, looking right x,y.
// Hand-placed from the three Dot views, in the same 1254px coordinate space.
// Keep the jaw contour independent of the movement of the lips and nose.
const skin=[
 [417,290,390,290,480,290],[639,290,551,288,740,285],[843,290,777,290,880,290],
 [455,395,414,395,536,389],[640,391,550,388,748,383],[806,395,727,391,855,386],
 [423,495,392,492,486,490],[478,505,417,502,571,497],[552,512,477,507,650,502],
 [610,522,527,517,712,511],[678,517,580,511,766,505],[758,503,668,498,829,492],
 [836,494,772,490,875,481],
 // Canthi, iris centres and lash wings. Both eyes keep their own scale.
 [417,555,392,550,479,547],[464,543,408,538,559,533],
 [492,548,430,543,590,538],[540,556,469,550,637,546],[587,568,507,562,685,558],
 [636,551,545,545,730,540],
 [685,568,592,562,770,556],[730,556,640,549,805,544],[778,548,690,540,842,535],
 [806,540,723,533,860,527],[839,555,786,548,880,542],
 [486,592,425,587,579,584],[546,598,472,592,639,589],[727,596,635,589,804,583],
 [786,591,700,583,850,578],
 // Nasal root, bridge, tip and wings.
 [638,589,536,584,744,578],[639,628,528,623,754,618],
 [605,671,502,666,714,659],[645,662,523,658,770,651],[673,675,568,670,787,663],
 [618,681,510,671,730,669],[656,681,546,676,780,659],
 [639,695,538,690,751,682],
 // Corners, cupid's bow, lower lip. The dark centre line remains continuous.
 [581,739,501,732,680,728],[639,740,551,733,739,726],[695,739,608,734,785,724],
 [635,769,552,762,733,755],
 // Temple, cheek, jaw angles, rounded apex and off-silhouette guards.
 [420,615,404,610,471,607],[837,615,789,608,862,603],
 [438,600,407,595,497,591],[820,600,767,593,861,588],
 [457,660,433,654,508,651],[802,660,759,653,844,648],
 [473,700,450,695,526,690],[788,700,745,693,827,688],
 [497,740,470,734,553,730],[766,740,717,733,808,728],
 [525,770,488,765,588,760],[741,770,681,764,790,758],
 [561,800,507,795,633,789],[707,800,643,794,776,787],
 [587,820,521,814,664,808],[680,820,608,815,760,807],
 [602,835,530,827,686,820],[628,843,555,835,718,829],[651,839,580,831,744,825],
 [415,866,412,861,483,855],[842,866,774,857,860,850]
]

// Rotation of the scalp around the same head pivot, without projecting the
// nose and orbits onto bangs. The earlobes also act as pendant hinge pins.
const scalp=[
 [0,0,0,0,0,0],[1254,0,1254,0,1254,0],[625,102,607,99,659,102],
 [337,335,339,338,344,332],[465,283,416,281,548,280],[648,310,561,307,750,306],
 [845,290,768,286,874,281],[928,374,930,367,913,365],
 [228,462,277,466,253,455],[1004,465,998,456,947,470],
 [350,488,356,490,362,482],[915,483,898,478,897,481],
 [378,517,386,520,427,509],[880,510,830,500,876,499],
 [438,488,395,484,538,480],[643,386,552,383,752,381],[808,486,714,480,867,477],
 [416,647,407,647,451,645],[835,647,808,646,843,643],
 [459,574,403,569,536,565],[794,575,703,569,842,563],
 [483,699,431,694,528,693],[790,696,736,691,831,687],
 [280,721,289,720,292,719],[962,710,953,705,949,706],
 [426,891,412,888,448,888],[835,896,813,893,844,892],
 [0,930,0,930,0,930],[1254,930,1254,930,1254,930],
 [627,962,599,959,661,959],[0,1254,0,1254,0,1254],[1254,1254,1254,1254,1254,1254]
]

// Regularized thin-plate spline. Solve four displacements together once,
// evaluate only when building the vertex buffers. No per-frame fitting.
function plate(points,lambda){
 const n=points.length,m=n+3
 const k=(x,y)=>{
  const s=x*x+y*y
  return s>1e-15?s*Math.log(s):0
 }
 const norm=points.map(([x,y,l,t,r,b])=>[(x-630)/200,(y-565)/200,l-x,t-y,r-x,b-y])
 const a=Array.from({length:m},()=>new Float64Array(m+4))
 for(let i=0;i<n;i++){
  const [x,y,...delta]=norm[i]
  for(let j=0;j<n;j++)a[i][j]=i===j?lambda:k(x-norm[j][0],y-norm[j][1])
  a[i][n]=a[n][i]=1
  a[i][n+1]=a[n+1][i]=x
  a[i][n+2]=a[n+2][i]=y
  a[i].set(delta,m)
 }
 for(let i=0;i<m;i++){
  let pivot=i
  for(let j=i+1;j<m;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j
  const row=a[pivot]
  a[pivot]=a[i];a[i]=row
  const div=row[i]
  if(Math.abs(div)<1e-12)throw Error('Degenerate head controls')
  for(let j=i;j<m+4;j++)row[j]/=div
  for(let j=0;j<m;j++){
   if(j===i)continue
   const f=a[j][i]
   for(let c=i;c<m+4;c++)a[j][c]-=f*row[c]
  }
 }
 return (px,py)=>{
  const x=(px-630)/200,y=(py-565)/200,out=[0,0,0,0]
  for(let t=0;t<4;t++)out[t]=a[n][m+t]+x*a[n+1][m+t]+y*a[n+2][m+t]
  for(let i=0;i<n;i++){
   const value=k(x-norm[i][0],y-norm[i][1])
   for(let j=0;j<4;j++)out[j]+=a[i][m+j]*value
  }
  return out
 }
}
const profile=plate(skin,0.85)
const gate=(a,b,x)=>{
 const t=Math.min(1,Math.max(0,(x-a)/(b-a)))
 return t*t*(3-2*t)
}
// The painted glint crosses the nasal dorsum between the bridge and tip.
// Measure the glint separately from the nose centre. Continue the tip into
// the columella: stopping its depth at the nostril row pinches both wings.
export function nasalBand(x,y){
 const crest=638+1.6*Math.exp(-(((y-581)/15)**2))-2.2*Math.exp(-(((y-603)/17)**2))
  +8.5*gate(623,660,y)
 const d=x-crest
 const f=gate(512,554,y)*gate(722,675,y)*gate(78,21,Math.abs(d))
 const rise=Math.max(0,Math.min(1,(y-546)/116))
 const t=rise-.23*gate(659,720,y)
 return [f,d,t,crest]
}
export const skinTurn=profile
export const hairTurn=plate(scalp,1.04)

// Outline of the face mesh through the temple. In the source atlas the
// face layer contains a rectangular piece of both ears and some back hair.
// Row ends keep a few pixels of overlap with the independent ear meshes.
const silhouette=[
 [420,407,850],[490,414,843],[540,423,837],[580,433,824],
 [600,438,820],[620,443,815],[640,450,810],[660,456,805],
 [680,463,798],[700,471,791],[720,481,782],[740,494,769],
 [760,511,756],[782,534,738],[800,557,719],[820,576,703],
 [842,580,700],[860,580,700]
]
export function skinEdges(y){
 if(y<420)return [407,850]
 let i=1
 while(i<silhouette.length-1&&y>silhouette[i][0])i++
 const [ya,l,r]=silhouette[i-1],[yb,ll,rr]=silhouette[i]
 const s=(y-ya)/(yb-ya)
 return [l+s*(ll-l),r+s*(rr-r)]
}

// Shared coordinates for the stud in the lobe and the swivel below the hoop.
export const drops={
 l:{pin:[414,635],swivel:[417,670]},
 r:{pin:[837,635],swivel:[835,670]}
}
