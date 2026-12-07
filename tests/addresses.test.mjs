import test from 'node:test';
import assert from 'node:assert/strict';
import {ADDRESS,normStreet,buildingAddress,describeTags,addressPointsRaw,attachAddresses,buildingLabel,reverseLookup,compareAddress,wikiSummary} from '../src/addresses.js';
const box=(id,x,y,w,h,extra={})=>({id,rings:[[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]],bounds:[x,y,x+w,y+h],height:6.5,style:{kind:1},...extra});
const osm=(num,street='Oak Street')=>({addr:{num:String(num),street,src:'osm'}});
// Oak Street runs east along y = 0; houses 10 m deep sit 8 m north of it, 20 m apart.
const oak={name:'Oak Street',highway:'residential',points:[[-200,0],[200,0]]};
const house=(k,extra={})=>box(`way/${k}`,k*20,8,12,10,extra);
test('street names compare by their words; a street alone is not an address; OSM use and type become a description',()=>{
 assert.equal(normStreet('S. Main St.'),normStreet('South Main Street'));assert.notEqual(normStreet('North Main Street'),normStreet('South Main Street'));
 assert.deepEqual(buildingAddress({'addr:housenumber':'232','addr:street':'East 2nd Street'}),{num:'232',street:'East 2nd Street',src:'osm'});assert.equal(buildingAddress({'addr:street':'East 2nd Street'}),null);
 assert.deepEqual(describeTags({building:'yes',amenity:'fire_station'}),{type:'Fire station'});assert.deepEqual(describeTags({building:'retail',shop:'bakery',brand:'Panera'}),{title:'Panera',type:'Bakery shop'});
 assert.deepEqual(describeTags({building:'warehouse'}),{type:'Warehouse'});assert.equal(describeTags({building:'yes'}),null);
});
test('address nodes label the footprint that holds them; several become a range; the building\'s own tags win',()=>{
 const b=[house(0),house(1),house(2,osm(9))];
 const points=addressPointsRaw({elements:[{type:'node',id:1,lat:0,lon:0,tags:{'addr:housenumber':'5','addr:street':'Oak Street'}},{type:'node',id:2,lat:0,lon:0,tags:{name:'x'}}]},()=>[6,12]);
 assert.deepEqual(points,[{x:6,y:12,num:'5',street:'Oak Street'}]);
 const stats=attachAddresses(b,[...points,{x:22,y:10,num:'7',street:'Oak Street'},{x:30,y:19,num:'11',street:'Oak Street'},{x:45,y:10,num:'99',street:'Oak Street'},{x:500,y:500,num:'1',street:'Far Street'}],[],{numbers:false,streets:false});
 assert.equal(stats.nodes,2);assert.equal(stats.tagged,1);assert.equal(b[0].addr.num,'5');assert.equal(b[0].addr.src,'node');
 assert.equal(b[1].addr.num,'7–11','a node up to 2 m outside the outline (an entrance) still counts');assert.equal(b[1].addr.count,2);assert.equal(b[2].addr.num,'9');assert.equal(b[2].addr.src,'osm');
 assert.equal(buildingLabel(b[1]).name,'7–11 Oak Street');assert.match(buildingLabel(b[1]).basis,/2 OpenStreetMap address points/);
});
test('a house number is inferred only from a confirmed run with exactly one gap; it can be switched off',()=>{
 const row=()=>[house(0,osm(101)),house(1,osm(103)),house(2),house(3,osm(107)),house(4,osm(109))];
 let b=row();assert.equal(ADDRESS.infer.numbers,true);
 attachAddresses(b,[],[oak]);assert.equal(b[2].addr.num,'105','on by default');
 b=row();attachAddresses(b,[],[oak],{numbers:false,streets:true});assert.equal(b[2].addr.src,'street','switched off: the street only');
 b=row();const stats=attachAddresses(b,[],[oak],{numbers:true,streets:true});assert.equal(stats.inferred,1);assert.deepEqual(b[2].addr,{num:'105',street:'Oak Street',src:'inferred',basis:['103','107']});
 const label=buildingLabel(b[2]);assert.equal(label.name,'≈ 105 Oak Street');assert.equal(label.tier,'inferred');assert.match(label.basis,/Not in OpenStreetMap/);
 // Running again (more address nodes arrived) redoes the inference instead of stacking on it.
 attachAddresses(b,[],[oak],{numbers:true,streets:true});assert.equal(b[2].addr.num,'105');
 const refuse=(why,list,roads=[oak],points=[])=>{attachAddresses(list,points,roads,{numbers:true,streets:false});assert.equal(list.find(x=>x.id==='way/2').addr,undefined,why);};
 refuse('no third neighbour confirms the step',[house(1,osm(103)),house(2),house(3,osm(107))]);
 refuse('two numbers are missing, not one',[house(0,osm(101)),house(1,osm(103)),house(2),house(3,osm(109)),house(4,osm(111))]);
 refuse('the neighbours are on another street',[house(0,osm(101,'Elm Street')),house(1,osm(103,'Elm Street')),house(2),house(3,osm(107,'Elm Street')),house(4,osm(109,'Elm Street'))]);
 refuse('another building sits in the gap',[house(0,osm(101)),house(1,osm(103)),house(2),box('way/9',52,8,6,8),house(3,osm(107)),house(4,osm(109))]);
 refuse('the number is already used nearby',[house(0,osm(101)),house(1,osm(103)),house(2),house(3,osm(107)),house(4,osm(109)),box('way/8',40,-30,12,10,osm(105))]);
 refuse('a loose address point is beside it',row(),[oak],[{x:46,y:30,num:'105A',street:'Oak Street'}]);
 refuse('a corner lot: a second street is as close',row(),[oak,{name:'Elm Street',highway:'residential',points:[[46,-100],[46,100]]}]);
 refuse('uneven spacing',[house(0,osm(101)),house(1,osm(103)),box('way/2',58,8,12,10),house(3,osm(107)),house(4,osm(109))].map((x,i)=>i===3?box('way/3',130,8,12,10,osm(107)):i===4?box('way/4',150,8,12,10,osm(109)):x));
 // A garage between two houses is not addressable and does not break the run.
 b=[house(0,osm(101)),house(1,osm(103)),house(2),box('way/9',54,10,5,5,{style:{kind:5}}),house(3,osm(107)),house(4,osm(109))];attachAddresses(b,[],[oak],{numbers:true,streets:false});assert.equal(b[2].addr.num,'105');
});
test('street-only labels: one clearly nearest named street, never an alley, never a shed, never a corner',()=>{
 const elm={name:'Elm Street',highway:'residential',points:[[90,-100],[90,100]]},alley={name:'Frank Court',highway:'service',points:[[-200,46],[200,46]]};
 const b=[house(0),house(4),box('way/20',0,-30,4,4),box('way/21',0,110,12,10),box('way/22',0,35,12,10)];
 attachAddresses(b,[],[oak,elm,alley]);
 assert.deepEqual(b[0].addr,{num:'',street:'Oak Street',src:'street'});assert.equal(buildingLabel(b[0]).tier,'street');
 assert.equal(b[1].addr,undefined,'10 m from Elm Street and 8 m from Oak Street: a corner');assert.equal(b[2].addr,undefined,'a 16 m² shed');
 assert.equal(b[3].addr,undefined,'more than 60 m from any named street');assert.equal(b[4].addr,undefined,'nearest named way is a service alley');
 const off=[house(0)];attachAddresses(off,[],[oak],{numbers:false,streets:false});assert.equal(off[0].addr,undefined);
});
test('the online check compares the label with Nominatim and says how sure the match is',async()=>{
 let url,opts;const reply=body=>async(u,o)=>{url=u;opts=o;return {ok:true,json:async()=>body};};
 const found=await reverseLookup([-79.267,36.0957],undefined,reply({lat:'36.0957',lon:'-79.267',osm_type:'way',osm_id:42,category:'building',type:'house',address:{house_number:'105',road:'Oak St',town:'Mebane',state:'North Carolina',postcode:'27302'}}));
 assert.match(url,/^https:\/\/nominatim\.openstreetmap\.org\/reverse\?format=jsonv2&addressdetails=1&zoom=18&lat=36\.095700&lon=-79\.267000$/);assert.equal(opts.cache,'no-store');assert.equal(opts.credentials,'omit');
 assert.deepEqual(found,{num:'105',street:'Oak St',name:'',kind:'Building · House',place:'Mebane, North Carolina, 27302',element:'way/42',metres:0,inside:false});
 assert.equal(compareAddress({address:'105 Oak Street',num:'105',street:'Oak Street'},found,'way/42').verdict,'confirmed');
 assert.match(compareAddress({address:'105 Oak Street',num:'105',street:'Oak Street'},found,['node/9','way/42']).text,/this building/);
 // A large building whose centre is 36 m from the wall: its bounding box holds the point, so it is not a neighbour,
 // but only a matching element id earns the words "this building".
 assert.equal(compareAddress({address:'No. 200',num:'200',street:''},{...found,num:'200',element:'way/7',metres:36,inside:true},['node/9']).text,'Confirmed: Nominatim also reports 200 Oak St.');
 // Live cases (v0.1.52). A cinema with six address points, "261 +5": Nominatim's 267 is one of them.
 assert.equal(compareAddress({address:'261 High Street +5',num:'261 +5',street:'High Street',all:['261','263','265','267','269','271']},{...found,num:'267',street:'High Street'},['way/42']).verdict,'confirmed');
 // A register address where Nominatim only knows the lane behind, 31 m away.
 assert.deepEqual(compareAddress({address:'324B Marrickville Road +2',num:'324B +2',street:'Marrickville Road',all:['324B','326','328']},{...found,num:'',street:'Tuohy Lane',kind:'Highway · Service',metres:31,element:'way/9',inside:false},['way/42']),{verdict:'nearby',text:'Nominatim has no address for this building. The nearest it knows is Tuohy Lane (a road), about 31 m away.'});
 assert.equal(buildingLabel({addr:{num:'261 +5',street:'High Street',src:'node',count:6,all:['261','263','265','267','269','271']}}).name,'261 High Street +5');assert.deepEqual(buildingLabel({addr:{num:'261 +5',street:'High Street',src:'node',count:6,all:['261','263']}}).all,['261','263']);assert.equal(buildingLabel({addr:{num:'200',street:'',src:'osm'}}).name,'No. 200');
 assert.equal(compareAddress({address:'103 Oak Street',num:'103',street:'Oak Street'},found).verdict,'differs');
 // Live case: 115 Elizabeth Lane from the register; Nominatim only knows number 199, 42 m away. Not a disagreement.
 const far=compareAddress({address:'115 Elizabeth Lane',num:'115',street:'Elizabeth Lane'},{...found,num:'199',street:'Elizabeth Lane',metres:42,element:'node/5',inside:false},['way/42']);assert.equal(far.verdict,'nearby');assert.equal(far.text,'Nominatim has no address for this building. The nearest it knows is 199 Elizabeth Lane, about 42 m away.');
 assert.equal(compareAddress({address:'101–109 Oak Street',num:'101–109',street:'Oak Street'},found).verdict,'confirmed','inside a range');
 const street=compareAddress({address:'Oak Street',num:'',street:'Oak Street'},{...found,metres:30,element:'way/7'},'way/42');assert.equal(street.verdict,'street');assert.match(street.text,/^Street confirmed\. The nearest number Nominatim knows is 105, about 30 m away; it may be a neighbour's\.$/);
 assert.equal(compareAddress({address:'Oak Street',num:'',street:'Oak Street'},{...found,street:'Elm Street'}).verdict,'differs');
 assert.equal(compareAddress({address:''},found).verdict,'found');assert.equal(compareAddress({address:'1 A'},null).verdict,'none');assert.equal(compareAddress({address:'1 A'},{num:'',street:''}).verdict,'none');
 await assert.rejects(reverseLookup([NaN,1],undefined,reply({})),/No position/);await assert.rejects(reverseLookup([1,1],undefined,async()=>({ok:false,status:429})),/429/);
 const wiki=await wikiSummary('en:Bradbury Building',undefined,reply({description:'historic building in Los Angeles',content_urls:{desktop:{page:'https://en.wikipedia.org/wiki/Bradbury_Building'}}}));
 assert.equal(url,'https://en.wikipedia.org/api/rest_v1/page/summary/Bradbury_Building');assert.deepEqual(wiki,{text:'Historic building in Los Angeles',url:'https://en.wikipedia.org/wiki/Bradbury_Building'});
 assert.equal(await wikiSummary('evil.example/x:Title',undefined,reply({})),null,'only a language code may form the host');
});
test('bundled data: Los Angeles gains address labels from tags and nodes; Mebane, with no addresses in OSM, gets street labels only',async()=>{
 const fs=await import('node:fs');const {parseWorld}=await import('../src/world.js');
 const tiers=w=>{const t={};for(const b of w.buildings){const k=buildingLabel(b)?.tier||'none';t[k]=(t[k]||0)+1;}return t;};
 const la=parseWorld(JSON.parse(fs.readFileSync(new URL('../public/osm-snapshot.json',import.meta.url))));
 assert.equal(la.addresses.tagged,56);assert.ok(la.addresses.nodes>=8,`${la.addresses.nodes}`);assert.equal(la.addresses.inferred,0);
 const t=tiers(la);assert.ok((t.none||0)<=la.buildings.length*.1,JSON.stringify(t));assert.ok(t.name>=60&&t.address>=5,JSON.stringify(t));
 // v0.1.50: buildings with no name of their own borrow one from a place mapped inside them, and say so.
 const borrowed=la.buildings.filter(b=>!b.name&&b.poi);assert.ok(borrowed.length>=5,`${borrowed.length}`);assert.match(buildingLabel(borrowed[0]).nameBasis,/mapped inside this building/);
 const m=parseWorld(JSON.parse(fs.readFileSync(new URL('./fixtures/mebane-800m.json',import.meta.url))),[-79.2670,36.0957]);
 assert.equal(m.addresses.tagged+m.addresses.nodes+m.addresses.inferred,0);assert.ok(m.addresses.streets>=60,`${m.addresses.streets}`);
 assert.ok(m.buildings.every(b=>!b.addr||b.addr.src==='street'));
});
test('v0.1.50 address registers: a point on a building numbers it, a point beside it numbers it approximately, OSM is never replaced',async()=>{
 const {addressScore,tidyStreet}=await import('../src/addresses.js');const nad='National Address Database';
 const b=[house(0),house(1,osm(103)),house(2),house(3),box('way/9',84,10,5,5,{style:{kind:5}})];
 const register=[{x:6,y:12,num:'101',street:'OAK Street',dataset:nad,postcode:'27302',city:'MEBANE'},{x:26,y:12,num:'999',street:'OAK Street',dataset:nad},{x:46,y:-4,num:'105',street:'OAK Street',dataset:nad},{x:70,y:2,num:'107',street:'OAK Street',dataset:nad}];
 const stats=attachAddresses(b,[],[oak],{numbers:false,streets:true,register});
 assert.deepEqual(b[0].addr,{num:'101',street:'Oak Street',src:'register',dataset:nad,postcode:'27302',city:'MEBANE'});assert.equal(b[1].addr.num,'103','OSM wins');
 assert.deepEqual(b[2].addr,{num:'105',street:'Oak Street',src:'near',metres:12,dataset:nad});
 // The last point is 6 m from the house at x = 60 and 14 m from the shed: nearest footprint is the house, so it takes it.
 assert.equal(b[3].addr.src,'near');assert.equal(b[3].addr.num,'107');assert.equal(b[4].addr,undefined,'a shed never takes an address');
 assert.deepEqual(stats.register,[{dataset:nad,points:4,used:true,why:'',agree:0,overlap:1,inside:1,near:2,nearAgree:0,nearOverlap:0}]);
 const l0=buildingLabel(b[0]),l2=buildingLabel(b[2]);assert.equal(l0.name,'101 Oak Street');assert.equal(l0.tier,'address');assert.equal(l0.postal,'MEBANE 27302');assert.match(l0.basis,/address point inside this building, from National Address Database, via Overture Maps/);
 assert.equal(l2.name,'≈ 105 Oak Street');assert.equal(l2.tier,'near');assert.match(l2.basis,/^Approximate: the nearest address point, 12 m from this building/);
 assert.deepEqual(stats.score,{buildings:4,numbered:4,share:1,weakness:12.5,by:{osm:1,node:0,register:1,near:2,inferred:0,street:0,none:0}});
 assert.equal(addressScore([house(0),house(1,{addr:{num:'',street:'Oak Street',src:'street'}})]).weakness,90);assert.equal(tidyStreet('ELIZABETH Lane'),'Elizabeth Lane');assert.equal(tidyStreet('East MAIN St'),'East Main St');
 // A terraced row: door points 1.5 m in front of each house. Each belongs to the house whose wall it faces, though the
 // neighbours' corners are only a few metres away; a point off the end of the row, facing no wall, numbers nothing.
 const terrace=Array.from({length:5},(_,k)=>box(`way/${50+k}`,k*6,8,6,10,{style:{kind:1}}));
 attachAddresses(terrace,[],[],{numbers:false,streets:false,register:[...terrace.map((t,k)=>({x:k*6+3,y:6.5,num:String(2+2*k),street:'Mill Row',dataset:nad})),{x:-1.5,y:6,num:'99',street:'Mill Row',dataset:nad}]});
 assert.deepEqual(terrace.map(t=>[t.addr.num,t.addr.src,t.addr.metres]),[['2','near',2],['4','near',2],['6','near',2],['8','near',2],['10','near',2]]);
 // A point between two houses, as close to one as the other, numbers neither.
 const pair=[house(0),house(1)];attachAddresses(pair,[],[],{numbers:false,streets:false,register:[{x:16,y:12,num:'5',street:'Oak Street',dataset:nad}]});assert.equal(pair[0].addr,undefined);assert.equal(pair[1].addr,undefined);
});
test('v0.1.50 a register is checked against OpenStreetMap in each square and refused where it disagrees or is known to be loose',()=>{
 const row=n=>Array.from({length:n},(_,k)=>house(k,k<14?osm(100+2*k):{}));
 // Fourteen buildings OSM numbers; the register puts the right number on 12 of them: used, and it numbers the rest.
 const good=row(16);let stats=attachAddresses(good,[],[oak],{numbers:false,streets:false,register:good.map((b,k)=>({x:k*20+6,y:12,num:String(k<12?100+2*k:k<14?7:100+2*k),street:'Oak Street',dataset:'fr/75/statewide'}))});
 assert.equal(stats.register[0].used,true);assert.equal(stats.register[0].agree,12);assert.equal(stats.register[0].overlap,14);assert.equal(good[15].addr.num,'130');assert.equal(good[12].addr.num,'124','a disagreeing register point never replaces OSM');
 // Numbers compare without case or spaces, and a building with several OSM address nodes matches on any of them.
 const fr=row(14).map((b,k)=>k?b:house(0));stats=attachAddresses(fr,[{x:4,y:12,num:'12 bis',street:'Rue A'},{x:8,y:12,num:'3',street:'Rue B'}],[oak],{numbers:false,streets:false,register:fr.map((b,k)=>({x:k*20+6,y:12,num:k?String(100+2*k):'12BIS',street:'Oak Street',dataset:'fr/75'}))});
 assert.equal(fr[0].addr.num,'12 bis +1');assert.equal(stats.register[0].agree,14);assert.equal(stats.register[0].overlap,14);
 // The same register shifted one house along agrees nowhere: refused, and nothing is taken from it.
 const bad=row(16);stats=attachAddresses(bad,[],[oak],{numbers:false,streets:false,register:bad.map((b,k)=>({x:k*20+6,y:12,num:String(102+2*k),street:'Oak Street',dataset:'xx/shifted'}))});
 assert.equal(stats.register[0].used,false);assert.match(stats.register[0].why,/agrees with OpenStreetMap on only 0 of 14 buildings here/);assert.equal(bad[15].addr,undefined);
 // A dataset measured as loosely placed is refused where OSM has too few numbers to check it against.
 const few=[house(0),house(1)];stats=attachAddresses(few,[],[oak],{numbers:false,streets:false,register:[{x:6,y:12,num:'1',street:'Rua A',dataset:'br/sp/statewide'}]});
 assert.equal(stats.register[0].used,false);assert.match(stats.register[0].why,/loosely placed/);assert.equal(few[0].addr,undefined);
 // An unchecked dataset whose points mostly miss the footprints is used, but every number from it is approximate.
 const lots=[house(0),house(3),house(6)];stats=attachAddresses(lots,[],[oak],{numbers:false,streets:false,register:[{x:6,y:12,num:'1',street:'Oak Street',dataset:'zz/parcels'},{x:66,y:-5,num:'3',street:'Oak Street',dataset:'zz/parcels'},{x:126,y:-5,num:'5',street:'Oak Street',dataset:'zz/parcels'}]});
 assert.deepEqual(lots.map(b=>[b.addr.num,b.addr.src]),[['1','near'],['3','near'],['5','near']]);
});
test('v0.1.50 a type is an attribute, not a name; names are borrowed from places inside and grounds around a building',async()=>{
 const {namedThings,attachNames}=await import('../src/addresses.js');
 // Cebu: a building tagged only building=school inside school grounds named Colegio del Santo Niño.
 const school=box('way/1',10,10,30,20,{what:{type:'School'}}),lone=box('way/2',200,10,30,20,{what:{type:'School'}}),shops=box('way/3',10,100,30,20),own=box('way/4',10,60,10,10,{name:'Gym'});
 const things=namedThings([{ring:[[0,0],[60,0],[60,80],[0,80]],tags:{amenity:'school',name:'Colegio del Santo Niño'}},{ring:[[-500,-500],[500,-500],[500,500],[-500,500]],tags:{leisure:'park',name:'City Park'}},
  {point:[15,105],tags:{shop:'bakery',name:'Pan de Cebu'}},{point:[25,110],tags:{amenity:'clinic',name:'Santo Clinic'}},{point:[30,115],tags:{amenity:'bench',name:'Memorial bench'}},{point:[20,20],tags:{name:'Just a name'}}]);
 assert.equal(things.sites.length,1,'a park is not a site that names its buildings');assert.equal(things.pois.length,2,'a bench is not a place');
 assert.equal(attachNames([school,lone,shops,own],things),2);
 const l=buildingLabel(school);assert.equal(l.name,'Colegio del Santo Niño');assert.equal(l.tier,'name');assert.equal(l.sub,'School');assert.equal(l.title,'Colegio del Santo Niño');assert.match(l.nameBasis,/school grounds this building stands in/);
 // No name anywhere: the pill carries the type as an attribute and the card is headed "Unnamed school", never "School".
 const u=buildingLabel(lone);assert.equal(u.tier,'type');assert.equal(u.title,'Unnamed school');assert.equal(u.nameBasis,'');
 const s=buildingLabel(shops);assert.equal(s.name,'Pan de Cebu +1');assert.match(s.nameBasis,/2 places mapped inside this building/);
 assert.equal(own.site,undefined,'a building with its own name keeps it');assert.equal(buildingLabel(own).name,'Gym');assert.equal(buildingLabel(own).nameBasis,'');
 assert.equal(buildingLabel(house(0,{addr:{num:'',street:'Oak Street',src:'street'}})).title,'Unnamed building');assert.equal(buildingLabel(house(0,osm(5))).title,'5 Oak Street');
 assert.equal(buildingLabel(house(0,{addr:{num:'5',street:'Oak Street',src:'near',metres:4,dataset:'x'}})).title,'≈ 5 Oak Street');
});
