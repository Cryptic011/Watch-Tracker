"use strict";

const NAVIGATION_CACHE="watchlog-navigation-v4";
const ARTWORK_CACHE="watchlog-artwork-v1";
const METADATA_CACHE="watchlog-public-metadata-v1";
const ARTWORK_LIMIT=150;
const SHELL_BUILD="__WATCHLOG_BUILD__";
const SHELL_CACHE="watchlog-shell-"+SHELL_BUILD;
function shellAsset(url){
  const scope=new URL(self.registration.scope);
  return url.origin===scope.origin&&url.pathname.startsWith(scope.pathname)&&
    !url.searchParams.has("update")&&/\.(?:js|css|png|svg|webmanifest)$/.test(url.pathname)&&!url.pathname.endsWith('/build-info.js')&&!url.pathname.endsWith('/sw.js');
}
async function installShell(){
  const response=await fetch(new URL("asset-manifest.json",self.registration.scope),{cache:"no-store"});
  if(!response.ok)throw Error("Offline manifest unavailable");
  const manifest=await response.json();
  if(manifest.version!==SHELL_BUILD||!Array.isArray(manifest.assets)||!manifest.assets.includes("index.html"))throw Error("Offline manifest does not match this build");
  const assets=manifest.assets.map(path=>new URL(path,self.registration.scope));
  if(assets.some(url=>!shellAsset(url)&&url.href!==new URL("index.html",self.registration.scope).href))throw Error("Invalid offline asset");
  const cache=await caches.open(SHELL_CACHE);
  // addAll rejects the install if any asset fails; the previous complete
  // worker and its cache remain active until the new shell is complete.
  await cache.addAll(assets.map(url=>new Request(url.href,{cache:"reload"})));
  // The manifest and HTML are separate requests and can straddle a deployment.
  // Refuse to activate a worker whose offline entry asks for another build.
  const html=await (await cache.match(new URL("index.html",self.registration.scope).href))?.text();
  const embedded=html?.match(/<script type="application\/json" id="watchlog-build">([^<]*)<\/script>/)?.[1];
  if(!embedded||JSON.parse(embedded).sha!==SHELL_BUILD)throw Error("Offline entry does not match this build");
  await self.skipWaiting();
}
self.addEventListener("install",event=>event.waitUntil(installShell()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith("watchlog-shell-")&&key!==SHELL_CACHE).map(key=>caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener("message",event=>{
  if(event.data?.type!=="offline-status")return;
  event.waitUntil((async()=>{
    const cache=await caches.open(SHELL_CACHE),ready=Boolean(await cache.match(new URL("index.html",self.registration.scope).href));
    event.source?.postMessage({type:"offline-status",ready,build:SHELL_BUILD});
  })());
});
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET")return;
  if(request.mode==="navigate"){
    const scope=new URL(self.registration.scope),url=new URL(request.url);
    const fallback=new Request(new URL("./index.html",scope).href);
    // A navigation to some other URL is not an app shell. Never let a
    // successful image, text file or sibling page replace the offline entry.
    if(url.origin!==scope.origin||![scope.pathname,scope.pathname.replace(/\/$/,""),new URL(fallback.url).pathname].includes(url.pathname))return;
    event.respondWith((async()=>{
      const navigation=await caches.open(NAVIGATION_CACHE),shell=await caches.open(SHELL_CACHE);
      const cached=(await shell.match(fallback))||(await navigation.match(request))||(await navigation.match(fallback));
      // Bound stalled navigation requests, retaining the installed shell on
      // offline/HTTP failures without preventing online build upgrades.
      const controller=new AbortController();let timer;
      try{
        const response=await Promise.race([
          fetch(request,{cache:"no-store",signal:controller.signal}),
          new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error("Navigation timed out"));},2500);})
        ]);
        if(!response.ok&&cached)return cached;
        if(response.ok)try{await navigation.put(fallback,response.clone());}catch(_){}
        return response;
      }catch(_){return cached||Response.error();}
      finally{clearTimeout(timer);}
    })());return;
  }
  const url=new URL(request.url);
  // Public show metadata remains available when a provider or connection fails.
  // Account endpoints and catalogue searches never enter this cache.
  if(url.hostname==="api.tvmaze.com"&&/^\/shows\/\d+(?:\/(?:episodes|seasons))?$/.test(url.pathname)){
    event.respondWith((async()=>{
      const cache=await caches.open(METADATA_CACHE),cached=await cache.match(request);
      if(self.navigator?.onLine===false&&cached)return cached;
      try{
        const response=await fetch(request);
        if(response.ok)try{
          await cache.put(request,response.clone());
          const keys=await cache.keys();
          await Promise.all(keys.slice(0,Math.max(0,keys.length-90)).map(key=>cache.delete(key)));
        }catch(_){}
        return response.ok||!cached?response:cached;
      }catch(error){if(cached)return cached;throw error;}
    })());return;
  }
  // Cache only public artwork requested as images. Never cache account APIs.
  if(request.destination==="image"&&url.protocol==="https:"&&
    ["static.tvmaze.com","image.tmdb.org","m.media-amazon.com","is1-ssl.mzstatic.com","is2-ssl.mzstatic.com","is3-ssl.mzstatic.com","is4-ssl.mzstatic.com","is5-ssl.mzstatic.com"].includes(url.hostname)){
    event.respondWith((async()=>{
      const cache=await caches.open(ARTWORK_CACHE),cached=await cache.match(request);
      if(cached)return cached;
      const response=await fetch(request);
      if(response.ok||response.type==="opaque")try{
        await cache.put(request,response.clone());
        const keys=await cache.keys();
        await Promise.all(keys.slice(0,Math.max(0,keys.length-ARTWORK_LIMIT)).map(key=>cache.delete(key)));
      }catch(_){} // A full/evicted cache must not break online artwork.
      return response;
    })());return;
  }
  if(!shellAsset(url))return;
  event.respondWith((async()=>{
    const cache=await caches.open(SHELL_CACHE),cached=await cache.match(request);
    if(cached)return cached;
    const response=await fetch(request);
    if(response.ok)try{await cache.put(request,response.clone());}catch(_){} // A write failure must not block an online asset.
    return response;
  })());
});

