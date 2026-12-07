import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const paths=await readdir('dist',{recursive:true});
const files=paths.filter(p=>/\.(mjs|js|css|html|json|svg|png|glb|webmanifest)$/.test(p)&&p!=='sw.js'&&p!=='reference-original.png');
const hash=createHash('sha256');for(const file of files.sort())hash.update(await readFile('dist/'+file));
const version=hash.digest('hex').slice(0,12);
await writeFile('dist/sw.js',`const CACHE='navigator-${version}';
const FILES=${JSON.stringify(files.map(f=>'./'+f))};
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>Promise.all(FILES.map(async file=>{const fresh=new URL(file,self.location.href);fresh.searchParams.set('__build','${version}');const response=await fetch(fresh,{cache:'reload'});if(!response.ok)throw new Error('Offline asset unavailable: '+file);await cache.put(file,response);}))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('navigator-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin||!url.pathname.startsWith('/navigator/'))return;
// Pages are network-first (v0.1.47): online, a visit after a deploy gets the new page at once instead of the cached
// one until the next reload; offline, or if the network has not answered in 2.5 s, the cached page is served.
// Everything else stays cache-first.
event.respondWith(caches.open(CACHE).then(async cache=>{const page=event.request.mode==='navigate',key=page?new Request(new URL(url.pathname.endsWith('architecture.html')?'./architecture.html':'./index.html',self.location.href)):event.request,cached=await cache.match(key,{ignoreVary:true});
if(page){const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),cached?2500:30000);try{const fresh=await fetch(event.request,{signal:stop.signal,cache:'no-cache'});if(fresh.ok)return fresh;}catch{}finally{clearTimeout(timer);}}
return cached||fetch(event.request);}));});
`);
console.log(`Offline shell: ${files.length} files; cache navigator-${version}`);
