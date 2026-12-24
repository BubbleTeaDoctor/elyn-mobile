import assert from 'node:assert/strict'
import {measureFace,createCalibration,assistMouth,captureExpression} from './capture.mjs'
import {trackerPose,rest} from './rig.mjs'

const ratio=480/640
function points(eyeL=.205,eyeR=.205,lip=0,mouthWidth=.2){
 const p=Array.from({length:478},()=>({x:.5,y:.5,z:0}))
 const gap=(indices,x1,x2,y,r)=>{
  const [a,b,c,d,e,f,g,h]=indices
  p[a]={x:x1,y}; p[b]={x:x2,y}
  const delta=r*(x2-x1)/ratio
  for(const [i,j,t] of [[c,d,.25],[e,f,.5],[g,h,.75]]){
   const x=x1+(x2-x1)*t
   p[i]={x,y:y-delta/2};p[j]={x,y:y+delta/2}
  }
 }
 gap([33,133,160,144,159,145,158,153],.25,.37,.38,eyeL)
 gap([362,263,385,380,386,374,387,373],.63,.75,.38,eyeR)
 gap([61,291,82,87,13,14,312,317],.5-mouthWidth/2,.5+mouthWidth/2,.65,lip)
 return p
}
const measure=(...args)=>measureFace(points(...args),640,480,true)
const neutral=measure()
const calibration=createCalibration()
for(let i=0;i<20;i++)calibration.observe(neutral,i*33,i,{ParamMouthOpenY:0.02,ParamMouthPucker:.92})
assert.ok(calibration.calibrate(627),'neutral calibration')
const reference=calibration.reference
const pose=(params,m)=>trackerPose(params,{measure:m,reference})
const open=pose({ParamEyeLOpen:.48,ParamEyeROpen:.54,ParamMouthPucker:.92,ParamMouthOpenY:.2},neutral)
assert.ok(open.shutL<.04&&open.shutR<.04,'relaxed eyes stay open despite misleading scores')
assert.equal(open.open,0,'closed lip overrides incorrect jaw score')
assert.equal(open.round,0,'closed lip gates round and pucker')
const shut=pose({ParamEyeLOpen:.55,ParamEyeROpen:.6},measure(.008,.008))
assert.equal(shut.shutL,1,'left visibly closed')
assert.equal(shut.shutR,1,'right visibly closed')
const wink=pose({ParamEyeLOpen:.6,ParamEyeROpen:.6},measure(.008,.205))
assert.equal(wink.shutL,1);assert.ok(wink.shutR<.05,'preserve wink')
const speaking=pose({ParamMouthOpenY:.02,ParamMouthPucker:.9},measure(.205,.205,.12))
assert.ok(speaking.open>.35,'small visual speaking gap independent of lagging jaw score')
const big=pose({ParamMouthOpenY:.65,ParamMouthPucker:.95},measure(.205,.205,.28,.215))
assert.ok(big.open>.7&&big.round<.1,'wide A cannot be a full O')
const rounded=pose({ParamMouthOpenY:.14,ParamMouthPucker:.9,ParamMouthFunnel:.9},measure(.205,.205,.12,.168))
assert.ok(rounded.round>.10&&rounded.round>big.round,'round lip distinction')
assert.equal(assistMouth(0,1),0,'noise cannot open sealed mouth')
assert.equal(assistMouth(.5,0),.5,'silence cannot close a speaking mouth')
const shutAgain=pose({ParamMouthOpenY:.8,ParamMouthPucker:1},neutral)
assert.equal(shutAgain.open,0,'subsequent closure overrides stale input')
assert.equal(shutAgain.round,0)
assert.deepEqual(trackerPose({}),rest)
// Iris centers are in the raw, unmirrored camera image.
function gazePoints(x=0,y=0,shutL=.205,shutR=.205){
 const p=points(shutL,shutR)
 p[468]={x:.31+x*.12,y:.38+y*.12/ratio}
 p[473]={x:.69+x*.12,y:.38+y*.12/ratio}
 return p
}
const gcal=createCalibration()
const gm=(p,mirror=true)=>measureFace(p,640,480,mirror)
const base=gm(gazePoints(.04,-.025))
for(let i=0;i<20;i++)gcal.observe(base,i*33,i,{ParamEyeBallX:.3,ParamEyeBallY:-.4})
assert.ok(gcal.calibrate(627))
const gp=(p,previous)=>trackerPose({ParamEyeBallX:.3,ParamEyeBallY:-.4},{measure:gm(p),reference:gcal.reference,previous})
const center=gp(gazePoints(.04,-.025))
assert.equal(center.lookX,0);assert.equal(center.lookY,0)
const right=gp(gazePoints(-.13,-.025)),left=gp(gazePoints(.19,-.025))
const up=gp(gazePoints(.04,-.105)),down=gp(gazePoints(.04,.065))
assert.ok(right.lookX>.8&&left.lookX<-.8)
assert.ok(up.lookY>.55&&down.lookY<-.65)
assert.ok(Math.abs(right.lookY)<.01&&Math.abs(up.lookX)<.01)
const rotated=gazePoints(-.13,-.025).map(({x,y})=>{
 const dx=x-.5,dy=(y-.5)*ratio,angle=.31
 return {x:.5+.7*(dx*Math.cos(angle)-dy*Math.sin(angle)),
 y:.5+.7*(dx*Math.sin(angle)+dy*Math.cos(angle))/ratio}
})
assert.ok(Math.abs(gp(rotated).lookX-right.lookX)<1e-6,'roll and scale invariant')
assert.ok(Math.abs(gm(gazePoints(-.13)).irisLX+gm(gazePoints(-.13),false).irisRX)<1e-6,'mirror direction')
const closedGaze=gp(gazePoints(.19,.065,.002,.002),right)
assert.equal(closedGaze.lookX,right.lookX);assert.equal(closedGaze.lookY,right.lookY)
const winkGaze=gp(gazePoints(-.13,-.025,.002,.205))
assert.ok(winkGaze.lookX>.8)
const fallback=trackerPose({ParamEyeBallX:-.3,ParamEyeBallY:.3},{measure:neutral,reference:gcal.reference})
assert.ok(fallback.lookX<-.7&&fallback.lookY>.9)
console.log('PASS: centered ocular tracking, calibrated horizontal and vertical gaze, independent head roll/scale, mirror, wink, blink hold, fallback',JSON.stringify({right:right.lookX,left:left.lookX,up:up.lookY,down:down.lookY}))
console.log('PASS: geometry-based closed/open eyes, wink, sealed mouth against stale jaw, small speaking aperture, vowel A/O separation, mic non-override; values:',JSON.stringify({shut:shut.shutL,relaxed:open.shutL,speaking:speaking.open,big:big.open,rounded:rounded.round}))

