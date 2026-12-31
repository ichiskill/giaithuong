'use strict';
const release='8a0f22d8227dd4a2';
const appName='giaithuong',server="https://phan-thuong-chien-thang-aca.aca215175.chatgpt.site",cloudAllowed=['https://ichiskill.github.io','https://giaithuong.github.io',server].includes(self.location.origin);
const ClassCache=(()=>{
 const DB='aca-html-p-v1-shared',absolute=p=>new URL(p,server).href,outstanding=new Map();
  let database;
 function open(){
  if(!database)database=new Promise((resolve,reject)=>{
   const op=indexedDB.open(DB,1);
   op.onupgradeneeded=()=>op.result.createObjectStore('records');
   op.onsuccess=()=>{op.result.onversionchange=()=>{op.result.close();database=null};resolve(op.result)};
   op.onerror=()=>reject(op.error);
  }).catch(e=>{database=null;throw e});
  return database;
 }
 // Compute each mutation within one transaction so a late network reply
 // can't erase edits which a teacher made while that reply was in flight.
 async function record(key,mutate){
  const db=await open();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('records',mutate?'readwrite':'readonly'),store=tx.objectStore('records');
   const get=store.get(key);let result,reason;
   get.onsuccess=()=>{
    try{
     result=get.result;
     if(mutate){
      const next=mutate(result);
      if(next!==undefined){result=next;store.put(next,key)}
     }
    }catch(e){reason=e;tx.abort()}
   };
   tx.oncomplete=()=>resolve(result);
   tx.onabort=()=>reject(reason||tx.error||Error('Thiết bị không đủ chỗ để lưu.'));
  });
 }

  async function send(path,endpoint){
  const file=await record('file:'+path);
  if(!file?.unsent)return;
  const key=path.split('/').pop().split('.')[0];
  const res=await fetch(absolute(endpoint+'?key='+key),{method:'POST',credentials:'omit',headers:{'Content-Type':file.blob.type},body:file.blob,signal:AbortSignal.timeout(120000)});
  const json=await res.json().catch(()=>({}));
  if(!res.ok||(json.path||json.url)!==path)throw Object.assign(Error(json.error||'Chưa gửi được tệp.'),{status:res.status});
  await record('file:'+path,()=>({blob:file.blob,unsent:false}));
 }
 async function upload(paths,endpoint){
  const list=[...new Set(paths)];
  async function next(){while(list.length){
    const p=list.shift();
    if(!outstanding.has(p))outstanding.set(p,send(p,endpoint).finally(()=>outstanding.delete(p)));
    await outstanding.get(p);
  }}
  await Promise.all([next(),next(),next()]);
 }

 return {record,upload,schedule(){}};
})();
// The page and the service worker use the same durable, ordered queue.
// Operation IDs are also deduplicated in shared_operations on the server.
const RewardDisk=(()=>{
 if(typeof ClassCache==='undefined')return null;
 const key='awards',get=()=>ClassCache.record(key),cache=ClassCache;
 const channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('reward-sync-v1'):null;
 const locked=fn=>globalThis.navigator?.locks?navigator.locks.request('reward-uploads',fn):fn();
 function save(snapshot,operations=[]){
  return cache.record(key,current=>{
   const row=current||{pending:[],ack:[]};
   if(snapshot&&(!row.base||snapshot.revision>=row.base.revision))row.base=snapshot;
   const known=new Set([...row.ack,...row.pending.map(o=>o.id)]);
   for(const op of operations)if(!known.has(op.id))row.pending.push(op);
   return row;
  });
 }
 async function drain(after){
  if(globalThis.navigator?.onLine===false)return;
  return locked(async()=>{
   for(;;){
    const row=await get(),op=row?.pending[0];if(!op)return;
    const files=(op.changes||[]).filter(c=>c.key.startsWith('["gift-photos",')&&c.value).map(c=>c.value);
    await cache.upload(files,'/api/uploads');
    const {preview,...cmd}=op;
    const response=await fetch(server+'/api/changes',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(cmd),signal:AbortSignal.timeout(30000)});
    const snapshot=await response.json().catch(()=>({}));
    if(!response.ok||!snapshot.cells)throw Object.assign(Error(snapshot.error||'Chưa gửi được thay đổi.'),{status:response.status});
    const saved=await cache.record(key,s=>{
     if(!s.base||snapshot.revision>=s.base.revision)s.base=snapshot;
     s.pending=s.pending.filter(x=>x.id!==op.id);
     s.ack.push(op.id);s.ack=s.ack.slice(-2048);return s;
    });
    channel?.postMessage('refresh');
    if(after)after(saved,op);
   }
  });
 }
 return {get,save,drain,channel};
})();

const pushPending=()=>RewardDisk.drain();
// GitHub Pages serves the same app at the repository URL and at index.html.
// Cache only this site's HTML. No other repositories or state responses.
const query=new URL(self.location.href).searchParams;
const root=new URL(self.registration.scope);
const name=query.get('page')||'index.html';
const page=new URL(/^[\w.-]+\.html$/i.test(name)?name:'index.html',root);
const prefix='aca-pages:'+appName+':'+root.pathname+':';
const version=prefix+release+'-'+page.pathname;
function valid(response){
 return response.ok&&!response.redirected&&response.headers.get('content-type')?.toLowerCase().startsWith('text/html');
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const res=await fetch(page.href,{cache:'reload',credentials:'omit'});
 if(!valid(res)||query.get('app')!==appName)throw Error('Chưa tải được ứng dụng');
 const body=await res.text();
 if(!body.includes('<meta name="aca-app" content="'+appName+'">'))throw Error('Không đúng ứng dụng');
 const c=await caches.open(version);
 await c.put(page.href,new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8'}}));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const ours=await caches.keys();
 for(const key of ours)if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=='GET'||req.mode!=='navigate'||u.origin!==page.origin)return;
 if(u.pathname!==page.pathname&&!(name==='index.html'&&u.pathname===root.pathname))return;
 const live=fetch(req,{cache:'no-cache'}).then(async r=>{
  if(!valid(r))return null;
  const body=await r.clone().text();
  if(!body.includes('<meta name="aca-app" content="'+appName+'">'))return r;
  try{const c=await caches.open(version);await c.put(page.href,new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8'}}))}catch{}
  return r;
 }).catch(()=>null);
 event.waitUntil(live.then(()=>{}));
 event.respondWith((async()=>{
  const saved=await caches.match(page.href,{cacheName:version});
  if(saved){
   if(self.navigator.onLine===false)return saved;
   return (await Promise.race([live,new Promise(ok=>setTimeout(()=>ok(null),1400))]))||saved;
  }
  return (await live)||Response.error();
 })());
});
self.addEventListener('sync',event=>{
 if(event.tag==='aca-pending-'+appName&&cloudAllowed)event.waitUntil(pushPending());
});
