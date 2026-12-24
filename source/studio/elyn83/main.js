import {WebcamFaceTracker, AudioLipSyncAnalyzer} from '../src/engine/faceTracker.ts'
import {createDefaultTrackingConfig} from '../src/types/live2d.ts'
import {rest,stack,trackerPose,demo,automaticBlink,clamp} from './rig.mjs'
import {followPose,startDrag,moveDrag,headMotion,secondaryMotion,inspections,advanceInterval,FOLLOW_HEAD_RANGE,clampHead,scaleHead} from './motion.mjs'
import {init} from './render.mjs'
import {measureFace,createIrisSampler,createCalibration,assistMouth} from './capture.mjs'

const $=id=>document.getElementById(id)
const all=selector=>Array.from(document.querySelectorAll(selector))
function press(button,on){
 const value=String(on)
 if(button.getAttribute('aria-pressed')!==value)button.setAttribute('aria-pressed',value)
}
function labelText(node,text){
 if(node.textContent!==text)node.textContent=text
}
const canvas=$('avatar'), query=new URLSearchParams(location.search)
const cast=query.has('stage'),file=location.protocol==='file:',test=query.has('check')&&!cast
const meter=query.has('review')&&query.has('meter')&&!cast&&!test
const params=['yaw','pitch','tilt','lookX','lookY','open','round']
const limits=[FOLLOW_HEAD_RANGE.yaw*100,FOLLOW_HEAD_RANGE.pitch*100,FOLLOW_HEAD_RANGE.tilt,100,100,100,100]
const names=['转头','俯仰','侧倾','眼神 X','眼神 Y','开口','圆唇']
const labels=['后发','颈部','肩甲与服装','左耳','右耳','左耳坠','右耳坠','脸底','鼻梁与鼻尖','左眉','右眉','左眼','右眼','双唇','前发顶','左侧长发','右侧长发','左刘海','右刘海','金丝眼镜']
const groups={glasses:['glasses'],pendant:['pendant_l','pendant_r'],fringe:['bang_l','bang_r','side_l','side_r']}
const poses={home:[0,0],left:[-1,0],right:[1,0],up:[0,1],down:[0,-1],
 ul:[-1,1],ur:[1,1],dl:[-1,-1],dr:[1,-1]}
const eqs={neutral:{},smile:{smile:1,browL:.19,browR:.12},wink:{shutR:1,smile:.8,browL:.32},
 closed:{shutL:1,shutR:1},surprise:{wide:1,browL:1,browR:1,open:.29},a:{open:1},o:{round:1,open:.12},
  pout:{purse:.95,lipWidth:-.7},press:{lipPress:1,lipWidth:.12},
  frown:{cornerL:-.8,cornerR:-.8,browL:-.1,browR:-.1},smirk:{cornerL:.95,cornerR:-.15,lipX:-.3},
  ee:{open:.30,lipWidth:1,cornerL:.48,cornerR:.48,lipUpper:.45}}
const face=new WebcamFaceTracker(),mic=new AudioLipSyncAnalyzer(),tracking=createDefaultTrackingConfig()
const physics=secondaryMotion(),motor=headMotion()
const feed=$('feed'),sampleIrises=createIrisSampler(feed)
let cameraCal=createCalibration(),exposure=-1,closingTimer=0,lastFrameGap=250,eyeReadout=''
const appleMobile=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
const tuning={eyeBias:0,gazeGain:.90,gazeStability:.68,mouthGain:1.0,smileGain:1.0,ios:appleMobile}
const faceHold=()=>Math.max(1800,Math.min(3000,lastFrameGap*3+200))
let settings={zoom:1,mesh:false,hidden:[]},mode='demo',expression='neutral',paused=false,blink=true,
 pose={...rest},manual={...rest},follow={x:0,y:0},clock=0,lastFrame=0,lastHud=-1,render,drag=null,
 head={...rest},lastSeen=-1,source=false,connected=false,active=true,revision=0,shot='',queued=false