// Slow phones must retain a calibrated expression between camera frames.
const slow=createCalibration()
for(let i=0;i<5;i++)slow.observe({...neutral,blinkL:.1,blinkR:.1,rawSmile:.05},i*450,i,{ParamMouthForm:0})
assert.ok(slow.calibrate(1900),'slow neutral calibration')
assert.ok(slow.beginClosed(2200))
let prev=rest
for(let i=0;i<8;i++){
 const m={...measure(.113,.113),blinkL:i===0?.97:.23,blinkR:i===0?.97:.23}
 prev=trackerPose({ParamEyeLOpen:.9,ParamEyeROpen:.9},{measure:m,reference:slow.reference,previous:prev})
 assert.equal(prev.shutL,1,'sustained closed eye even when blendshape fades')
 assert.equal(prev.shutR,1)
 slow.observe(m,2200+i*450,10+i)
}
assert.ok(slow.calibrateClosed(5400),'calibrate naturally small aperture')
const stillClosed=trackerPose({ParamEyeLOpen:1,ParamEyeROpen:1},{measure:{...measure(.129,.129),blinkL:.11,blinkR:.11},reference:slow.reference,previous:prev})
assert.equal(stillClosed.shutL,1);assert.equal(stillClosed.shutR,1)
const reopened=trackerPose({ParamEyeLOpen:.8,ParamEyeROpen:.8},{measure:{...neutral,blinkL:.1,blinkR:.1},reference:slow.reference,previous:stillClosed})
assert.equal(reopened.shutL,0);assert.equal(reopened.shutR,0)
const closedSmile=trackerPose({ParamMouthForm:-.2},{measure:{...neutral,rawSmile:.8},reference:slow.reference})
assert.equal(closedSmile.open,0);assert.ok(closedSmile.smile>.9,'raw smile independent of misleading compensated mouth form')
const openSmile=trackerPose({ParamMouthForm:-.2,ParamMouthOpenY:.6},{measure:{...measure(.205,.205,.22,.22),rawSmile:.8},reference:slow.reference})
assert.ok(openSmile.open>.65&&openSmile.smile>.9,'open and smile coexist')
const {lipAtlas,mixContours,contourAt}=await import('./lips.mjs')
const neutralOpen=mixContours(lipAtlas(),[0,1,0,0])
const smilingOpen=mixContours(lipAtlas(),[0,1,0,0],1)
assert.ok(contourAt(smilingOpen,5,0)[0]<contourAt(neutralOpen,5,0)[0]-2.5)
assert.deepEqual(contourAt(smilingOpen,5,.5),contourAt(neutralOpen,5,.5))
console.log('PASS: sustained blink across slow frames, custom closed calibration, reopen, closed/open smile and independent corner lift')

