(()=>{
const status=document.getElementById('mobile-cache'), install=document.getElementById('install-mobile');
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const label=ready=>status.textContent=ready?(standalone?'离线资源已就绪 · 相机仅本机处理':'离线资源已就绪 · iPhone 用 Safari 分享→添加到主屏幕'):'正在下载离线资源（约 50 MB）…';
let prompt=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();prompt=e;install.hidden=false});
install.addEventListener('click',async()=>{if(!prompt)return;prompt.prompt();await prompt.userChoice;prompt=null;install.hidden=true});
window.addEventListener('appinstalled',()=>{install.hidden=true;status.textContent='已添加到主屏幕'});
if(!window.isSecureContext){status.textContent='面捕与离线安装需要受信任的 HTTPS 地址';return}
if(!navigator.serviceWorker){status.textContent='当前浏览器不支持离线安装';return}
label(false);
navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='ELYN_OFFLINE_READY')label(true)});
navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(async reg=>{
 const ready=await navigator.serviceWorker.ready;
 if(ready.active){ready.active.postMessage({type:'ELYN_CHECK_OFFLINE'});}
}).catch(e=>status.textContent='离线缓存失败：'+e.message);
document.addEventListener('visibilitychange',()=>{if(document.hidden){for(const id of ['audio','camera']){const b=document.getElementById(id);if(b?.getAttribute('aria-pressed')==='true')b.click()}}});
})();