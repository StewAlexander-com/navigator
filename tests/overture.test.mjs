import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {OVERTURE,tileId,readDirectory,findEntry,tilePoints,tileOf,latestRelease,addressArchive,gunzip} from '../src/overture.js';
// Minimal protobuf / PMTiles writers, for building a tiny archive in memory.
const varint=n=>{const out=[];while(n>127){out.push((n%128)|128);n=Math.floor(n/128);}out.push(n);return out;};
const field=(no,wire,bytes)=>[...varint(no*8+wire),...bytes],len=(no,bytes)=>field(no,2,[...varint(bytes.length),...bytes]),str=(no,s)=>len(no,[...new TextEncoder().encode(s)]),zig=v=>v<0?-2*v-1:2*v;
const mvt=(points,keys,values)=>new Uint8Array(len(3,[...str(1,'address'),...points.flatMap(p=>len(2,[...len(2,p.tags.flatMap(t=>varint(t))),...field(3,0,varint(1)),...len(4,[...varint(9),...varint(zig(p.x)),...varint(zig(p.y))])])),...keys.flatMap(k=>str(3,k)),...values.flatMap(v=>len(4,str(1,v))),...field(5,0,varint(4096))]));
const directory=entries=>{let last=0;return new Uint8Array([...varint(entries.length),...entries.flatMap(e=>{const d=e.id-last;last=e.id;return varint(d);}),...entries.flatMap(e=>varint(e.run)),...entries.flatMap(e=>varint(e.len)),...entries.flatMap(e=>varint(e.off+1))]);};
test('PMTiles tile ids follow the Hilbert curve; directories and lookups round-trip',()=>{
 assert.equal(tileId(0,0,0),0);assert.deepEqual([[0,0],[0,1],[1,1],[1,0]].map(([x,y])=>tileId(1,x,y)),[1,2,3,4]);assert.equal(tileId(2,0,0),5);
 const ids=new Set();for(let x=0;x<8;x++)for(let y=0;y<8;y++)ids.add(tileId(3,x,y));assert.equal(ids.size,64);assert.equal(Math.min(...ids),21);assert.equal(Math.max(...ids),84);
 const entries=[{id:5,run:1,len:100,off:0},{id:9,run:3,len:40,off:100},{id:400,run:0,len:77,off:0}];assert.deepEqual(readDirectory(directory(entries)),entries);
 assert.equal(findEntry(entries,4),null);assert.equal(findEntry(entries,5).len,100);assert.equal(findEntry(entries,11).id,9);assert.equal(findEntry(entries,999).run,0);
});
test('a vector tile\'s address points decode with their properties',()=>{
 const tile=mvt([{x:2048,y:1024,tags:[0,0,1,1,2,2]},{x:0,y:4095,tags:[0,3]}],['number','street','sources'],['112','ELIZABETH Lane','[{"dataset":"National Address Database"}]','7']);
 assert.deepEqual(tilePoints(tile),[{x:.5,y:.25,props:{number:'112',street:'ELIZABETH Lane',sources:'[{"dataset":"National Address Database"}]'}},{x:0,y:4095/4096,props:{number:'7'}}]);
 assert.deepEqual(tilePoints(new Uint8Array(0)),[]);
});
test('an archive is read by range requests: header and root, then only the tiles that cover the square',async()=>{
 // One zoom-14 tile over Elizabeth Lane, Mebane; a second tile id exists in the directory but is never asked for.
 const [tx,ty]=tileOf(-79.34836,36.09971,14),X=Math.floor(tx),Y=Math.floor(ty),fx=Math.round((tx-X)*4096),fy=Math.round((ty-Y)*4096);
 const tile=gzipSync(mvt([{x:fx,y:fy,tags:[0,0,1,1,2,2,3,3,4,4]},{x:fx+40,y:fy,tags:[1,1]},{x:5,y:5,tags:[0,5,1,1]}],['number','street','sources','postcode','postal_city'],['112','ELIZABETH Lane','[{"dataset":"National Address Database"}]','27302','MEBANE','999']));
 const root=gzipSync(directory([{id:tileId(14,X,Y),run:1,len:tile.length,off:0},{id:tileId(14,X,Y)+50000,run:1,len:9,off:tile.length}]));
 const head=new Uint8Array(16384),view=new DataView(head.buffer);head.set(new TextEncoder().encode('PMTiles'));head[7]=3;
 for(const [o,v] of [[8,127],[16,root.length],[40,900000],[56,16384]])view.setBigUint64(o,BigInt(v),true);head[97]=2;head[98]=2;head[99]=1;head[101]=14;head.set(root,127);
 const file=new Uint8Array(16384+tile.length);file.set(head);file.set(tile,16384);const asked=[];
 const fetcher=async(url,opt)=>{const m=opt.headers.Range.match(/bytes=(\d+)-(\d+)/);asked.push([+m[1],+m[2]-+m[1]+1]);assert.equal(opt.credentials,'omit');return {status:206,arrayBuffer:async()=>file.slice(+m[1],+m[2]+1).buffer};};
 const archive=addressArchive('2026-11-18.0',fetcher),d=.0005,got=await archive.points([36.09971-d,-79.34836-d,36.09971+d,-79.34836+d]);
 assert.equal(got.tiles,1);assert.equal(got.bytes,tile.length);assert.equal(got.skipped,0);
 // The point with a number inside the square is returned; the one with no number and the one outside the square are not.
 assert.equal(got.points.length,1);const p=got.points[0];assert.deepEqual({num:p.num,street:p.street,postcode:p.postcode,city:p.city,dataset:p.dataset},{num:'112',street:'ELIZABETH Lane',postcode:'27302',city:'MEBANE',dataset:'National Address Database'});
 assert.ok(Math.abs(p.lng+79.34836)<1e-5&&Math.abs(p.lat-36.09971)<1e-5,`${p.lng},${p.lat}`);
 assert.deepEqual(asked,[[0,OVERTURE.head],[16384,tile.length]],'two requests: header with root, then the tile');
 // A second square in the same tile re-uses the cached header; a square over open sea asks for nothing.
 await archive.points([36.0990,-79.3490,36.1000,-79.3480]);assert.equal(asked.length,3);assert.equal((await archive.points([0,0,.001,.001])).tiles,0);assert.equal(asked.length,3);
 assert.deepEqual([...await gunzip(gzipSync(new Uint8Array([1,2,3])))],[1,2,3]);
 await assert.rejects(addressArchive('x',async()=>({status:206,arrayBuffer:async()=>new Uint8Array(16384).buffer})).points([0,0,1,1]),/Not a PMTiles v3 archive/);
});
test('the newest release is read from the bucket listing',async()=>{
 const xml='<ListBucketResult><CommonPrefixes><Prefix>tiles/2026-10-21.0/</Prefix></CommonPrefixes><CommonPrefixes><Prefix>tiles/2026-11-18.0/</Prefix></CommonPrefixes></ListBucketResult>';
 let url;assert.equal(await latestRelease(async u=>{url=u;return {ok:true,text:async()=>xml};}),'2026-11-18.0');assert.ok(url.startsWith(OVERTURE.bucket)&&url.includes('prefix=tiles/'));
 await assert.rejects(latestRelease(async()=>({ok:true,text:async()=>'<ListBucketResult/>'})),/No Overture release/);await assert.rejects(latestRelease(async()=>({ok:false,status:403})),/403/);
});
