const NAME='elyn-v83-mobile-20261224-11', ASSETS=["index.html","style.css","app.js?v=11","art.js","mobile-init.js","mobile-install.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","mediapipe/face_landmarker.task","mediapipe/wasm/vision_wasm_internal.js","mediapipe/wasm/vision_wasm_internal.wasm","mediapipe/wasm/vision_wasm_module_internal.js","mediapipe/wasm/vision_wasm_module_internal.wasm","mediapipe/wasm/vision_wasm_nosimd_internal.js","mediapipe/wasm/vision_wasm_nosimd_internal.wasm"];
const absolute=p=>new URL(p,self.registration.scope).href;
self.addEventListener('install',e=>e.waitUntil((async()=>{
const cache=await caches.open(NAME);
for(const p of ASSETS){const url=absolute(p);const req=new Request(url,{credentials:'same-origin',cache:'reload'});const res=await fetch(req);if(!res.ok||res.redirected)throw Error('资源未缓存：'+p);if(!p.endsWith('.html')&&res.headers.get('content-type')?.includes('text/html'))throw Error('认证页替代了资源：'+p);await cache.put(url,res);}
await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith("elyn-v83-mobile-")&&key!==NAME)await caches.delete(key);await self.clients.claim();for(const c of await self.clients.matchAll({includeUncontrolled:true}))c.postMessage({type:'ELYN_OFFLINE_READY',build:11});})()));
self.addEventListener('message',e=>{if(e.data?.type==='ELYN_CHECK_OFFLINE')e.waitUntil((async()=>{const c=await caches.open(NAME);if((await Promise.all(ASSETS.map(p=>c.match(absolute(p))))).every(Boolean))e.source?.postMessage({type:'ELYN_OFFLINE_READY',build:11})})())});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;const u=new URL(e.request.url);if(u.origin!==self.location.origin)return;
if(e.request.mode==='navigate'&&u.pathname.startsWith(new URL(self.registration.scope).pathname)){e.respondWith((async()=>{const c=await caches.open(NAME);return await c.match(absolute('index.html'))||fetch(e.request)})());return;}
const match=ASSETS.find(p=>absolute(p)===u.href);if(match)e.respondWith((async()=>{const c=await caches.open(NAME);return await c.match(absolute(match))||fetch(e.request)})());
});
