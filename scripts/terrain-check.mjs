// The lie of the land (v0.1.101), checked in a real browser against an invented world, so nothing here touches the
// network: the three height sources are answered by this script from one formula, `land`. It checks that nothing is
// asked for at the bundled start, that the drone view asks, that heights land where they belong and lift the scene
// by the right amount, that the street stays flat, and each way the chain of sources can go (see terrain-data.js).
// Run with the preview server up, like the other checks: npm run preview, then npm run test:terrain.
import {launchTestBrowser} from './test-browser.mjs';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import {ORIGIN} from '../src/world.js';
const land=(lng,lat)=>400+300*Math.sin((lng-ORIGIN[0])*60)+100*Math.sin((lat-ORIGIN[1])*90);   // 400 m at the start, climbing east at about 20%
const east100=land(ORIGIN[0]+100/(111320*Math.cos(ORIGIN[1]*Math.PI/180)),ORIGIN[1])-400;
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;}),crc=b=>{let c=0xffffffff;for(const v of b)c=crcTable[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0;};
const chunk=(name,body)=>{const out=Buffer.alloc(12+body.length);out.writeUInt32BE(body.length,0);out.write(name,4,'ascii');body.copy(out,8);out.writeUInt32BE(crc(out.subarray(4,8+body.length)),8+body.length);return out;};
function tile(z,x,y,size,f){const raw=Buffer.alloc((size*3+1)*size);
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){const lng=(x*size+i+.5)/(2**z*size)*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*(y*size+j+.5)/(2**z*size))))*180/Math.PI,v=Math.round((f(lng,lat)+32768)*256),at=j*(size*3+1)+1+i*3;raw[at]=v>>16&255;raw[at+1]=v>>8&255;raw[at+2]=v&255;}
 const head=Buffer.alloc(13);head.writeUInt32BE(size,0);head.writeUInt32BE(size,4);head[8]=8;head[9]=2;
 return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
