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
test('visibility (v0.1.47): a label is shown when its wall is in the view and wide enough there, best first',()=>{
 const hall=box('way/1',10,-10,20,20,{name:'Hall',frontEdge:3}),other=box('way/2',10,20,20,20,{name:'Annex',frontEdge:3});
 const a=namedAnchors([hall,other],0,0),o=occluders([hall,other],0,0),names=(pose,list=a,occ=o,trace=null)=>visibleLabels(list,occ,pose,undefined,trace).map(v=>v.name);
 assert.deepEqual(names({x:-20,y:0,heading:90}),['Hall','Annex'],'30 m back: the hall, then the neighbour\'s side wall seen past the hall\'s corner');
 assert.deepEqual(names({x:-20,y:0,heading:90,half:.3}),['Hall'],'a narrow (phone) view holds only the hall');
 assert.deepEqual(names({x:-60,y:0,heading:90}),['Hall','Annex'],'70 m back both are in view, the wider one first');
 let trace=[];assert.deepEqual(names({x:-1500,y:0,heading:90},a,o,trace),[]);assert.deepEqual(trace.map(t=>t.reason),['too far for this kind of label','too far for this kind of label']);
 // A 3 m shed 150 m away is within a name's range but a sliver in the view.
 const shed=box('way/7',10,-1.5,3,3,{name:'Shed',frontEdge:3});trace=[];assert.deepEqual(names({x:-140,y:0,heading:90},namedAnchors([shed],0,0),occluders([shed],0,0),trace),[]);assert.equal(trace[0].reason,'too small in the view');
 // Every anchor is either shown or has a reason.
 trace=[];const some=visibleLabels(a,o,{x:-20,y:0,heading:90,half:.3},undefined,trace);assert.equal(some.length+trace.length,a.length);
 trace=[];assert.deepEqual(names({x:6,y:0,heading:270},a,o,trace),[]);assert.ok(trace.every(t=>t.reason==='outside the view'||t.reason==='faces away'),'behind the camera');
 assert.deepEqual(names({x:6,y:0,heading:90}),['Hall'],'4 m from the wall it is named however little of it is in view');
 // Every picked label lies inside the view it was picked for, at three window shapes.
 for(const half of [.15,.32,.64])for(const heading of [60,90,120]){const pose={x:-60,y:0,heading,half},r=heading*Math.PI/180;for(const v of visibleLabels(a,o,pose)){const dx=v.x-pose.x,dy=v.y-pose.y,off=Math.abs(Math.atan2(dx*Math.cos(r)-dy*Math.sin(r),dx*Math.sin(r)+dy*Math.cos(r)));assert.ok(off<=half+1e-6,`${v.name} at ${off} > ${half}`);}}
 // A row of twenty addressed houses 50 m away: the ones in view, widest first, never more than LABELS.shown.
 const row=Array.from({length:20},(_,k)=>box(`way/${100+k}`,10,-200+k*20,12,12,{addr:{num:String(100+2*k),street:'Oak Street',src:'osm'},frontEdge:3}));
 const many=visibleLabels(namedAnchors(row,-40,0),occluders(row,-40,0),{x:-40,y:0,heading:90});
 assert.ok(many.length>=2&&many.length<=LABELS.shown,`${many.length}`);assert.ok(many.every((v,i)=>i===0||v.score>=many[i-1].score));assert.ok(many.every(v=>v.tier==='address'));
 const crowd=Array.from({length:30},(_,k)=>box(`way/${200+k}`,10,-150+k*10,8,8,{name:`N${k}`,frontEdge:3}));trace=[];
 assert.equal(visibleLabels(namedAnchors(crowd,-90,0),occluders(crowd,-90,0),{x:-90,y:0,heading:90,half:.7},undefined,trace).length,LABELS.shown);assert.ok(trace.some(t=>/^more than 10 labels/.test(t.reason)));
});
test('v0.1.47 line of sight uses heights: a low building in front does not hide a tall one, the label rises to clear it',()=>{
 const hall=box('way/1',10,-10,20,20,{name:'Hall',frontEdge:3}),pose={x:-20,y:0,heading:90,rise:1};
 const see=(list,target)=>{const trace=[],v=visibleLabels(namedAnchors(list,0,0),occluders(list,0,0),pose,undefined,trace).find(x=>x.name===target);return {v,reason:trace.find(t=>t.name===target)?.reason};};
 // A 2.6 m kiosk in front: the sight line to the 5 m label passes over it.
 assert.equal(see([hall,box('way/9',7,-3,1,6,{height:2.6})],'Hall').v.z,5);
 // A 20 m wall in front of a 20 m building: hidden.
 assert.equal(see([hall,box('way/9',-5,-30,1,60)],'Hall').reason,'hidden behind another building');
 // An 80 m tower behind the 20 m hall: named, with the label lifted above the hall's roofline as seen from here.
 const tower=see([hall,box('way/5',60,-10,20,20,{name:'Tower',height:80,frontEdge:3})],'Tower').v;assert.ok(tower&&tower.z>45&&tower.z<=80-LABELS.top,`z ${tower?.z}`);
 // The same tower is hidden when the view does not reach that high (rise 0.3: 1.65 + 79 m × 0.3 = 25 m).
 assert.equal(visibleLabels(namedAnchors([hall,box('way/5',60,-10,20,20,{name:'Tower',height:80,frontEdge:3})],0,0),occluders([hall,box('way/5',60,-10,20,20,{height:80})],0,0),{...pose,rise:.3}).some(v=>v.name==='Tower'),false);
 // A 45 m tower behind it cannot clear the roof from this close.
 assert.equal(see([hall,box('way/5',60,-10,20,20,{name:'Tower',height:45,frontEdge:3})],'Tower').reason,'hidden behind another building');
});
test('the pill goes on the wall in view, not only the street wall (v0.1.45), at the middle of its visible part (v0.1.47)',()=>{
 // A 40 m square block whose street wall (edge 3, x = 0) faces west; the viewer stands south of it looking north.
 const block=box('way/1',0,0,40,40,{name:'Block',frontEdge:3}),a=namedAnchors([block],20,-20),o=occluders([block],20,-20);
 assert.equal(a[0].walls.length,4);assert.ok(a[0].walls[0][4]===-1&&Math.abs(a[0].walls[0][5])<1e-9,'street wall first');
 const south=visibleLabels(a,o,{x:20,y:-20,heading:0});assert.equal(south.length,1);assert.ok(Math.abs(south[0].y+.6)<1e-6&&Math.abs(south[0].x-20)<1e-6,`on the south wall, straight ahead: ${south[0].x},${south[0].y}`);
 const west=visibleLabels(a,o,{x:-20,y:20,heading:90});assert.ok(Math.abs(west[0].x+.6)<1e-6&&Math.abs(west[0].y-20)<1e-6,'from the street side it is on the street wall');
 // Walking alongside the south wall, looking east: only the part ahead is in view and the label sits in the middle of that part.
 const along=visibleLabels(a,o,{x:5,y:-6,heading:90})[0];assert.ok(Math.abs(along.y+.6)<1e-6&&along.x>16&&along.x<39,`${along.x},${along.y}`);
 assert.equal(visibleLabels(a,o,{x:20,y:-20,heading:180}).length,0,'not when looking away');
 // A food place whose own wall faces away is still named, on the wall in view, without its pavement pin.
 const cafe=box('way/2',0,0,40,40,{name:'Cafe',kind:'food',frontEdge:3}),c=visibleLabels(namedAnchors([cafe],20,-20),occluders([cafe],20,-20),{x:20,y:-20,heading:0});
 assert.equal(c.length,1);assert.equal(c[0].special,'food');assert.equal(c[0].fallback,true);
 assert.equal(visibleLabels(namedAnchors([cafe],-20,20),occluders([cafe],-20,20),{x:-20,y:20,heading:90})[0].fallback,undefined,'from its own street it keeps its entrance point and pin');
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
 assert.deepEqual(visibleLabels(a,occluders([cafe,plain],0,0),{x:0,y:0,heading:90,half:.8}).map(v=>v.name),['Blue Cafe','Offices']);
 // A kiosk 2 m to one side of the line of sight obscures part of its name area: since v0.1.47 the café is still
 // named, on a clear part of the wall, but as an ordinary label without its entrance pin.
 const kiosk=box('way/8',20,1,2,2),hidden=visibleLabels(a,occluders([cafe,plain,kiosk],0,0),{x:0,y:0,heading:90}).find(v=>v.name==='Blue Cafe');assert.equal(hidden.fallback,true);
 const distant=visibleLabels(a,occluders([cafe,plain],-100,0),{x:-100,y:0,heading:90});assert.equal(distant.find(v=>v.name==='Blue Cafe').fallback,true,'beyond 85 m: an ordinary label');
});
test('noise limits: strict landmarks, food within 85 m, at most LABELS.special specials and LABELS.shown plain names',async()=>{
 const {placeKind}=await import('../src/world.js');
 assert.equal(placeKind({name:'Old Block',historic:'yes'}),null,'historic district filler is not a landmark');
 assert.equal(placeKind({name:'City Hall',historic:'yes',wikidata:'Q1'}),'landmark');assert.equal(placeKind({name:'Library',amenity:'library'}),'landmark');
 const cafes=[0,1,2,3].map(k=>box(`way/${10+k}`,40,-40+k*25,20,20,{name:`Cafe ${k}`,kind:'food',frontEdge:3}));
 const a=namedAnchors(cafes,0,0);let v=visibleLabels(a,occluders(cafes,0,0),{x:0,y:0,heading:90});
 assert.ok(v.filter(x=>x.special&&!x.fallback).length<=LABELS.special,`specials ${v.length}`);
 const far=box('way/20',100,-10,20,20,{name:'Far Cafe',kind:'food',frontEdge:3});assert.equal(visibleLabels(namedAnchors([far],0,0),[],{x:0,y:0,heading:90})[0].fallback,true,'food beyond 85 m is an ordinary label');
 const museum=box('way/21',70,-10,20,20,{name:'Museum',kind:'landmark',frontEdge:3});assert.equal(visibleLabels(namedAnchors([museum],0,0),[],{x:0,y:0,heading:90}).length,1,'landmark to 150 m');
 const two=[box('way/30',10,-10,20,20,{name:'A',frontEdge:3}),box('way/31',-30,-10,20,20,{name:'B',frontEdge:1})];
 assert.deepEqual(visibleLabels(namedAnchors(two,0,0),occluders(two,0,0),{x:6,y:0,heading:90}).map(x=>x.name),['A'],'B is behind the camera');
 assert.deepEqual(infoRows({cuisine:'mexican;tacos',opening_hours:'Mo-Fr 08:00-20:00; Sa 09:00-15:00'}).slice(0,2),[['Cuisine','mexican, tacos'],['Hours','Mo-Fr 08:00-20:00 · Sa 09:00-15:00']]);
});
test('v0.1.77: the flight\'s clearance uses exact outlines, of buildings and parts, low ones included', async () => {
  const {solids, occluders} = await import('../src/building-labels.js');
  const ring = Array.from({length: 40}, (_, i) => {const a = i * Math.PI / 20, r = i % 2 ? 30 : 22; return [r * Math.cos(a), r * Math.sin(a)];});
  const b = {id: 'way/1', rings: [ring], bounds: [-30, -30, 30, 30], height: 60}, kiosk = {id: 'way/2', rings: [[[40, 0], [43, 0], [43, 3], [40, 3]]], bounds: [40, 0, 43, 3], height: 2.2}, part = {rings: [[[0, 0], [5, 0], [5, 5], [0, 5]]], bounds: [0, 0, 5, 5], height: 90, part: true}, far = {id: 'way/3', rings: [[[900, 0], [910, 0], [910, 10], [900, 10]]], bounds: [900, 0, 910, 10], height: 20};
  const got = solids([b, kiosk, far], [part], 0, 0);
  assert.equal(got.length, 3); assert.equal(got[0].ring.length, 40, 'not simplified'); assert.ok(occluders([b], 0, 0)[0].ring.length <= 12, 'the label occluder is');
  assert.deepEqual(got.map(s => s.height), [60, 2.2, 90]);
});