// Expanded shape controls remain independent, continuous, and bounded.
const gr={...gcal.reference,rawLookX:0,rawLookY:0}
const conflict={...gm(gazePoints(.04,-.025)),irisLX:gr.irisLX+.13,irisRX:gr.irisRX-.10,rawLookX:0,rawLookY:0}
const conflictPose=trackerPose({},{measure:conflict,reference:gr,previous:rest})
assert.ok(Math.abs(conflictPose.lookX)<.05,'single-reflection contradictory irises do not jump')
const glanceDown=trackerPose({},{measure:{...measure(.085,.085),rawLookY:-.9,blinkL:.1,blinkR:.1},reference:{...reference,rawLookY:0}})
assert.ok(glanceDown.shutL<.95&&glanceDown.shutR<.95,'downward gaze not classified as fully shut')
const n={...neutral,rawSmile:.05,smileL:.05,smileR:.05,rawPucker:.07,rawPress:.03,rawMouthX:0,cornerL:0,cornerR:0}
const mp=(m)=>trackerPose({},{measure:{...n,...m},reference:{...reference,...n}})
const lipPurse=mp({width:n.width*.78,rawPucker:.78})
assert.ok(lipPurse.purse>.85&&lipPurse.lipWidth<-.65&&lipPurse.open===0)
const lipPress=mp({rawPress:.9})
assert.ok(lipPress.lipPress>.9&&lipPress.open===0)
const frown=mp({frownL:.9,frownR:.8,cornerL:-.08,cornerR:-.08})
assert.ok(frown.cornerL<-.8&&frown.cornerR<-.8&&frown.open===0)
const smirk=mp({smileL:.85,cornerL:.08,rawMouthX:-.5})
assert.ok(smirk.cornerL>.8&&Math.abs(smirk.cornerR)<.05&&smirk.lipX<-.8)
const spread=mp({width:n.width*1.2,stretch:.7,rawUpper:.7,rawLower:.7,lip:.09})
assert.ok(spread.lipWidth>.65&&spread.lipUpper>.85&&spread.lipLower>.85&&spread.open>.20)
const {mouthWeights}=await import('./render.mjs')
let cases=0
for(const open of [0,.15,.55,1])for(const w of [-1,0,1])for(const l of [-1,0,1])for(const r of [-1,0,1])for(const x of [-1,0,1])for(const purse of [0,1])for(const press of [0,1]){
 const p={...rest,open,lipWidth:w,cornerL:l,cornerR:r,lipX:x,purse,lipPress:press,lipUpper:1,lipLower:1}
 const a=mixContours(lipAtlas(),mouthWeights(p),0,p)
 assert.ok(a[100]>=557&&a[101]<=718&&a[101]-a[100]>55)
 for(let i=0;i<=32;i++){
  const [u,v]=contourAt(a,5,i/32)
  assert.ok(Number.isFinite(u)&&Number.isFinite(v)&&v>u&&u>705&&v<807)
  if(!open)assert.ok(v-u<4,'closed mouth cannot be opened by other controls')
 }
 cases++
}
console.log('PASS: false-gaze rejection, downward gaze, purse, press, frown, one-sided grin, spread, upper and lower lip; bounds across',cases,'combined oral shapes')