const HOSTS=['s3.amazonaws.com/elevation-tiles-prod','tiles.mapterhorn.com','api.open-meteo.com'];
const browser=await launchTestBrowser(),results=[];
// One visit: the bundled start, the drone view, and back. `sources` says how each source behaves: ok, down, or wrong (400 m too high).
async function visit(name,sources={},{enabled=true}={}){
 const context=await browser.newContext({viewport:{width:1280,height:800}});if(!enabled)await context.addInitScript(()=>localStorage.setItem('navigator-terrain-enabled','false'));
 const page=await context.newPage(),errors=[],asked=[];page.on('pageerror',e=>errors.push(e.message));
 const answer=(id,route,body,type)=>{asked.push(id);const how=sources[id]||'ok';if(how==='down')return route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},body:'down'});return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':type},body:body(how==='wrong'?(a,b)=>land(a,b)+400:land)});};
 const zxy=url=>new URL(url).pathname.split('/').slice(-3).map(v=>parseInt(v,10));
 await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**',route=>answer('aws',route,f=>tile(...zxy(route.request().url()),256,f),'image/png'));
 // Mapterhorn serves WebP, which the page decodes with the browser's own image decoder; a PNG goes the same way.
 await page.route('https://tiles.mapterhorn.com/**',route=>answer('mapterhorn',route,f=>tile(...zxy(route.request().url()),512,f),'image/webp'));
 await page.route('https://api.open-meteo.com/**',route=>answer('open-meteo',route,f=>{const q=new URL(route.request().url()).searchParams,lats=q.get('latitude').split(',').map(Number),lngs=q.get('longitude').split(',').map(Number);return JSON.stringify({elevation:lats.map((lat,i)=>f(lngs[i],lat))});},'application/json'));
 const D=()=>page.evaluate(()=>window.navigatorDiagnostics());
 await page.goto('http://127.0.0.1:4173/navigator/');await page.waitForFunction(()=>window.navigatorDiagnostics?.().ready,null,{timeout:20000});await page.waitForTimeout(800);
 let d=await D();assert.deepEqual(asked,[],`${name}: the bundled start asks for no heights`);assert.equal(d.terrain.asked,false);assert.equal(d.terrain.lift100,0);assert.equal(d.metrics.landCalls||0,0);
 await page.locator('#drone').click();
 if(!enabled){await page.waitForTimeout(4000);d=await D();assert.deepEqual(asked,[],`${name}: switched off, nothing is asked`);assert.equal(d.terrain.lift100,0);assert.deepEqual(errors,[]);await context.close();results.push({name,asked:0});return d;}
 await page.waitForFunction(()=>{const t=window.navigatorDiagnostics().terrain;return t.near?.verdict&&t.far?.verdict&&!t.near.loading&&!t.far.loading;},null,{timeout:30000});
 await page.waitForFunction(()=>{const t=window.navigatorDiagnostics().terrain;return !t.near.source||(t.air===1&&t.shown===1);},null,{timeout:15000});await page.waitForTimeout(400);
 d=await D();await fs.mkdir('test-results',{recursive:true});await page.screenshot({path:`test-results/terrain-${name}.png`});
 const up=d;await page.locator('#drone').click();await page.waitForFunction(()=>{const x=window.navigatorDiagnostics();return !x.arrival&&x.terrain.air===0;},null,{timeout:20000});await page.waitForTimeout(300);
 const down=await D();assert.equal(down.terrain.lift100,0,`${name}: back on the street the ground near you is flat`);assert.ok(down.metrics.drawCalls<=14,`${name}: scene draw calls ${down.metrics.drawCalls}`);
 assert.deepEqual(errors,[],`${name}: no page errors`);await context.close();
 results.push({name,near:`${up.terrain.near.source||'-'} ${up.terrain.near.verdict}`,by:up.terrain.near.by,against:up.terrain.near.against,elevation:up.terrain.elevation&&+up.terrain.elevation.toFixed(1),lift100:+up.terrain.lift100.toFixed(1),land:up.metrics.landCalls,scene:up.metrics.drawCalls,requests:asked.length});
 return up;
}
const lifted=(d,name)=>{assert.ok(Math.abs(d.terrain.elevation-400)<3,`${name}: you stand at ${d.terrain.elevation} m, the world says 400`);assert.ok(Math.abs(d.terrain.lift100-east100)<2,`${name}: 100 m east is lifted ${d.terrain.lift100} m, the world says ${east100.toFixed(1)}`);assert.equal(d.metrics.landCalls,2,`${name}: the land beyond is two draw calls`);assert.ok(d.metrics.drawCalls<=14,`${name}: scene draw calls ${d.metrics.drawCalls}`);};
let d=await visit('all-three');assert.equal(d.terrain.near.source,'aws');assert.equal(d.terrain.near.verdict,'confirmed');assert.deepEqual(d.terrain.near.by,['open-meteo']);assert.equal(d.terrain.far.verdict,'confirmed');lifted(d,'all-three');
d=await visit('first-down',{aws:'down'});assert.equal(d.terrain.near.source,'mapterhorn');assert.equal(d.terrain.near.verdict,'confirmed');lifted(d,'first-down');
d=await visit('check-down',{'open-meteo':'down'});assert.equal(d.terrain.near.source,'aws');assert.deepEqual(d.terrain.near.by,['mapterhorn']);lifted(d,'check-down');
d=await visit('first-wrong',{aws:'wrong'});assert.equal(d.terrain.near.source,'mapterhorn','the two that agree outvote the first');assert.deepEqual(d.terrain.near.against,['aws']);lifted(d,'first-wrong');
d=await visit('one-only',{mapterhorn:'down','open-meteo':'down'});assert.equal(d.terrain.near.verdict,'single');lifted(d,'one-only');
d=await visit('points-only',{aws:'down',mapterhorn:'down'});assert.equal(d.terrain.near.source,'open-meteo');assert.equal(d.terrain.near.coarse,true);assert.ok(Math.abs(d.terrain.elevation-400)<8);assert.ok(Math.abs(d.terrain.lift100-east100)<4);
d=await visit('none',{aws:'down',mapterhorn:'down','open-meteo':'down'});assert.equal(d.terrain.near.verdict,'unavailable');assert.equal(d.terrain.lift100,0);assert.equal(d.metrics.landCalls||0,0,'no heights: the world is as flat as before');
await visit('switched-off',{},{enabled:false});
await browser.close();await fs.writeFile('test-results/terrain-results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
