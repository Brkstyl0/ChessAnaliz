import { readdir, writeFile } from 'node:fs/promises';
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile() && !['_headers', 'sw.js'].includes(e.name))
  .map((e) => './' + (e.parentPath + '/' + e.name).replaceAll('\\', '/').replace(/^dist\//, ''));
const worker = `
const prefix = 'chessanaliz:' + self.registration.scope + ':';
const version = prefix + '${Date.now()}';
const files = ${JSON.stringify(files)};
self.addEventListener('install', e => {
  e.waitUntil(caches.open(version)
    .then(c=>c.addAll(files.map(file=>new Request(file,{cache:'reload'}))))
    .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==version).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
  if(e.request.mode==='navigate'){
    e.respondWith(fetch(e.request,{cache:'no-store'})
      .then(r=>{if(!r.ok)throw new Error('offline');return r;})
      .catch(()=>caches.open(version).then(c=>c.match('./index.html'))));
    return;
  }
  const key=e.request.url;
  e.respondWith(caches.open(version).then(async c=>(await c.match(key,{ignoreSearch:true,ignoreVary:true}))||fetch(e.request)));
});
`;
await writeFile('dist/sw.js', worker);