// iPhone-like weak geometry but consistently separable scalar blink signal.
const phone=createCalibration()
for(let i=0;i<6;i++)phone.observe({...neutral,blinkL:.10,blinkR:.12},i*90,i,{ParamMouthForm:0})
assert.ok(phone.calibrate(470))
let phonePrevious=rest
const weakClosed={...measure(.184,.184),blinkL:.48,blinkR:.50}
assert.ok(phone.beginClosed(800))
for(let i=0;i<10;i++)phone.observe(weakClosed,900+i*300,i+10)
assert.ok(phone.calibrateClosed(3800),'closed calibration accepts a clear raw blink even with nearly open landmark gap')
for(let i=0;i<10;i++){
 phonePrevious=trackerPose({ParamEyeLOpen:1,ParamEyeROpen:1},{measure:weakClosed,reference:phone.reference,previous:phonePrevious,ios:true})
 assert.equal(phonePrevious.shutL,1);assert.equal(phonePrevious.shutR,1)
}
const phoneOpen=trackerPose({ParamEyeLOpen:1,ParamEyeROpen:1},{measure:{...neutral,blinkL:.1,blinkR:.12},reference:phone.reference,previous:phonePrevious,ios:true})
assert.equal(phoneOpen.shutL,0);assert.equal(phoneOpen.shutR,0)
console.log('PASS: iPhone-like weak aperture + calibrated raw blink stays closed and reopens')

// Fixation jitter must not move the iris. A real large glance still moves
// rapidly, and after moving it can settle at a new neutral point.
const {stabilizeGaze}=await import('./capture.mjs')
let stable={lookX:0,lookY:0}
for(let i=0;i<120;i++){
 stable=stabilizeGaze({lookX:.055*Math.sin(i),lookY:.045*Math.cos(i)},stable,.68)
 assert.equal(stable.lookX,0);assert.equal(stable.lookY,0)
}
stable=stabilizeGaze({lookX:1,lookY:-.9},stable,.68)
assert.ok(stable.lookX>.8&&stable.lookY<-.75)
for(let i=0;i<15;i++)stable=stabilizeGaze({lookX:0,lookY:0},stable,.68)
assert.ok(Math.abs(stable.lookX)<.12&&Math.abs(stable.lookY)<.12)
console.log('PASS: 120 small fixation jitters rejected; deliberate glance preserved')

// Do not accept a single late squint, one full blink, stale frames, repeated
// exposure, or reopening as a successful multi-second calibration.
const openSample={...neutral,blinkL:.06,blinkR:.06}
const closedSample={...measure(.113,.113),blinkL:.40,blinkR:.40}
function calScenario(frames){
 const c=createCalibration()
 for(let i=0;i<12;i++)c.observe(openSample,i*65,i)
 assert.ok(c.calibrate(720));assert.ok(c.beginClosed(1000))
 for(const [i,[time,m,frame,params]] of frames.entries())c.observe(m,time,frame??i+20,params)
 return {ok:c.calibrateClosed(4000),ref:c.reference}
}
const opens=Array.from({length:29},(_,i)=>[1000+i*100,openSample])
for(const m of [{...openSample,eyeL:.180,eyeR:.180},closedSample])
 assert.equal(calScenario([...opens,[3900,m]]).ok,false,'reject single late squint or blink')
