import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildingStyle,contextLanduse,storefrontEdge,nearestRoadClass,BUILDING_STYLES} from '../src/building-style.js';
import {parseWorld,buildGeometry,buildImpostors,height,hasHeightTag,GABLE_RISE,LIMITS} from '../src/world.js';
import {createChunkStream} from '../src/chunks.js';
// Real Overpass response (2026-09-23, OSM base 2026-09-22T08:45:51Z) for the 800 m square Navigator requests around
// Elizabeth Lane, Mebane, NC: 153 buildings, 151 of them bare building=yes from microsoft/BuildingFootprints, no
// height/levels/addr tags, two landuse=residential polygons. © OpenStreetMap contributors, ODbL.
const MEBANE=[-79.3491509,36.099202];
const mebane=()=>parseWorld(JSON.parse(fs.readFileSync(new URL('./fixtures/mebane-800m.json',import.meta.url))),MEBANE);
test('explicit structure wins over neighborhood; commercial and unknown are not offices',()=>{
 assert.equal(buildingStyle({building:'apartments'},{landuse:'industrial'}).kind,2);
 assert.equal(buildingStyle({building:'warehouse'},{landuse:'residential'}).kind,5);
 assert.equal(buildingStyle({building:'commercial'}).kind,0);
 assert.equal(buildingStyle({building:'yes'}).kind,0);
 assert.equal(buildingStyle({building:'yes',office:'government'}).kind,4);
 assert.equal(buildingStyle({building:'yes',amenity:'courthouse'}).kind,6);
 assert.equal(buildingStyle({building:'church'},{landuse:'retail'}).kind,6);
});
test('mixed use preserves residential upper floors and only real shop cues add frontage',()=>{
 const s=buildingStyle({building:'apartments',shop:'bakery','building:levels':'4'},{height:12.8});assert.equal(s.kind,2);assert.ok(s.storefront);assert.equal(s.floorHeight,3.2);
 assert.equal(buildingStyle({building:'apartments',shop:'no'}).storefront,false);
 assert.equal(buildingStyle({building:'yes','building:use':'residential;retail'}).kind,2);
 assert.equal(buildingStyle({building:'industrial',shop:'hardware'}).storefront,false);
});
test('landuse fallback is marked inferred, excludes polygon holes, and never uses city names',()=>{
 assert.equal(buildingStyle({building:'yes'},{landuse:'residential',height:7,area:120}).kind,1);
 assert.equal(buildingStyle({building:'yes'},{landuse:'residential',height:40,area:120}).kind,2);
 assert.equal(buildingStyle({building:'yes'},{landuse:'retail'}).evidence,'landuse inference');
 assert.equal(buildingStyle({building:'yes','addr:city':'Los Angeles'}).kind,0);
 const zones=[{use:'residential',rings:[[[0,0],[100,0],[100,100],[0,100]],[[40,40],[60,40],[60,60],[40,60]]]}];
 assert.equal(contextLanduse(zones,[10,10,20,20]),'residential');assert.equal(contextLanduse(zones,[45,45,55,55]),null);
});
test('shopfront is confined to one street-facing outer edge and packed bytes survive streaming',()=>{
 const b={rings:[[[0,0],[20,0],[20,15],[0,15]]],bounds:[0,0,20,15],height:12.8,style:buildingStyle({building:'apartments',shop:'bakery'}),id:'mixed'};
 const roads=[{points:[[-10,-5],[30,-5]],highway:'residential',width:5}];b.frontEdge=storefrontEdge(b,roads);assert.equal(b.frontEdge,0);assert.equal(storefrontEdge(b,[]),-1);
 const g=buildGeometry({buildings:[b]});assert.ok(g.style instanceof Uint8Array);assert.equal(g.style.length,g.position.length/3*2);
 assert.equal([...g.style].filter((x,i)=>i%2===0&&x===10).length,6);
 const streamed=createChunkStream({buildings:[b],roads}).update(0,0).geometry;assert.deepEqual(streamed.style,g.style);
});
test('real OSM styles survive ingestion instead of defaulting every building to office',()=>{
 const world=parseWorld(JSON.parse(fs.readFileSync(new URL('../public/osm-snapshot.json',import.meta.url))));
 const kinds=new Set(world.buildings.map(b=>b.style.kind));for(const k of [0,2,3,4,5,6])assert.ok(kinds.has(k));
 assert.ok(world.buildings.filter(b=>b.style.kind===4).length<world.buildings.length/4);
});
test('untagged heights: 12 m stays the default except for small footprints in residential context and house-like types',()=>{
 assert.equal(height({building:'yes'}),12);assert.equal(height({building:'yes'},{residential:false,area:100}),12);assert.equal(height({building:'yes'},{residential:true,area:400}),12);
 assert.equal(height({building:'yes'},{residential:true,area:146}),6.5);assert.equal(height({},{residential:true,area:146}),6.5);assert.equal(height({building:'commercial'}),24);assert.equal(height({building:'commercial'},{residential:true,area:100}),12);/* v0.1.82: a guess fits the footprint */
 assert.ok(Math.abs(height({building:'yes','building:levels':'3'},{residential:true,area:100})-9.6)<1e-9);assert.equal(height({building:'house'}),7);assert.equal(height({building:'detached'}),7);assert.equal(height({building:'garage'}),3);assert.equal(height({building:'bungalow'}),4);
 assert.equal(hasHeightTag({building:'yes'}),false);assert.equal(hasHeightTag({height:'9'}),true);assert.equal(hasHeightTag({'building:levels':'2'}),true);assert.equal(hasHeightTag({height:'tall'}),false);
});
test('a default height no longer makes the residential landuse home rule unreachable; explicit tags still win',()=>{
 const s=buildingStyle({building:'yes'},{landuse:'residential',height:6.5,area:146,heightDefault:true});assert.equal(s.kind,1);assert.equal(s.evidence,'footprint inference');assert.equal(s.floorHeight,2.9);
 assert.equal(buildingStyle({building:'yes'},{landuse:'residential',height:12,area:400,heightDefault:true}).kind,2);
 assert.equal(buildingStyle({building:'yes'},{landuse:'residential',height:7,area:120}).evidence,'landuse inference');
 assert.equal(buildingStyle({building:'yes','building:levels':'4'},{landuse:'residential',height:12.8,area:146,heightDefault:false}).kind,2);
 assert.equal(buildingStyle({building:'warehouse'},{landuse:'residential',height:6.5,area:146,heightDefault:true}).kind,5);
 assert.equal(buildingStyle({building:'house'}).floorHeight,2.9);assert.equal(buildingStyle({building:'apartments'}).floorHeight,3.2);assert.equal(buildingStyle({building:'house','building:levels':'2'},{height:6.4}).floorHeight,3.2);
});
test('road-context fallback needs a small-footprint square, a residential/service street, a small untagged footprint and no commercial cue',()=>{
 const home={landuse:null,height:6.5,area:146,heightDefault:true,nearRoad:'residential',prior:true};
 assert.equal(buildingStyle({building:'yes'},home).kind,1);assert.equal(buildingStyle({building:'yes'},home).evidence,'footprint inference');
 for(const road of ['service','unclassified','living_street'])assert.equal(buildingStyle({building:'yes'},{...home,nearRoad:road}).kind,1);
 for(const road of ['primary','secondary','tertiary','motorway',null])assert.equal(buildingStyle({building:'yes'},{...home,nearRoad:road}).kind,0);
 assert.equal(buildingStyle({building:'yes'},{...home,prior:false}).kind,0);assert.equal(buildingStyle({building:'yes'},{...home,heightDefault:false}).kind,0);assert.equal(buildingStyle({building:'yes'},{...home,area:300}).kind,0);
 assert.equal(buildingStyle({building:'yes'},{...home,landuse:'retail'}).kind,3);assert.equal(buildingStyle({building:'yes',shop:'bakery'},home).kind,3);assert.equal(buildingStyle({building:'yes',office:'yes'},home).kind,4);assert.equal(buildingStyle({building:'yes',amenity:'toilets'},home).kind,0);
 assert.equal(buildingStyle({building:'commercial'},home).kind,0);
 const roads=[{points:[[-100,-30],[100,-30]],highway:'residential',width:14},{points:[[-100,200],[100,200]],highway:'primary',width:14},{points:[[0,-100],[0,100]],highway:'footway',width:2}];
 assert.equal(nearestRoadClass([-5,0,5,10],roads),'residential');assert.equal(nearestRoadClass([-5,150,5,160],roads),'primary');assert.equal(nearestRoadClass([-5,80,5,90],roads),null);assert.equal(nearestRoadClass([-5,0,5,10],roads,20),null);
});
test('the real Mebane square becomes mostly homes while the bundled Los Angeles snapshot is classified exactly as before',()=>{
 const m=mebane();assert.equal(m.buildings.length,153);assert.equal(m.prior,true);
 assert.ok(m.kinds[1]>=120,`homes ${m.kinds[1]}`);assert.equal(m.kinds[4],0);assert.equal(m.kinds[6],5);assert.equal(m.kinds.reduce((a,b)=>a+b,0),153);
 // v0.1.44: the 6.5 m default is scaled per building (VARIETY.heights, 0.86–1.3) so the roofline is not one flat line.
 const homes=m.buildings.filter(b=>b.style.kind===1);assert.ok(homes.every(b=>b.height>=6.5*.86-1e-9&&b.height<=6.5*1.3+1e-9&&b.style.floorHeight===2.9&&b.style.evidence==='footprint inference'));assert.ok(new Set(homes.map(b=>b.height)).size>=4);
 assert.ok(homes.filter(b=>b.frontEdge>=0).length>homes.length*.9,'homes face a street');
 // Every other Mebane style is a tagged church/chapel/place of worship or a larger footprint; nothing is inferred as an office.
 assert.ok(m.buildings.filter(b=>b.style.kind===6).every(b=>b.style.evidence!=='footprint inference'));
 const la=parseWorld(JSON.parse(fs.readFileSync(new URL('../public/osm-snapshot.json',import.meta.url))));
 assert.deepEqual(la.kinds,[47,0,26,28,3,13,5]);assert.equal(la.prior,false);assert.ok(la.buildings.every(b=>b.style.evidence!=='footprint inference'));
 // v0.1.32: 11 outlines are drawn as their 31 parts, and 8 part-less towers get an illustrative crown.
 // v0.1.42: flat roofs above DETAIL.hiddenRoof (out of sight from any eye) are skipped; nothing is simplified.
 const g=buildGeometry(la,0,0);assert.equal(g.position.length/3,6141);assert.equal(g.simplified,0);assert.equal(g.omitted,0);
});
test('building parts, tagged roofs and tower crowns',async()=>{
 const {towerCrown,TOWER}=await import('../src/world.js');
 const la=parseWorld(JSON.parse(fs.readFileSync(new URL('../public/osm-snapshot.json',import.meta.url))));
 assert.equal(la.parts.length,31);assert.equal(la.buildings.filter(b=>b.hasParts).length,11);
 assert.ok(la.parts.every(p=>p.height>p.minHeight&&p.style));
 const pyr=la.parts.find(p=>p.roof?.shape==='pyramid');assert.ok(pyr&&pyr.height>130,'the 138 m pyramidal tower part');
 const crowns=la.buildings.map(towerCrown).filter(Boolean);assert.equal(crowns.length,8);
 assert.ok(la.buildings.filter(towerCrown).every(b=>b.height>=TOWER.height&&!b.hasParts));
 const sq={rings:[[[0,0],[30,0],[30,30],[0,30]]],bounds:[0,0,30,30],height:60,style:{kind:3}};
 assert.equal(towerCrown({...sq,height:30,id:'way/1'}),null,'short buildings stay plain');assert.equal(towerCrown({...sq,id:'way/1',roof:{shape:'pyramid',height:5}}),null,'tagged roofs win');
});
test('rectangular homes get a gable roof within the vertex estimate; other footprints and styles keep flat roofs',()=>{
 const ring=[[0,0],[14,0],[14,10],[0,10]],home={rings:[ring],bounds:[0,0,14,10],height:6.5,style:{kind:1,floorHeight:2.9,storefront:false},frontEdge:0,id:'h'};
 const g=buildGeometry({buildings:[home]});assert.equal(g.position.length/3,42);
 let top=0;for(let i=2;i<g.position.length;i+=3)top=Math.max(top,g.position[i]);assert.ok(Math.abs(top-(6.5+GABLE_RISE*10))<1e-4,`ridge ${top}`);
 const roofNormals=[];for(let i=0;i<g.normal.length;i+=9)if(g.position[i+2]>6.5||g.position[i+5]>6.5||g.position[i+8]>6.5)roofNormals.push([g.normal[i],g.normal[i+1],g.normal[i+2]]);
 assert.ok(roofNormals.length===6);assert.ok(roofNormals.filter(n=>n[2]>.5).length===4&&roofNormals.filter(n=>Math.abs(n[2])<1e-6).length===2);
 assert.ok(roofNormals.every(n=>Math.abs(Math.hypot(...n)-1)<1e-4));
 // Door edge code 17 (kind 1 + 16) on the six wall vertices of the front edge, never the shopfront code 9.
 assert.equal([...g.style].filter((x,i)=>i%2===0&&x===17).length,6);assert.equal([...g.style].filter((x,i)=>i%2===0&&x===9).length,0);
 // v0.1.44: a convex five- to eight-point home gets a low hipped roof instead of a flat one; an L-shaped home stays flat.
 const hip=buildGeometry({buildings:[{...home,rings:[[[0,0],[14,0],[14,10],[7,12],[0,10]]]}]});let ht=0;for(let i=2;i<hip.position.length;i+=3)ht=Math.max(ht,hip.position[i]);assert.ok(Math.abs(ht-(6.5+GABLE_RISE*10))<1e-4,`hip apex ${ht}`);
 for(const other of [{...home,style:{kind:0,floorHeight:3.2}},{...home,style:{kind:2,floorHeight:3.2}},{...home,rings:[[[0,0],[14,0],[14,10],[11,10],[11,2],[3,2],[3,10],[0,10]]]},{...home,rings:[[[0,0],[20,0],[20,15],[0,15]]],bounds:[0,0,20,15]}]){
  const f=buildGeometry({buildings:[other]});let t=0;for(let i=2;i<f.position.length;i+=3)t=Math.max(t,f.position[i]);assert.equal(t,6.5);
 }
 // v0.1.59: an L-shaped home whose walls can all be seen from the middle is hipped too (the U above is not).
 const ell=buildGeometry({buildings:[{...home,rings:[[[0,0],[14,0],[14,10],[8,10],[8,6],[0,6]]]}]});let et=0;for(let i=2;i<ell.position.length;i+=3)et=Math.max(et,ell.position[i]);assert.ok(et>6.5,`L-shaped home apex ${et}`);
 const shop={...home,style:{kind:1,floorHeight:2.9,storefront:true}};assert.equal([...buildGeometry({buildings:[shop]}).style].filter((x,i)=>i%2===0&&x===9).length,6);
 // A square of 160 gabled homes stays far inside the vertex budget.
 const many={buildings:Array.from({length:160},(_,i)=>({...home,rings:[ring.map(p=>[p[0]+(i%16)*20,p[1]+Math.floor(i/16)*20])],bounds:[(i%16)*20,Math.floor(i/16)*20,(i%16)*20+14,Math.floor(i/16)*20+10],id:i}))};
 const all=buildGeometry(many,160,100);assert.equal(all.count,160);assert.ok(all.position.length/3<=160*42&&all.position.length/3<LIMITS.vertices/10);
 const m=mebane();const mg=buildGeometry(m,0,0);assert.ok(mg.position.every(Number.isFinite));assert.ok(mg.position.length/3<LIMITS.vertices);
});
test('v0.1.65: a house-sized building=residential is a house, and houses in the tropics are low', async () => {
  const {height} = await import('../src/world.js');
  // Rowena Village, Cebu: twenty building=residential of 50 to 245 m², no levels. Drawn as 12 to 15 m apartment blocks.
  const small = buildingStyle({building: 'residential'}, {area: 79, heightDefault: true}); assert.equal(small.kind, 1); assert.equal(small.evidence, 'footprint inference');
  assert.equal(buildingStyle({building: 'residential'}, {area: 600, heightDefault: true}).kind, 2, 'a large one is still flats');
  assert.equal(buildingStyle({building: 'residential', 'building:levels': '4'}, {area: 120, heightDefault: false}).kind, 2, 'stated storeys win');
  assert.equal(buildingStyle({building: 'apartments'}, {area: 120, heightDefault: true}).kind, 2);
  assert.equal(height({building: 'residential'}, {area: 79}), 6.5); assert.equal(height({building: 'residential'}, {area: 600}), 12);
  assert.equal(height({building: 'residential'}, {area: 79, lowRise: true}), 3.4, 'one storey in the tropics'); assert.equal(height({building: 'residential'}, {area: 200, lowRise: true}), 6.2);
  assert.equal(height({building: 'yes'}, {area: 90, residential: true, lowRise: true}), 3.4); assert.equal(height({building: 'house'}, {area: 90, lowRise: true}), 3.4); assert.equal(height({building: 'house'}, {area: 90}), 7);
  assert.ok(Math.abs(height({building: 'residential', 'building:levels': '3'}, {area: 79, lowRise: true}) - 9.6) < 1e-9, 'stated storeys win');
});