const idleMode=matchMedia('(prefers-reduced-motion: reduce)').matches
const sliders=[]
const layerCheckboxes={}
let viewing='',simTime=0
function alignOriginal(){
 const scale=Math.min(canvas.clientWidth/1100,canvas.clientHeight/1254)*settings.zoom
 const centerY=Math.min(1254-canvas.clientHeight/(2*scale),627-40*clamp((settings.zoom-1)/.49))
 $('original').style.width=String(1254*scale)+'px'
 $('original').style.top=String(canvas.clientHeight/2-centerY*scale)+'px'
}
function showOriginal(){ /* original artwork is not distributed with the public player */ }
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('elyn-head-v83-follow-limited'):null
const info=text=>{$('info').textContent=text}
if(cast)document.body.classList.add('cast')
const instructions={
 demo:'拖动人物转头，双击回正。空格暂停。',
 follow:'在画面中移动指针，视线和头部会依次跟随。',
 manual:'拖动转头，双击回正。滑杆可单独调节俯仰和侧倾。',
 inspect:'依次转到左右尽头并停留，最后回正。按空格可暂停。',
 corners:'依次停在左上、右上、右下、左下。空格暂停，按 8 重播。',
 sweep:'沿两条对角线往返，换向绕圈后回正。空格暂停，按 9 重播。',
 camera:'正视镜头，自然睁眼、轻合双唇，保持约半秒后点校准正面。仅在本机识别。'
}
let taps=0
function releaseDrag(e){
 if(!drag||(e?.pointerId!=null&&drag.id!==e.pointerId))return
 // Short flicks may end between motion samples. Ignore cancellation
 // coordinates, which can be zero when capture is lost.
 if(e?.type==='pointerup')moveDrag(drag,e,manual)
 taps=e?.type==='pointerup'&&drag.slop?Math.min(2,taps+1):0
 const id=drag.id
 drag=null
 if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)
}
function setMode(next){
 releaseDrag()
 if(next!=='camera'){face.stop();++revision}
 cameraCal=createCalibration();exposure=-1;lastSeen=-1;source=false;head={...rest};lastFrameGap=250;clearTimeout(closingTimer);settings.trackedEyes=next==='camera';lastDraw=null
 if(next==='manual'){clampHead(manual);const out=Object.keys(FOLLOW_HEAD_RANGE).some(k=>Math.abs(pose[k])>FOLLOW_HEAD_RANGE[k]);if(out){clampHead(pose);motor.reset()}}
 mode=next;shot='';paused=false;simTime=performance.now()
 if(mode==='demo'||inspections[mode])clock=0
 $('calibrate').hidden=next!=='camera'
 $('face-tuning').hidden=next!=='camera'
 $('calibrate-closed').disabled=false
 $('hint').textContent=instructions[next]
 all('[data-mode]').forEach(b=>press(b,b.dataset.mode===mode))
 info('');hud()
}
function chooseManual(){
 if(mode!=='manual'){
  manual={...rest}
  // A drag begun in the middle of a nod starts at the displayed pose.
  for(const k of ['yaw','pitch','tilt','lookX','lookY'])manual[k]=pose[k]
  setMode('manual')
 }
 shot='';paused=false
}
function choosePose(id){
 chooseManual()
 const [yaw,pitch]=poses[id]
 Object.assign(manual,{yaw:yaw*FOLLOW_HEAD_RANGE.yaw,pitch:pitch*FOLLOW_HEAD_RANGE.pitch,tilt:0,lookX:0,lookY:0})
 shot=id;hud()
}
function setExpression(id){
 if(!Object.hasOwn(eqs,id))return
 expression=id
 if(mode==='manual'){manual.open=0;manual.round=0}
 if(mode==='demo'&&id!=='neutral'){chooseManual()}
 paused=false
 all('[data-exp]').forEach(b=>press(b,b.dataset.exp===id))
 hud()
}
function reset(){
 mic.stop();setMode('manual');clock=0;blink=true;settings.zoom=1
 settings.mesh=false;settings.hidden=[];settings.hideSclera=false;settings.hideIris=false;$('eye-white').checked=true;$('eye-iris').checked=true;physics.reset();motor.reset()
 manual={...rest};pose={...rest};head={...rest}
 setExpression('neutral');choosePose('home');syncLayers();hud()
}
function syncLayers(){
 for(const k of stack)layerCheckboxes[k].checked=!settings.hidden.includes(k)
 all('[data-toggle]').forEach(b=>press(b,groups[b.dataset.toggle].every(k=>!settings.hidden.includes(k))))
 press($('mesh'),settings.mesh)
}
function showLayers(keys,show){
 const hidden=new Set(settings.hidden)
 for(const k of keys)if(show)hidden.delete(k);else hidden.add(k)
 settings.hidden=[...hidden];syncLayers()
}
function buildControls(){
 const control=$('capture-controls'),iosToggle=$('ios-eye-mode')
 $('eye-white').onchange=()=>{settings.hideSclera=!$('eye-white').checked;lastDraw=null}
 $('eye-iris').onchange=()=>{settings.hideIris=!$('eye-iris').checked;lastDraw=null}
 iosToggle.checked=tuning.ios;iosToggle.onchange=()=>{tuning.ios=iosToggle.checked}
 for(const [key,label,min,max] of [['eyeBias','闭眼灵敏度',-15,25],['gazeGain','视线灵敏度',40,180],['gazeStability','视线稳定度',0,100],['mouthGain','开口幅度',50,180],['smileGain','笑容幅度',50,220]]){
  const row=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('output')
  slider.type='range';slider.min=min;slider.max=max;slider.step=1;slider.value=Math.round(tuning[key]*100)
  slider.setAttribute('aria-label',label)
  const sync=()=>{tuning[key]=Number(slider.value)/100;out.textContent=slider.value+'%'}
  slider.oninput=sync;sync();row.append(label,slider,out);control.append(row)
 }
 $('calibrate-closed').onclick=()=>{
  if(mode!=='camera'||!source)return info('请先连接面捕并校准正面。')
  if(!cameraCal.beginClosed(performance.now()))return info('请先校准正面，自然睁眼后再试。')
  const button=$('calibrate-closed');button.disabled=true
  labelText($('capture-calibration-status'),'现在闭上双眼并保持三秒钟。')
  clearTimeout(closingTimer)
  closingTimer=setTimeout(()=>{
    const ok=mode==='camera'&&source&&cameraCal.calibrateClosed(performance.now())
    labelText($('capture-calibration-status'),ok?'已记录完全闭眼状态，可以睁眼。':'校准未成功。先校准正面，再试闭眼三秒。')
    button.disabled=false
  },3000)
 }
 params.forEach((key,i)=>{
  const label=document.createElement('label'), input=document.createElement('input'),out=document.createElement('output')
  const factor=key==='tilt'?1:100
  input.type='range';input.max=limits[i];input.min=i>=5?0:-limits[i];input.step=key==='tilt'?.1:1
  input.value='0';input.setAttribute('aria-label',names[i])
  label.append(names[i],input,out);$('sliders').append(label)
  sliders.push({key,input,out,factor})
  input.oninput=()=>{
   const v=Number(input.value)/factor
   chooseManual()
   if(i>=5&&expression!=='neutral')setExpression('neutral')
   manual[key]=v;hud()
  }
  input.ondblclick=()=>{chooseManual();manual[key]=0;hud()}
 })
 stack.forEach((key,i)=>{
  const label=document.createElement('label'),input=document.createElement('input')
  input.type='checkbox';input.checked=true
  input.onchange=()=>showLayers([key],input.checked)
  layerCheckboxes[key]=input;label.append(input,labels[i]);$('layers').append(label)
 })
 all('[data-mode]').forEach(b=>b.onclick=()=>{
  if(b.dataset.mode==='camera')return startFace()
  if(b.dataset.mode==='manual')chooseManual()
  else if(inspections[b.dataset.mode])setMode(b.dataset.mode)
  else {setExpression('neutral');setMode(b.dataset.mode)}
 })
 all('[data-exp]').forEach(b=>b.onclick=()=>setExpression(b.dataset.exp))
 all('[data-pose]').forEach(b=>b.onclick=()=>choosePose(b.dataset.pose))
 all('[data-toggle]').forEach(b=>b.onclick=()=>showLayers(groups[b.dataset.toggle],b.getAttribute('aria-pressed')!=='true'))
 $('pause').onclick=()=>{paused=!paused;simTime=performance.now();hud()}
 $('reset').onclick=reset
 $('blink').onclick=()=>{blink=!blink;hud()}
 $('mesh').onclick=()=>{settings.mesh=!settings.mesh;syncLayers()}
 $('zoom').onclick=()=>zoom(settings.zoom>1.05?1:1.55)
 $('out').onclick=()=>zoom(settings.zoom-.1)
 $('in').onclick=()=>zoom(settings.zoom+.1)
 $('bg').onclick=()=>{$('scene').dataset.bg=String((Number($('scene').dataset.bg||0)+1)%3)}
 $('full').onclick=()=>{$('full').textContent=document.body.classList.toggle('compact')?'面板':'沉浸';resize()}
 $('audio').onclick=toggleMic
 window.addEventListener('blur',()=>{releaseDrag();showOriginal(false)})
 window.addEventListener('keyup',e=>{if(e.code==='KeyC')showOriginal(false)})
 $('calibrate').onclick=()=>{
  if(!source||!cameraCal.calibrate(performance.now()))return info('请正视镜头，自然睁眼、轻合双唇并保持半秒，再点校准。');
  face.calibrateNeutral(true);cameraCal.resetPoseReference();info('已校准正面、双眼和闭唇。')
 }
 $('stage').onclick=()=>{
   const url=new URL(location.href);url.search='?stage=1'
   window.open(url.href,'_blank','noopener')
   info(file?'双击版可在同一浏览器预览。OBS 联动请用本地启动器。':'OBS 浏览器源地址　'+url.href)
 }
 canvas.addEventListener('pointerdown',e=>{
   if(mode==='follow')return point(e)
   if(e.button!==0||drag||!e.isPrimary)return
   chooseManual();canvas.setPointerCapture(e.pointerId)
   drag=startDrag(e,manual,Math.min(canvas.clientWidth,canvas.clientHeight),pose,FOLLOW_HEAD_RANGE)
 })
 canvas.addEventListener('pointermove',e=>{
   if(mode==='follow')return point(e)
   moveDrag(drag,e,manual)
 })
 canvas.onpointerleave=()=>{follow={x:0,y:0}}
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=releaseDrag
 canvas.ondblclick=()=>{if(taps===2||mode==='follow')choosePose('home')}
 canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(settings.zoom-.1*Math.sign(e.deltaY))},{passive:false})
 window.addEventListener('keydown',e=>{
   if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return
   const k=e.key.toLowerCase()
   if(e.code==='Space'){e.preventDefault();$('pause').click()}
   else if(k==='r')reset()
   else if(k==='h'||(k==='escape'&&document.body.classList.contains('compact')))$('full').click()
   else if(/^[1-7]$/.test(k))setExpression(Object.keys(eqs)[Number(k)-1])
   else if(k==='8'&&!cast)setMode('corners')
   else if(k==='9'&&!cast)setMode('sweep')
   else if(k.startsWith('arrow')&&e.target.tagName!=='INPUT'){e.preventDefault();choosePose(k.slice(5))}
 })
}
function zoom(value){settings.zoom=clamp(Math.round(value*100)/100,.85,2.1);if(viewing)alignOriginal();hud()}
function point(e){
 const r=canvas.getBoundingClientRect()
 follow.x=clamp((e.clientX-r.left)*2/r.width-1,-1,1)
 follow.y=clamp(1-2*(e.clientY-r.top)/r.height,-1,1)
}
function hud(){
 if(cast)return
 if(mode==='camera')labelText($('eye-readout'),eyeReadout)
 if(mode==='camera')labelText($('capture-meter'),'视线 '+Math.round(pose.lookX*100)+' / '+Math.round(pose.lookY*100)+' · 闭眼 '+Math.round(pose.shutL*100)+' / '+Math.round(pose.shutR*100)+' · 开口 '+Math.round(pose.open*100)+' · 笑 '+Math.round(pose.smile*100)+' · 唇宽 '+Math.round(pose.lipWidth*100)+' · 嘴角 '+Math.round(pose.cornerL*100)+' / '+Math.round(pose.cornerR*100))
 labelText($('pause'),paused?'继续':'暂停')
 const status=paused?'已暂停':mode==='camera'?(source?'面捕已连接':'寻找面部'):{demo:'动作演示',follow:'指针跟随',manual:'手动调姿（限幅）',inspect:'左右巡检',corners:'四角巡检',sweep:'对角巡检'}[mode]
 labelText($('status'),viewing?'Dot 原画 · '+({left:'向左',right:'向右',home:'正面'})[viewing]:status)
 if(meter&&render){
  // Opt-in QA readout. The two sliders are targets, so do not use them
  // to decide whether the rendered head has actually reached a pose.
  const goal=mode==='manual'?manual:mode==='follow'?followPose(follow):inspections[mode]?scaleHead(inspections[mode].at(clock)):null
  const same=goal&&pose.yaw===goal.yaw&&pose.pitch===goal.pitch&&pose.tilt===goal.tilt
  const state=viewing?'原画对照':paused?'已暂停':same?'已到位':'转动中'
  const text='画面角度 '+Math.round(pose.yaw*100)+' / '+Math.round(pose.pitch*100)+' · '+state
  $('diagnosis').hidden=false
  labelText($('diagnosis'),text)
 }
 labelText($('zoom'),Math.round(settings.zoom*100)+'%')
 press($('audio'),mic.isRunning());press($('blink'),blink)
 labelText($('audio'),mic.isRunning()?'关闭麦克风':'麦克风口型')
 all('[data-pose]').forEach(b=>press(b,b.dataset.pose===shot))
 for(const s of sliders){
  const {input,key,out,factor}=s
  const value=mode==='manual'&&!(key in eqs[expression])?manual[key]:pose[key]
  const displayed=key==='tilt'?Math.round(value*10)/10:Math.round(value*factor)
  if(input.valueAsNumber!==displayed&&(document.activeElement!==input||!input.matches(':active')))input.value=String(displayed)
  labelText(out,String(displayed)+(key==='tilt'?'°':''))
 }
}
async function startFace(){
 if(mode==='camera'){setMode('manual');return}
 if(file){info('面捕需要本地模型。请运行解压目录里的启动艾琳V8.3.cmd。');return}
 const ticket=++revision
 $('camera').disabled=true;info('正在请求相机并载入本地面捕模型…')
 try{
  await face.start($('feed'),'当前浏览器无法访问摄像头',()=>setMode('manual'))
  if(ticket===revision&&face.isRunning()){lastSeen=-1;setExpression('neutral');setMode('camera')}
 }catch(e){info('未启动摄像头。'+e.message)}
 finally{$('camera').disabled=false}
}
async function toggleMic(){
 if(mic.isRunning()){mic.stop();hud();return}
 $('audio').disabled=true
 try{await mic.start(hud);info('麦克风仅在本机分析音量。');hud()}
 catch(e){info('未启动麦克风。'+e.message)}
 finally{$('audio').disabled=false}
}
function advance(dt,now,sample,mouthOpen){
 clock+=dt
 let target={...rest}
 if(mode==='demo')target=demo(clock)
 if(mode==='manual')target=clampHead({...manual})
 if(mode==='follow')target=followPose(follow)
 const pass=inspections[mode]
 if(pass){
  target=scaleHead(pass.at(clock))
  if(clock>=pass.duration)choosePose('home')
 }
 if(mode==='camera'){
  if(sample){
   const {params,telemetry}=face.step(tracking,{elynEyeCompensation:true})
   if(telemetry.faceDetected&&params&&exposure!==feed.currentTime){
    exposure=feed.currentTime
    const geometry=measureFace(face.getLandmarks(),feed.videoWidth,feed.videoHeight,tracking.mirror,sampleIrises)
    const measure=geometry?{...geometry,...face.getRawExpression()}:null
    if(measure){
     const ref=cameraCal.reference
     const ratio=(v,b)=>Number.isFinite(v)&&b>0?Math.round(v/b*100):'--'
     eyeReadout='原始眼睑 '+ratio(measure.eyeL,ref.eyeL)+' / '+ratio(measure.eyeR,ref.eyeR)+' · 眨眼评分 '+Math.round((measure.blinkL??0)*100)+' / '+Math.round((measure.blinkR??0)*100)
    }
    if(lastSeen>=0)lastFrameGap=Math.max(15,Math.min(1200,now-lastSeen))
    if(cameraCal.observe(measure,now,exposure,params))labelText($('hint'),'已自动适配双眼和闭唇。正视镜头点校准正面可进一步修正。')
    head=trackerPose(params,{...tuning,measure,reference:cameraCal.reference,previous:head});lastSeen=now
   }
   const detected=lastSeen>=0&&now-lastSeen<faceHold()
   if(source!==detected){source=detected;hud()}
  }
  if(lastSeen>=0&&now-lastSeen<faceHold())target={...head}
 }
 Object.assign(target,eqs[expression])
 if(mouthOpen!=null){
  if(mode!=='camera'||lastSeen<0||now-lastSeen>=faceHold())target.open=mouthOpen
  else if(!('open' in eqs[expression]))target.open=assistMouth(target.open,mouthOpen)
 }
 const blinking=blink&&mode!=='camera'&&!pass?automaticBlink(clock):0
 target.shutL=Math.max(target.shutL,blinking)
 target.shutR=Math.max(target.shutR,blinking)
 target.breath=mode==='manual'||pass?0:3.4*Math.sin(clock*1.61)
 const driven=mode==='manual'||mode==='follow'||pass
 if(driven)motor.step(pose,target,dt,(mode==='manual'||pass)?FOLLOW_HEAD_RANGE:null)
 else motor.reset()
 for(const k of Object.keys(rest)){
   if(k==='sway'||k==='pendulum')continue
   if(driven&&(k==='yaw'||k==='pitch'||k==='tilt'))continue
   if(mode==='camera'&&source&&((k==='open'||k==='round')&&target[k]===0||k.startsWith('shut')&&target[k]===1)){pose[k]=target[k];continue}
   const speed=mode==='camera'&&k.startsWith('shut')?85:mode==='camera'&&k.startsWith('look')?(Math.abs(target[k]-pose[k])>.30?31:9):mode==='camera'&&(k==='open'||k==='round'||k==='smile'||k.startsWith('lip')||k.startsWith('corner')||k==='purse')?42:k.startsWith('shut')?47:k.startsWith('look')?20:k==='open'?24:mode==='demo'?18:11
   pose[k]+=(target[k]-pose[k])*(1-Math.exp(-dt*speed))
   if(Math.abs(pose[k]-target[k])<.0001)pose[k]=target[k]
 }
 physics.step(pose,dt)
}
function resize(){
 const dpr=Math.min(2,devicePixelRatio||1)
 const w=Math.max(1,Math.round(canvas.clientWidth*dpr)),h=Math.max(1,Math.round(canvas.clientHeight*dpr))
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;lastDraw=null}
 if(viewing)alignOriginal()
}
let sent=-100
function relay(now){
 if(now-sent<33)return
 sent=now
 const packet={pose,zoom:settings.zoom,hidden:settings.hidden,trackedEyes:settings.trackedEyes,hideSclera:settings.hideSclera,hideIris:settings.hideIris}
 channel?.postMessage(packet)
 if(file||queued||location.hostname.endsWith('.github.io'))return
 queued=true
 fetch('/live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(packet)}).catch(()=>{}).finally(()=>queued=false)
}
function receive(packet){
 if(!packet||!Array.isArray(packet.hidden)||!Object.keys(rest).every(k=>Number.isFinite(packet.pose?.[k])))return
 pose=packet.pose;settings.trackedEyes=Boolean(packet.trackedEyes);settings.hideSclera=Boolean(packet.hideSclera);settings.hideIris=Boolean(packet.hideIris);settings.hidden=packet.hidden;settings.zoom=clamp(packet.zoom,.85,2.1)
 connected=true
}
// A paused or settled model can keep its composited canvas. Wake up on
// motion (including blinks), a changed layer, zoom, mesh or viewport.
// Keep time, input, device processing and stage relay independent of this.
const fields=Object.keys(rest)
let lastDraw=null
let windowStart=0,callbacks=0,longest=0
function timing(now){
 if(windowStart){
   callbacks++
   longest=Math.max(longest,now-lastFrame)
   const span=now-windowStart
   if(span<950)return
   const rate=Math.round(1000*callbacks/span)
   const state=document.hidden?'页面已隐藏':document.hasFocus()?'窗口活动':'窗口未聚焦'
   const label=$('timing')
   label.hidden=false
   labelText(label,state+' · 刷新 '+rate+' 帧/秒 · 最长间隔 '+Math.round(longest)+' 毫秒')
 }
 windowStart=now;callbacks=0;longest=0
}
function paint(){
 if(lastDraw&&lastDraw.zoom===settings.zoom&&lastDraw.mesh===settings.mesh&&
    lastDraw.trackedEyes===settings.trackedEyes&&lastDraw.hideSclera===settings.hideSclera&&lastDraw.hideIris===settings.hideIris&&lastDraw.hidden===settings.hidden&&fields.every(k=>Math.abs(lastDraw.pose[k]-pose[k])<1e-6))return
 render.draw(pose,settings)
 lastDraw={...settings,pose:{...pose}}
}
function tick(now){
 if(!active)return
 if(meter)timing(now)
 const elapsed=(now-simTime)*.001
 simTime=Math.max(now,simTime)
 lastFrame=now
 try{
  if(!paused&&!viewing&&(!cast||!connected)){
   const mouthOpen=mic.isRunning()?mic.getMouthOpen():null
   advanceInterval(elapsed,(dt,first)=>advance(dt,now,first,mouthOpen))
  }
  paint()
  if(!cast&&!test&&!query.has('review'))relay(now)
  if(now-lastHud>95){hud();lastHud=now}
  requestAnimationFrame(tick)
 }catch(e){face.stop();mic.stop();fail(e)}
}
function fail(e){$('loading').hidden=false;$('loading').textContent='模型运行遇到问题。'+e.message}
async function diagnose(){
 const output=$('diagnosis')
 output.hidden=false
 const report=render.testJoins()
 render.draw(rest,{hidden:[],zoom:1})
 const results='颈部检查 '+report.cases+' 组，'+report.total+' 个采样点，透明缺口 '+report.gaps+'，最低不透明度 '+report.lowest+'/255。隐藏头发后检查颈部上沿 '+report.probes+' 点，露出 '+report.exposed+' 点，最低脸部覆盖 '+report.minCover+'/255。'
 output.textContent=results
 if(file)return
 let model
 try{
  output.textContent+='正在用角色画面验证本机推理。'
  const {FaceLandmarker,FilesetResolver}=await import('@mediapipe/tasks-vision')
  const wasm=await FilesetResolver.forVisionTasks('./mediapipe/wasm')
  model=await FaceLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'./mediapipe/face_landmarker.task',delegate:'CPU'},runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true})
  render.draw(rest,{hidden:[],zoom:1.22})
  const sample=model.detectForVideo(canvas,performance.now())
  output.textContent=results+'本机角色识别 '+(sample.faceLandmarks[0]?.length||0)+' 个关键点，'+(sample.faceBlendshapes[0]?.categories.length||0)+' 项表情，未启用摄像头。'
 }catch(e){output.textContent=results+'本机推理失败。'+e.message}
 finally{model?.close()}
}
async function boot(){
 buildControls()
 if(cast){
   if(channel)channel.onmessage=e=>receive(e.data)
   if(!file){const source=new EventSource('/live');source.onmessage=e=>receive(JSON.parse(e.data));window.addEventListener('pagehide',()=>source.close())}
 }
 if(idleMode||query.has('still'))reset()
 if(query.has('still')){paused=true;blink=false}
 if(Object.hasOwn(poses,query.get('pose'))){
   choosePose(query.get('pose'));Object.assign(pose,manual);physics.reset(pose)
 }
 if(!cast&&params.some(key=>query.has(key))){
   chooseManual()
   params.forEach((key,i)=>{
     if(query.has(key)){const cap=FOLLOW_HEAD_RANGE[key]??1;manual[key]=clamp(Number(query.get(key))||0,i>4?0:-cap,cap)}
   })
   Object.assign(pose,manual)
   physics.reset(pose)
 }
 if(query.has('exp')&&query.get('exp')!=='neutral'){setExpression(query.get('exp'));Object.assign(pose,eqs[expression])}
 if(!cast&&query.has('inspect'))setMode('inspect')
 if(!cast&&query.has('corners'))setMode('corners')
 if(!cast&&query.has('sweep'))setMode('sweep')
 if(query.has('still')){paused=true;blink=false}
 if(query.has('zoom'))zoom(Number(query.get('zoom'))||1)
 if(query.has('bg'))$('scene').dataset.bg=String(clamp(Number(query.get('bg')),0,2))
 if(query.has('mesh')){$('mesh').click()}
 if(!cast&&query.has('compact'))$('full').click()
 new ResizeObserver(resize).observe(canvas);resize()
 render=await init(canvas,window.ELYN8,(i,n)=>{$('loading').textContent='载入图层　'+i+' / '+n})
 if(test){$('loading').hidden=true;await diagnose()}
 paint()
 $('count').textContent=stack.length+' 层 · '+Object.keys(window.ELYN8.sources).length+' 件'
 $('loading').hidden=true;hud();simTime=performance.now();requestAnimationFrame(tick)
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();active=false;face.stop();mic.stop();fail(Error('显卡上下文已中断，请刷新。'))})
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){lastDraw=null;simTime=performance.now();windowStart=0;callbacks=longest=0}
 })
 window.addEventListener('pagehide',()=>{active=false;face.stop();mic.stop();channel?.close()})
 window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()})
}
boot().catch(fail)
