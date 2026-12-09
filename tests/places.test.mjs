import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCoordinates,geocode,searchPlaces,searchLandmarks,isLandmark,landmarkRadius,roadStart,formatPoint} from '../src/places.js';
test('coordinate parsing: decimal pairs, hemisphere letters, swapped order, bounds',()=>{
 assert.deepEqual(parseCoordinates('34.0522, -118.2437'),[-118.2437,34.0522]);
 assert.deepEqual(parseCoordinates(' 36.0957 -79.2670 '),[-79.267,36.0957]);
 assert.deepEqual(parseCoordinates('34.0522°N 118.2437°W'),[-118.2437,34.0522]);
 assert.deepEqual(parseCoordinates('118.2437 W, 34.0522 N'),[-118.2437,34.0522]);
 assert.deepEqual(parseCoordinates('33.8688 S, 151.2093 E'),[151.2093,-33.8688]);
 for(const bad of ['','Mebane NC','91, 10','10, 181','34.05','1,2,3'])assert.equal(parseCoordinates(bad),null,bad);
 assert.equal(formatPoint([-118.2437,34.0522]),'34.0522° N, 118.2437° W');
});
test('geocode uses the first Nominatim hit and reports none',async()=>{
 let asked;const ok=async url=>{asked=url;return {ok:true,json:async()=>[{lat:'36.096',lon:'-79.267',name:'Mebane',display_name:'Mebane, NC'}]};};
 assert.deepEqual(await geocode('Mebane NC',ok),{point:[-79.267,36.096],name:'Mebane'});assert.match(asked,/q=Mebane%20NC/);
 assert.equal(await geocode('nowhere',async()=>({ok:true,json:async()=>[]})),null);
 await assert.rejects(geocode('x',async()=>({ok:false,status:429})),/429/);
});
test('place search lists distinct matches with town, region and country',async()=>{
 let asked;const hits=[{lat:'51.5',lon:'-0.12',name:'London',address:{city:'London',state:'England',country:'United Kingdom'}},{lat:'42.98',lon:'-81.24',name:'London',address:{city:'London',state:'Ontario',country:'Canada'}},{lat:'42.98',lon:'-81.24',name:'London',address:{city:'London',state:'Ontario',country:'Canada'}},{lat:'x',lon:'1'}];
 const list=await searchPlaces('London',async url=>{asked=url;return {ok:true,json:async()=>hits};});
 assert.match(asked,/addressdetails=1&limit=5&q=London/);
 assert.deepEqual(list.map(c=>c.detail),['England, United Kingdom','Ontario, Canada']);
 const [m]=await searchPlaces('Mebane',async()=>({ok:true,json:async()=>[{lat:'36.1',lon:'-79.3',name:'Mebane',display_name:'Mebane, Alamance County, North Carolina, United States'}]}));
 assert.equal(m.detail,'Alamance County, North Carolina, United States');
});
test('landmark filter keeps places and drops events, governments, companies and settlements',()=>{
 for(const d of ['Tower in Paris, France','Cathedral in Paris, France, built 1163–1345','Shinto shrine in Tokyo, Japan','Roman Catholic church in Bohol, Philippines','Major railway and metro station in Japan','Historic district in North Carolina, United States','Main residence of the Emperor of Japan','Lake in Tromsø, Norway','Baseball park in Los Angeles, California'])assert.ok(isLandmark(d),d);
 for(const d of ['Capital and largest city of France','2015 terrorist attack in Paris','Government of France from 1870','Lower house of the French Parliament','Radio station in Mebane, North Carolina','Public university in Bohol','Municipality in Bohol, Philippines','Former airport in Central Visayas','Neighborhood in Los Angeles','Satellite earth station in Tromsø, Norway','',null])assert.ok(!isLandmark(d),String(d));
});
test('landmark radius follows the place extent, from 1 to 10 km, in whole metres',()=>{
 assert.equal(landmarkRadius({point:[2.35,48.86],bbox:[48.8156,48.9022,2.2241,2.4699]}),5100);
 assert.equal(landmarkRadius({point:[-79.27,36.1],bbox:[36.09,36.1,-79.28,-79.26]}),1000);
 assert.equal(landmarkRadius({point:[139.7,35.7],bbox:[24,46,122,154]}),10000);
 assert.equal(landmarkRadius({point:[0,0]}),1000);
});
test('landmark search ranks by prominence, skips the place itself, and sends only its coordinates',async()=>{
 const page=(title,index,description,at=[48.85,2.35])=>({title,index,description,...(at?{coordinates:[{lat:at[0],lon:at[1]}]}:{})});
 const pages=[page('Louvre',2,'Art museum in Paris, France',[48.861,2.336]),page('Paris',1,'Capital and largest city of France'),page('Eiffel Tower',0,'Tower in Paris, France',[48.858,2.294]),page('Charlie Hebdo shooting',3,'2015 terrorist attack in Paris'),page('Hidden Arch',4,'Arch in Paris',null),page('Panthéon (Paris)',5,'National mausoleum in Paris',[48.846,2.346]),page("Solomon's Temple",6,'Temple in Jerusalem',[31.778,35.235])];
 let asked,options;const place={point:[2.3522,48.8566],name:'Paris',detail:'Île-de-France, France',bbox:[48.8156,48.9022,2.2241,2.4699]};
 const list=await searchLandmarks(place,async(url,o)=>{asked=url;options=o;return {ok:true,json:async()=>({query:{pages}})};});
 assert.deepEqual(list.map(l=>l.name),['Eiffel Tower','Louvre','Panthéon']);
 assert.deepEqual(list[0],{point:[2.294,48.858],name:'Eiffel Tower',detail:'Tower in Paris, France'});
 assert.match(decodeURIComponent(asked),/nearcoord:5100m,48\.85660,2\.35220&/);assert.match(asked,/colimit=max/);assert.match(asked,/origin=\*/);
 assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
 assert.equal((await searchLandmarks(place,async()=>({ok:true,json:async()=>({query:{pages}})}),1)).length,1);
 assert.deepEqual(await searchLandmarks(place,async()=>({ok:true,json:async()=>({batchcomplete:true})})),[]);
 assert.deepEqual(await searchLandmarks({point:[NaN,1]},async()=>{throw new Error('no request expected');}),[]);
 await assert.rejects(searchLandmarks(place,async()=>({ok:false,status:429})),/429/);
});
test('place choices keep the Nominatim bounding box for the landmark radius',async()=>{
 const [c]=await searchPlaces('Paris',async()=>({ok:true,json:async()=>[{lat:'48.85',lon:'2.35',name:'Paris',boundingbox:['48.8156','48.9022','2.2241','2.4699']}]}));
 assert.deepEqual(c.bbox,[48.8156,48.9022,2.2241,2.4699]);
});
test('arrival snaps to the nearest street centre line, never staying off-road',()=>{
 const roads=[{name:'Main Street',highway:'residential',width:8,points:[[-100,30],[100,30]]},{name:'',highway:'footway',width:2,points:[[-50,5],[50,5]]},{name:'',highway:'service',width:4,points:[[-50,15],[50,15]]}];
 const s=roadStart(roads,{x:10,y:0,heading:80});
 assert.equal(s.moved,true);assert.equal(s.name,'Main Street');assert.deepEqual([s.x,s.y].map(Math.round),[10,30]);assert.equal(s.heading,90);
 assert.equal(roadStart(roads,{x:10,y:0,heading:260}).heading,270);
 // v0.1.59: arriving at a searched place, the start on the road looks back at the place.
 assert.equal(roadStart(roads,{x:10,y:0,heading:80},{face:true}).heading,180);assert.equal(roadStart(roads,{x:10,y:-200,heading:80},{face:true}).heading,90,'too far to see: along the road');
 assert.equal(roadStart(roads,{x:0,y:32,heading:15}).moved,false);
 assert.equal(roadStart([{name:'Far Road',highway:'primary',width:10,points:[[0,400],[10,400]]}],{x:0,y:0}).y,400);
 assert.equal(roadStart([],{x:0,y:0}),null);
});
import {parseAddress} from '../src/places.js';
test('v0.1.56: a typed address is split into number, street and place',()=>{
 assert.deepEqual(parseAddress('104 Elizabeth LN Mebane, NC 27302'),{num:'104',street:'Elizabeth LN',place:'Mebane, NC 27302'});
 assert.deepEqual(parseAddress('104 Elizabeth Ln'),{num:'104',street:'Elizabeth Ln',place:''});
 assert.deepEqual(parseAddress('10 Downing Street, London'),{num:'10',street:'Downing Street',place:'London'});
 assert.deepEqual(parseAddress('221B Baker St London'),{num:'221B',street:'Baker St',place:'London'});
 assert.equal(parseAddress('Mebane'),null);assert.equal(parseAddress('27302'),null);assert.equal(parseAddress('36.1 -79.3'),null);
});
// The live case: Nominatim has no "104 Elizabeth Lane" in Mebane. The street is filed under Haw River with no house
// numbers; the address register has the house, with Mebane as its postal city.
const street={lat:'36.0992021',lon:'-79.3491509',category:'highway',type:'residential',name:'Elizabeth Lane',display_name:'Elizabeth Lane, Haw River, Alamance County, North Carolina, 27258, United States',address:{town:'Haw River',state:'North Carolina',country:'United States'},boundingbox:['36.0986990','36.0997051','-79.3499443','-79.3483575']};
const elsewhere=(town,state,lat,lon)=>({lat,lon,category:'place',type:'house',name:'',display_name:`104, Elizabeth Lane, ${town}, ${state}, United States`,address:{house_number:'104',town,state,country:'United States'}});
const nominatim=log=>async url=>{const u=new URL(url),q=u.searchParams.get('q');log.push(u.search);
 const hits=u.searchParams.get('bounded')?[street,street]:q==='Mebane, NC 27302'?[{lat:'36.096',lon:'-79.267',name:'Mebane'}]:/^104 Elizabeth L[nN]$/.test(q)?[elsewhere('Middletown','Connecticut','41.52','-72.62'),elsewhere('Matthews','North Carolina','35.11','-80.75')]:[];
 return {ok:true,json:async()=>hits};};