test('v0.1.81: a tall flat roof is left out from the ground and drawn for the view from above', () => {
 const tall={rings:[[[0,0],[20,0],[20,15],[0,15]]],bounds:[0,0,20,15],height:40,style:buildingStyle({building:'office'}),id:'tall',frontEdge:-1};
 const top=g=>{let n=0;for(let i=0;i<g.position.length;i+=9)if(g.position[i+2]===40&&g.position[i+5]===40&&g.position[i+8]===40)n++;return n;};
 const ground=buildGeometry({buildings:[tall]}),above=buildGeometry({buildings:[tall]},0,0,LIMITS,{aerial:true});
 assert.equal(top(ground),0,'no roof triangles from the ground');assert.equal(top(above),2,'two roof triangles from above');assert.equal(above.position.length-ground.position.length,18);
 const far=buildImpostors({buildings:[tall]}),farAbove=buildImpostors({buildings:[tall]},undefined,{aerial:true});assert.equal(top(far),0);assert.equal(top(farAbove),2,'and on the distant silhouettes');
});

test('v0.1.82: a default height fits the footprint; tall-by-nature types and stated heights are left alone', () => {
 assert.equal(height({building:'school'},{area:66}),1.2*Math.sqrt(66));assert.equal(height({building:'school'},{area:66,lowRise:true}),3.4);assert.equal(height({building:'school'},{area:300,lowRise:true}),6.2);
 assert.equal(height({building:'school'},{area:2000}),12);assert.equal(height({building:'office'},{area:64}),9.6);assert.equal(height({building:'office'},{area:900}),30);
 assert.equal(height({building:'school','building:levels':'4'},{area:66,lowRise:true}),12.8,'stated levels win');assert.equal(height({building:'church'},{area:66,lowRise:true}),12);assert.equal(height({building:'yes',man_made:'tower'},{area:20}),12);
 assert.equal(height({building:'shed'},{area:9}),3);assert.equal(height({building:'house'},{area:30}),1.2*Math.sqrt(30));
});
test('v0.1.82: roofs on posts and stages are open structures, by tag, by name, or by the name of a point inside', () => {
 assert.equal(buildingStyle({building:'roof'},{area:300}).shape,'canopy');assert.equal(buildingStyle({building:'carport'},{area:18}).shape,'canopy');assert.equal(buildingStyle({building:'roof',amenity:'fuel'},{area:200}).shape,'canopy');assert.equal(buildingStyle({building:'yes',amenity:'shelter'},{area:20}).shape,'canopy');
 assert.equal(buildingStyle({building:'yes',amenity:'arts_centre',name:'Rowena Stage'},{area:239}).shape,'stage');assert.equal(buildingStyle({building:'yes',name:'Barangay Covered Court'},{area:600}).shape,'canopy');
 assert.equal(buildingStyle({building:'yes',amenity:'arts_centre'},{area:239}).shape,undefined,'an arts centre with no such name stays as it was');
 assert.equal(buildingStyle({building:'yes',amenity:'cafe',name:'Center Stage'},{area:120}).shape,undefined,'a cafe is a cafe');assert.equal(buildingStyle({building:'yes',name:'Stage Coach Inn'},{area:120}).shape,undefined,'the word must end the name');
});