assert.equal(calScenario([[1250,closedSample],[1700,closedSample],[2050,closedSample]]).ok,false,'reject stale face')
assert.equal(calScenario([[1200,closedSample,20],[2200,closedSample,20],[3200,closedSample,20]]).ok,false,'reject duplicate exposures')
assert.equal(calScenario([[1200,closedSample],[2200,closedSample],[3200,closedSample],[3900,openSample]]).ok,false,'reject reopened eyes')
assert.equal(calScenario([[1200,closedSample,20,{ParamAngleX:35}],[2200,closedSample,21,{ParamAngleX:35}],[3200,closedSample,22,{ParamAngleX:35}]]).ok,false,'reject angled calibration')
assert.equal(calScenario([[1200,closedSample],[2200,closedSample],[3200,closedSample]]).ok,true,'held closure at 1 fps')
console.log('PASS: real closed-calibration window, transient squint/duplicate/stale/angled samples rejected')

// Large rotation: synthesize the far eye's squeezed width, erroneous iris,
// and false blink; test both mirrored sides and recovery at frontal gaze.
const sideReference={...gcal.reference,rawLookX:0,rawLookY:0,blinkL:.06,blinkR:.06}
for(const hidden of ['L','R']){
 const near=hidden==='L'?'R':'L'
 const turned={...base,rawLookX:.8,rawLookY:-.7,blinkL:.06,blinkR:.06}
 turned['span'+hidden]=sideReference['span'+hidden]*.34
 turned['eye'+hidden]=.012
 turned['blink'+hidden]=.92
 turned['iris'+hidden+'X']=(sideReference['iris'+hidden+'X']??0)+.39
 turned['iris'+hidden+'Y']=(sideReference['iris'+hidden+'Y']??0)-.27
 const params={ParamAngleX:hidden==='L'?30:-30,ParamEyeLOpen:.9,ParamEyeROpen:.9}
 let hold=rest
 for(let i=0;i<30;i++){
  hold=trackerPose(params,{reference:sideReference,measure:turned,previous:hold,ios:true})
  assert.ok(hold.shutL<.10&&hold.shutR<.10,'occluded far eye cannot falsely close')
  assert.ok(Math.abs(hold.lookX)<.10&&Math.abs(hold.lookY)<.10,'false far eye cannot throw gaze')
 }
 const realClose={...turned,['eye'+near]:.006,['blink'+near]:.94}
 const real=trackerPose(params,{reference:sideReference,measure:realClose,previous:hold,ios:true})
 assert.equal(real.shutL,1);assert.equal(real.shutR,1)
 const realOpen=trackerPose(params,{reference:sideReference,measure:turned,previous:real,ios:true})
 assert.ok(realOpen.shutL<.1&&realOpen.shutR<.1,'reopen while turned')
 const intentional={...turned,rawLookX:.65,rawLookY:0,['iris'+near+'X']:sideReference['iris'+near+'X']+.13}
 const glance=trackerPose(params,{reference:sideReference,measure:intentional,previous:realOpen,ios:true})
 assert.ok(glance.lookX>.65,'visible eye and score agree on real glance')
 const back=trackerPose({ParamAngleX:0,ParamEyeLOpen:1,ParamEyeROpen:1},{reference:sideReference,measure:{...base,rawLookX:0,rawLookY:0,blinkL:.06,blinkR:.06},previous:glance,ios:true})
 assert.ok(Math.abs(back.lookX)<.12&&back.shutL===0&&back.shutR===0,'recover on frontal return')
}
console.log('PASS: mirrored far-eye occlusion, false gaze rejected, deliberate glance & closure/reopen, frontal recovery')
const tiltedCal=createCalibration()
for(let i=0;i<12;i++)tiltedCal.observe(openSample,i*65,i,{ParamAngleY:-26})
assert.ok(tiltedCal.calibrate(720))
assert.equal(tiltedCal.reference.angleY,-26)
tiltedCal.resetPoseReference()
assert.equal(tiltedCal.reference.angleY,0)
assert.ok(tiltedCal.beginClosed(1000))
for(let i=0;i<3;i++)tiltedCal.observe(closedSample,1200+i*1000,i+20,{ParamAngleY:0})
assert.ok(tiltedCal.calibrateClosed(4000),'camera neutral reset changes reference coordinates')