self.addEventListener("push",event=>{
  let payload={
    title:"Release reminder",
    body:"Release update available.",
    tag:"watchlog-reminder",
    data:{url:"./"}
  };
  try{
    if(event.data)payload={...payload,...event.data.json()};
  }catch(_){
    if(event.data)payload.body=event.data.text()||payload.body;
  }

  event.waitUntil((async()=>{
    // Push providers can deliver an otherwise valid reminder after its 15-minute
    // scheduler window. Never surface stale countdowns alongside newer alerts.
    const expiresAt=Number(payload.expiresAt);
    if(Number.isFinite(expiresAt)&&expiresAt<=Date.now())return;
    await self.registration.showNotification(typeof payload.title==="string"&&payload.title.trim()?payload.title.trim():"Release reminder",{
      body:payload.body||"A reminder is ready.",
      icon:"./assets/img/app-icon.png?v=4",
      tag:payload.tag||"watchlog-reminder",
      renotify:true,
      data:payload.data||{url:"./"}
    });
    if(!payload.data?.test&&(payload.data?.kind==="reminder"||payload.data?.eventKey)){
      try{
        const windows=await self.clients.matchAll({type:"window"});
        if(!windows.some(client=>client.visibilityState==="visible"))await self.navigator?.setAppBadge?.();
      }catch(_){}
    }
  })());
});

function notificationUrlWithinScope(value){
  const scopeUrl=new URL(self.registration.scope);
  try{
    const requestedUrl=new URL(value||"./",scopeUrl);
    const scopePath=scopeUrl.pathname.endsWith("/")?scopeUrl.pathname:scopeUrl.pathname+"/";
    const scopeRoot=scopePath.slice(0,-1);
    const insideScope=requestedUrl.origin===scopeUrl.origin&&(
      scopePath==="/"||requestedUrl.pathname===scopeRoot||requestedUrl.pathname.startsWith(scopePath)
    );
    return insideScope?requestedUrl.href:scopeUrl.href;
  }catch(_){
    return scopeUrl.href;
  }
}

self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const data=event.notification.data||{};
  const target=new URL(notificationUrlWithinScope(data.url));
  if(data.kind==='reminder'&&typeof data.itemId==='string'&&data.itemId.length<=200){
    target.hash='/title/'+encodeURIComponent(data.itemId);
    if(typeof data.accountId==='string')target.searchParams.set('reminderAccount',data.accountId);
  }
  const appUrl=target.href;
  event.waitUntil(
    (async()=>{
      const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
      const existing=windows.find(client=>client.url.startsWith(self.registration.scope));
      if(existing){
        try{
          // Status and test notifications have no destination within the app.
          // Focus the running app instead of reloading it and losing an open edit.
          if(appUrl===self.registration.scope)return await existing.focus();
          const target="navigate" in existing?(await existing.navigate(appUrl)||existing):existing;
          return await target.focus();
        }catch(_){}
      }
      return self.clients.openWindow?self.clients.openWindow(appUrl):undefined;
    })()
  );
});