const house={num:'104',street:'ELIZABETH Lane',city:'MEBANE',postcode:'27302',lat:36.09934,lng:-79.34943},registerOf=asked=>async bbox=>{asked.push(bbox);return [{...house,num:'102',lat:36.0992},house];};
test('v0.1.56: an address the map files under another town is found through its street and the address register',async()=>{
 const log=[],asked=[],waits=[];
 const list=await searchPlaces('104 Elizabeth LN Mebane, NC 27302',nominatim(log),5,{register:registerOf(asked),wait:async ms=>{waits.push(ms);}});
 assert.equal(log.length,3,'as typed, the place, the street near it');assert.deepEqual(waits,[1100,1100],'a second apart');
 assert.match(log[2],/q=Elizabeth%20LN&viewbox=-79\.6170,36\.4460,-78\.9170,35\.7460&bounded=1/);
 assert.equal(list.length,1,'the same way twice is one street');
 assert.deepEqual(list[0],{point:[-79.34943,36.09934],name:'104 Elizabeth Lane',detail:'Mebane, North Carolina 27302 · from the address register',exact:true});
 const [s,w,n,e]=asked[0];assert.ok(s<36.0987&&n>36.0997&&w<-79.3499&&e>-79.3484&&n-s<.01,'the register is asked for the street only');
});
test('v0.1.56: with no place typed the search looks near where the map is, and lists far matches after, nearest first',async()=>{
 const log=[];const list=await searchPlaces('104 Elizabeth Ln',nominatim(log),5,{near:[-79.3,36.1],register:registerOf([]),wait:async()=>{}});
 assert.equal(log.length,2);assert.deepEqual(list.map(c=>c.detail.split(' · ')[0].split(',')[0]),['Mebane','Matthews','Middletown']);assert.equal(list[0].exact,true);
 const far=await searchPlaces('104 Elizabeth Ln',nominatim([]),5,{wait:async()=>{}});assert.equal(far.length,2,'no place and no map position: the plain answer');assert.equal(far[0].exact,undefined);
});
test('v0.1.56: without the register, or without the number in it, the street is offered and says so; failures keep the first answer',async()=>{
 const list=await searchPlaces('104 Elizabeth LN Mebane, NC 27302',nominatim([]),5,{wait:async()=>{}});
 assert.equal(list[0].name,'Elizabeth Lane');assert.match(list[0].detail,/the street; number 104 is not on the map/);assert.equal(list[0].street,true);
 const down=await searchPlaces('104 Elizabeth LN Mebane, NC 27302',nominatim([]),5,{register:async()=>{throw new Error('offline');},wait:async()=>{}});assert.equal(down[0].street,true);
 let n=0;const flaky=async url=>{if(n++)throw new Error('busy');return nominatim([])(url);};
 assert.equal((await searchPlaces('104 Elizabeth Ln',flaky,5,{near:[-79.3,36.1],wait:async()=>{}})).length,2);
 // An address Nominatim does have, in the place typed, is returned as before with one request.
 const log=[];await searchPlaces('10 Downing Street, London',async url=>{log.push(url);return {ok:true,json:async()=>[{lat:'51.5',lon:'-0.12',name:'10 Downing Street',address:{house_number:'10',city:'London'}}]};});assert.equal(log.length,1);
});
test('v0.1.56: a house in the results is named by its address',()=>{
 assert.equal(placeChoiceOf({lat:'35.1',lon:'-80.7',name:'',display_name:'104, Elizabeth Lane, Matthews',address:{house_number:'104',road:'Elizabeth Lane',town:'Matthews'}}).name,'104 Elizabeth Lane');
});
import {placeChoice as placeChoiceOf} from '../src/places.js';
test('v0.1.67: going anywhere lands on a named street, however close an unnamed lane is', async () => {
  const {roadStart: start, START} = await import('../src/places.js');
  // Setagaya: a 6 m unnamed lane 2 m away, a named street 60 m away.
  const lane = {name: '', highway: 'residential', width: 6, points: [[2, -50], [2, 50]]}, named = {name: '世田谷通り', highway: 'tertiary', width: 10, points: [[-200, 60], [200, 60]]};
  const got = start([lane, named], {x: 0, y: 0, heading: 0}, {face: true});
  assert.equal(got.name, '世田谷通り'); assert.deepEqual([got.x, got.y, got.moved], [0, 60, true]); assert.equal(got.heading, 180, 'facing the place asked for');
  // Standing on the unnamed lane is not a reason to stay on it; standing on the named street is.
  assert.equal(start([lane, named], {x: 2, y: 0}).name, '世田谷通り'); assert.equal(start([lane, named], {x: 5, y: 61, heading: 77}).moved, false);
  // Not a footpath or a motorway, even named; a service road only when it is clearly nearer.
  const path = {name: 'River Walk', highway: 'footway', width: 3, points: [[-50, 10], [50, 10]]}, motorway = {name: 'M1', highway: 'motorway', width: 20, points: [[-50, 20], [50, 20]]};
  assert.equal(start([lane, named, path, motorway], {x: 0, y: 0}).name, '世田谷通り');
  // No named street within reach: the nearest road of any kind, as before.
  const far = {...named, points: [[-200, START.reach + 40], [200, START.reach + 40]]}; assert.equal(start([lane, far], {x: 0, y: 0}).name, ''); assert.equal(start([lane], {x: 30, y: 0}).moved, true);
});
