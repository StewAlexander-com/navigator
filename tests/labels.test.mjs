import test from 'node:test';
import assert from 'node:assert/strict';
import {namedAnchors,occluders,visibleLabels,infoRows,fetchInfo,LABELS} from '../src/building-labels.js';
const box=(id,x,y,w,h,extra={})=>({id,rings:[[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]],bounds:[x,y,x+w,y+h],height:20,...extra});
test('only buildings with something to say get anchors, on the outside of the chosen wall',()=>{
 const b=[box('way/1',10,-10,20,20,{name:'Hall',info:true,frontEdge:3}),box('way/2',40,-10,10,10)];
 const a=namedAnchors(b,0,0);assert.equal(a.length,1);assert.equal(a[0].name,'Hall');assert.equal(a[0].info,true);
 // Edge 3 runs from (10,10) to (10,-10): the west wall; the anchor sits 0.6 m west of it and faces west.
 assert.ok(Math.abs(a[0].x-9.4)<1e-9&&Math.abs(a[0].y)<1e-9&&a[0].nx<0,JSON.stringify(a[0]));assert.ok(a[0].z>=2.4&&a[0].z<=5);
});
test('visibility (v0.1.44): every label in front, facing and unoccluded, out to its tier\'s reach, best first',()=>{
 const hall=box('way/1',10,-10,20,20,{name:'Hall',frontEdge:3}),other=box('way/2',10,20,20,20,{name:'Annex',frontEdge:3});
 const a=namedAnchors([hall,other],0,0),o=occluders([hall,other],0,0);
 assert.deepEqual(visibleLabels(a,o,{x:6,y:0,heading:90}).map(v=>v.name),['Hall'],'4 m from the wall: the neighbour is beside you, outside the view cone');
 assert.deepEqual(visibleLabels(a,o,{x:-20,y:0,heading:90}).map(v=>v.name),['Hall','Annex'],'30 m back: both are in view, the near one first');
 // v0.1.46: a 45 m tower is named from twice as far as a low building.
 const tower=box('way/5',10,-10,20,20,{name:'Tower',height:45,frontEdge:3});assert.deepEqual(visibleLabels(namedAnchors([tower],0,0),occluders([tower],0,0),{x:-110,y:0,heading:90}).map(v=>v.name),['Tower']);
 assert.equal(visibleLabels(a,o,{x:-110,y:0,heading:90}).length,0,'beyond the reach of a name on a 20 m building (70 m × 20/15)');
 assert.equal(visibleLabels(a,o,{x:6,y:0,heading:270}).length,0,'behind the camera');
 const wall=box('way/9',7,-3,1,6);assert.equal(visibleLabels(namedAnchors([hall],0,0),occluders([hall,wall],0,0),{x:5,y:0,heading:90}).length,0,'occluded');
 // A row of twenty addressed houses: never more than LABELS.shown plain pills, nearest first.
 const row=Array.from({length:20},(_,k)=>box(`way/${100+k}`,10,-200+k*20,12,12,{addr:{num:String(100+2*k),street:'Oak Street',src:'osm'},frontEdge:3}));
 const many=visibleLabels(namedAnchors(row,-40,0),occluders(row,-40,0),{x:-40,y:0,heading:90});
 assert.ok(many.length>3&&many.length<=LABELS.shown,`${many.length}`);assert.ok(many.every((v,i)=>i===0||v.score>=many[i-1].score));assert.ok(many.every(v=>v.tier==='address'&&v.d<=LABELS.reach.address*20/15));
});
test('v0.1.45: the pill goes on the wall you are looking at, not only the street wall',()=>{
 // A 40 m square block whose street wall (edge 3, x = 0) faces west; the viewer stands south of it looking north.
 const block=box('way/1',0,0,40,40,{name:'Block',frontEdge:3}),a=namedAnchors([block],20,-20),o=occluders([block],20,-20);
 assert.equal(a[0].walls.length,4);assert.ok(a[0].walls[0][4]===-1&&Math.abs(a[0].walls[0][5])<1e-9,'street wall first');
 const south=visibleLabels(a,o,{x:20,y:-20,heading:0});assert.equal(south.length,1);assert.ok(Math.abs(south[0].y+.6)<1e-6&&Math.abs(south[0].x-20)<1e-6,`on the south wall, straight ahead: ${south[0].x},${south[0].y}`);
 const west=visibleLabels(a,o,{x:-20,y:20,heading:90});assert.ok(Math.abs(west[0].x+.6)<1e-6,'from the street side it is on the street wall');
 assert.equal(visibleLabels(a,o,{x:20,y:-20,heading:180}).length,0,'not when looking away');
 // Food places and landmarks keep their one wall.
 const cafe=box('way/2',0,0,40,40,{name:'Cafe',kind:'food',frontEdge:3});assert.equal(namedAnchors([cafe],20,-20)[0].walls.length,1);
});
test('v0.1.44 label tiers: name, then OSM address, then inferred (marked), then type, then street; nothing known gets no pill',()=>{
 const b=[box('way/1',10,0,10,10,{name:'Hall',addr:{num:'5',street:'Oak Street',src:'osm'}}),box('way/2',10,20,10,10,{addr:{num:'7',street:'Oak Street',src:'osm'},what:{type:'Apartments'}}),
  box('way/3',10,40,10,10,{addr:{num:'9',street:'Oak Street',src:'inferred',basis:['7','11']}}),box('way/4',10,60,10,10,{what:{type:'Warehouse'}}),box('way/5',10,80,10,10,{addr:{num:'',street:'Oak Street',src:'street'}}),box('way/6',10,100,10,10)];
 const a=namedAnchors(b,0,50);assert.deepEqual(a.map(v=>[v.tier,v.name,v.sub]),[['name','Hall','5 Oak Street'],['address','7 Oak Street','Apartments'],['inferred','≈ 9 Oak Street',''],['type','Warehouse',''],['street','Oak Street','']]);
 assert.match(a[2].basis,/Inferred from its neighbours, numbers 7 and 11/);assert.match(a[4].basis,/^Inferred/);assert.equal(a[1].basis,'');
 assert.ok(a.every(v=>Number.isFinite(v.px)&&v.px>10&&v.px<20),'lookup point is inside the building');
});
test('info rows join the address, skip generic building types and link safely',()=>{
 const rows=infoRows({'addr:housenumber':'200','addr:street':'North Spring Street',building:'government','building:levels':'28',start_date:'1928',wikipedia:'en:Los Angeles City Hall',website:'javascript:alert(1)',name:'City Hall'});
 assert.deepEqual(rows[0],['Address','200 North Spring Street']);
 assert.ok(rows.some(r=>r[0]==='Building type'&&r[1]==='government'));assert.ok(rows.some(r=>r[0]==='Floors'&&r[1]==='28'));
 assert.equal(rows.find(r=>r[0]==='Website')[2],null,'no non-http links');assert.match(rows.find(r=>r[0]==='Wikipedia')[2],/^https:\/\/en\.wikipedia\.org\/wiki\/Los_Angeles_City_Hall$/);
 assert.equal(infoRows({building:'yes'}).length,0);
});
test('fetchInfo asks the OSM API for exactly that element',async()=>{
 let url;const tags=await fetchInfo('way/123',undefined,async u=>{url=u;return {ok:true,json:async()=>({elements:[{tags:{name:'X'}}]})};});
 assert.equal(url,'https://api.openstreetmap.org/api/0.6/way/123.json');assert.deepEqual(tags,{tags:{name:'X'},url:'https://www.openstreetmap.org/way/123'});
 await assert.rejects(fetchInfo('way/1;drop',undefined,async()=>({})),/Not an OSM element/);
});
test('v0.1.28: food places and landmarks are named from afar only when the whole name area is in clear view',async()=>{
 const {attachPlaces}=await import('../src/building-labels.js');const {placeKind}=await import('../src/world.js');
 assert.equal(placeKind({amenity:'restaurant',name:'Taco'}),'food');assert.equal(placeKind({tourism:'museum',name:'M'}),'landmark');assert.equal(placeKind({amenity:'restaurant'}),null);assert.equal(placeKind({shop:'clothes',name:'X'}),null);
 const cafe=box('way/5',40,-10,20,20),plain=box('way/6',40,20,20,20,{name:'Offices'});
 attachPlaces([cafe,plain],[{x:40.5,y:0,name:'Blue Cafe',kind:'food',id:'node/77'}]);assert.equal(cafe.place.name,'Blue Cafe');
 const a=namedAnchors([cafe,plain],0,0);const c=a.find(v=>v.name==='Blue Cafe');assert.equal(c.special,'food');assert.equal(c.infoId,'node/77');assert.ok(Math.abs(c.x-39.4)<1e-6,'on the west wall at the point');
 // 40 m away, looking at it: the café is named first; since v0.1.44 the office building beside it is named too.
 assert.deepEqual(visibleLabels(a,occluders([cafe,plain],0,0),{x:0,y:0,heading:90}).map(v=>v.name),['Blue Cafe','Offices']);
 // A kiosk 2 m to one side of the line of sight hides the café: part of its name area is obscured.
 const kiosk=box('way/8',20,1,2,2);assert.equal(visibleLabels(a,occluders([cafe,plain,kiosk],0,0),{x:0,y:0,heading:90}).some(v=>v.name==='Blue Cafe'),false);
 assert.equal(visibleLabels(a,occluders([cafe,plain],-100,0),{x:-100,y:0,heading:90}).length,0,'beyond 120 m');
});
test('noise limits: strict landmarks, food within 85 m, at most LABELS.special specials and LABELS.shown plain names',async()=>{
 const {placeKind}=await import('../src/world.js');
 assert.equal(placeKind({name:'Old Block',historic:'yes'}),null,'historic district filler is not a landmark');
 assert.equal(placeKind({name:'City Hall',historic:'yes',wikidata:'Q1'}),'landmark');assert.equal(placeKind({name:'Library',amenity:'library'}),'landmark');
 const cafes=[0,1,2,3].map(k=>box(`way/${10+k}`,40,-40+k*25,20,20,{name:`Cafe ${k}`,kind:'food',frontEdge:3}));
 const a=namedAnchors(cafes,0,0);let v=visibleLabels(a,occluders(cafes,0,0),{x:0,y:0,heading:90});
 assert.ok(v.length<=LABELS.special,`specials ${v.length}`);
 const far=box('way/20',100,-10,20,20,{name:'Far Cafe',kind:'food',frontEdge:3});assert.equal(visibleLabels(namedAnchors([far],0,0),[],{x:0,y:0,heading:90}).length,0,'food beyond 85 m');
 const museum=box('way/21',70,-10,20,20,{name:'Museum',kind:'landmark',frontEdge:3});assert.equal(visibleLabels(namedAnchors([museum],0,0),[],{x:0,y:0,heading:90}).length,1,'landmark to 150 m');
 const two=[box('way/30',10,-10,20,20,{name:'A',frontEdge:3}),box('way/31',-30,-10,20,20,{name:'B',frontEdge:1})];
 assert.deepEqual(visibleLabels(namedAnchors(two,0,0),occluders(two,0,0),{x:6,y:0,heading:90}).map(x=>x.name),['A'],'B is behind the camera');
 assert.deepEqual(infoRows({cuisine:'mexican;tacos',opening_hours:'Mo-Fr 08:00-20:00; Sa 09:00-15:00'}).slice(0,2),[['Cuisine','mexican, tacos'],['Hours','Mo-Fr 08:00-20:00 · Sa 09:00-15:00']]);
});
