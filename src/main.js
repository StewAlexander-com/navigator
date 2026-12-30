import * as maplibregl from 'maplibre-gl';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import {createWorldLayer} from './renderer.js';
import {updateTravelBearing} from './chevron.js';
import {createPositioning} from './positioning.js';
import {createSunCheck} from './sun-check.js';
import {smoothHeading, smoothPosition, headingDelta, areaCovers, edgeRunway, shouldPrefetch, liveSquare, retryDelay, deadReckon, snapDistanceFor, courseWeight, fuseHeading, createTrack, SENSORS} from './sensors.js';
import {ORIGIN, BBOX, LIMITS, toLngLat, toLocal, boundedPosition, boundedToArea, areaEdgeDistance, moveSpeed} from './world.js';
import {nearestStreet,streetSegments,labelPoint} from './street-label.js';
import {distance as roadDistance, ROAD_CACHE} from './road-packages.js';
import {progressFraction, progressText, updateRate} from './progress.js';
import {indoorVerdict, INDOOR} from './indoor.js';
import {place, placedRect, overlapCount, intersects, fitPill} from './layout.js';
import {standingHeight} from './structures.js';
import {latestRelease,addressArchive} from './overture.js';
import {followStep,roadAt,streetTowards,streetNamed} from './road-follow.js';
import {TERRAIN,createTerrainFeed,browserIO,airFactor} from './terrain-data.js';
import {DRONE,streetSpots,droneFly,droneHeight,droneWant,skylineNear,avoid,droneEye,droneFocus,riseView,streetTags,landmarkTags,screenAngle,separate} from './drone.js';
import {ARRIVAL,SURVEY,surveyView,surveyHeight,descentView,planDescent,approachBearing,footstep,readPassport,stampPassport,stampTilt} from './delight.js';
import {parseCoordinates,searchPlaces,searchLandmarks,formatPoint,roadStart} from './places.js';
import {visibleLabels,infoRows,fetchInfo,LABELS} from './building-labels.js';
import {reverseLookup,compareAddress,wikiSummary,localityAt,ADDRESS} from './addresses.js';
import {miniLabels,osmLink,MINI} from './minimap.js';
import {WAYDATA,PIN_COLORS,SIGN,findJunctions,pickSignposts,nextCrossing,pinPose,formatDistance,signScale,signZ} from './wayfinding-data.js';
import './style.css';

const $=id=>document.getElementById(id);
maplibregl.setWorkerUrl(mapWorkerUrl);
maplibregl.setWorkerCount(1);
// Raised bridge decks for the standing height (structures.js); `viewLift` raises the eye in dev inspection only.
let bridges=[],viewLift=0;
const player={x:0,y:0,z:0,deck:null,heading:38,pitch:0,speed:0,travelBearing:null,chevronHeading:null};
// The loaded OSM area. `origin` is the local metre frame; GPS re-anchors it when the view radius leaves `bbox`.
const area={origin:ORIGIN,bbox:BBOX,live:false,radius:null,provider:'Bundled OSM',cached:false,kinds:null,prior:false};
// GPS target pose. The render loop eases the player toward `target`; `rawHeading` is the latest compass reading.
let sunCheck;
let followCompass=true;
let street=null,labelPosition=null,labelRoads=null,labelSegments=[];
let roadWorker=null,cacheRoads=null,baseRoads=[],lastRoadPoint=null,roadCacheState={phase:'starting',complete:0,total:0,bytes:0};
let roadCacheEnabled=true;try{roadCacheEnabled=localStorage.getItem('navigator-roads-enabled')!=='false';}catch{}
// Driving hold: when GPS comes on above ROAD_CACHE.driveSpeed before any GPS-centred plan exists, the 25-mile bulk
// download (69 tiles, minutes of "downloading") is not started. It resumes after a sustained stop or an explicit tap.
let roadHold=false,roadGpsPlanned=false,roadSlowSince=null;
function showRoadCache(){
 const r=roadCacheState,summary=!roadCacheEnabled?'Road downloads paused':roadHold?'Roads · paused while driving · tap Cache this area':`Roads · ${r.complete||0}/${r.total||0} areas · ${((r.bytes||0)/1048576).toFixed(1)} MiB · ${r.phase}`;
 $('road-cache-status').textContent=summary;$('road-cache-status').classList.toggle('downloading',roadCacheEnabled&&!roadHold&&r.phase==='downloading'&&r.total>0);$('road-cache-status').style.setProperty('--fill',r.total?`${Math.round((r.complete||0)/r.total*100)}%`:'0%');$('road-cache-detail').textContent=`${summary}. ${roadHold&&roadCacheEnabled?'The 25-mile road download waits while you are driving. Tap Cache this area / retry to start it now; it starts by itself after you have been stopped for a minute.':r.message||'25-mile target; downloads and coverage may be incomplete. Roads are stored on this device.'}`;
 $('road-cache-toggle').textContent=roadCacheEnabled?'Pause road downloads':'Resume road downloads';
}
function useRoads(){roads=cacheRoads?.length?cacheRoads:baseRoads;if(worldLayer&&ready)worldLayer.setRoads(roads);labelRoads=null;}
function sendRoadPosition(force=false){
 if(!roadWorker||!ready)return;if(explore.active&&positioning.state.mode!=='gps')return;const live=positioning.state.mode==='gps'&&!!positioning.state.lastFix,point=live?[positioning.state.lastFix.lng,positioning.state.lastFix.lat]:toLngLat(player.x,player.y,area.origin);
 if(live&&!force&&!roadGpsPlanned){
  const speed=gps.speed??0;if(speed<SENSORS.movingSpeed){roadSlowSince??=performance.now();}else roadSlowSince=null;
  if(!roadHold&&speed>=ROAD_CACHE.driveSpeed){roadHold=true;roadWorker.postMessage({type:'pause'});showRoadCache();return;}
  if(roadHold){if(roadSlowSince===null||performance.now()-roadSlowSince<ROAD_CACHE.holdReleaseMs)return;roadHold=false;if(roadCacheEnabled)roadWorker.postMessage({type:'resume'});showRoadCache();force=true;}
 }
 // At speed a position update every 25 m would run worker maintenance about once a second; space them by ~4 s of travel instead.
 const threshold=gps.speed>=5?Math.max(25,gps.speed*4):25;
 if(!force&&lastRoadPoint&&roadDistance(lastRoadPoint,point)<threshold)return;
 const mode=positioning.state.mode==='gps'||area.live?'gps':'demo';if(mode==='gps'&&live)roadGpsPlanned=true;
 lastRoadPoint=point;roadWorker.postMessage({type:'position',point,origin:area.origin,mode,force});
}
function startRoadCache(){
 roadHold=false;
 if(roadWorker&&roadCacheState.phase==='shared cache'){roadWorker.terminate();roadWorker=null;}
 if(roadWorker){roadWorker.postMessage({type:'resume'});sendRoadPosition(true);return;}
 roadWorker=new Worker(new URL('./roads.worker.js',import.meta.url),{type:'module'});
 roadWorker.onmessage=({data})=>{if(data.type==='status'){roadCacheState=data;showRoadCache();}else if(data.type==='roads'&&data.origin.join()===area.origin.join()){cacheRoads=data.roads;useRoads();updateUI();drawMini();map.triggerRepaint();}else if(data.type==='cleared'){roadWorker.terminate();roadWorker=null;cacheRoads=null;useRoads();roadCacheState={phase:'cleared'};showRoadCache();updateUI();}};
 roadWorker.onerror=()=>{roadCacheState={phase:'unavailable',message:'Road storage failed. The current scene remains available.'};showRoadCache();};
 if(!roadCacheEnabled)roadWorker.postMessage({type:'pause'});sendRoadPosition();
}

// `target` is the last accepted fix in local metres; `speed`/`course` come from the receiver and drive the
// speed-aware rules in sensors.js (dead reckoning, snap threshold, course fusion). `blend` is the current course weight.
// Live-area failures back off 30 s → 5 min (`failures`, `retryAt`, honouring Retry-After); `prefetch` is the square the
// worker already holds ahead of the car, if any, so the edge swap needs no download.
// Indoor hint state: the latest verdict and how many fixes in a row had none (hysteresis before hiding the pill).
const indoor={id:0,verdict:null,misses:0,located:null};
// Explore a place: a manual (GPS-off) scene anywhere. `pending` is the requested {point, name} until its square loads
// (point null = back to the bundled LA demo); `active` while an explored square is the current area.
const explore={active:false,pending:null,name:null,point:null};
// Edge of the loaded area in manual mode: `asked` stops the prompt repeating until you walk `rearm` metres back in;
// `stepping` marks a next-area download so the player keeps its position instead of jumping to the centre.
const edge={asked:false,stepping:false,rearm:30};
// Building name pills: anchors/blockers arrive with each worker rebuild; `visible` is re-picked every UI tick (line of
// sight is a 2D test against nearby footprints); `pills` is a fixed pool of DOM nodes. `info` holds the open pop-up's
// abort controller and the position it was opened at; its contents are dropped on close.
const labels={anchors:[],blockers:[],solids:[],visible:[],pills:[],info:null};
// Noise control for name pills (v0.1.29). Each name keeps its own pill (no swapping text between slots); a new name
// must stay a candidate for 400 ms before it fades in, and a shown name survives 700 ms of dropping out (a lamppost
// ray, a turn of the head) before it fades out. Nothing is shown above 7 m/s, and the pick is skipped while the pose
// has not changed. At most LABELS.special + LABELS.shown pills exist at once.
const PILL={debounce:400,grace:700,maxSpeed:7};
labels.slots=new Map();labels.pose=null;
// Wayfinding (v0.1.33): junctions of the current roads and the signposts shown; street-level pins under the food and
// landmark names on screen (their screen points kept for tap picking); this session's discoveries (food/landmark ids
// and street names) and the trail as lng/lat, in memory only.
const way={junctions:[],junctionRoads:null,signKey:'',pinKey:'',screen:[],visited:new Map(),streets:new Set(),trail:[]};
// The whole pill is the tap target (v0.1.44); the round "i" stays as the visible cue and the keyboard target.
function pillElement(){const el=document.createElement('div');el.className='building-pill';el.innerHTML='<span class="pill-text"><b></b><small hidden></small></span><button type="button" aria-label="Building details">i</button>';el.onclick=e=>{e.stopPropagation();const v=labels.slots.get(el.dataset.id)?.v;if(v)openBuilding(el.dataset.info,v.title||v.name,el.querySelector('button'),v);};$('building-pills').append(el);return el;}
// Usable half-width of the view in radians: the camera's horizontal half-angle (from the vertical field of view
// fitView() sets and the window's shape), narrowed so a pill centred at the edge of it still fits on screen.
const viewHalf=()=>{const v=(innerWidth<700?SIGN.fov.phone:SIGN.fov.wide)*Math.PI/360,full=Math.tan(v)*innerWidth/Math.max(1,innerHeight);return Math.atan(full*Math.max(.45,1-200/Math.max(1,innerWidth)));};
// How steeply a sight line may climb and still be on screen: the tangent of the camera's pitch plus 80 % of the
// upper half of its vertical field of view (the top fifth is header and compass).
const viewRise=()=>Math.tan((player.pitch+(innerWidth<700?SIGN.fov.phone:SIGN.fov.wide)*.4)*Math.PI/180);
function syncBuildingPills(force=false){
 const now=performance.now(),fast=positioning.state.mode==='gps'&&(gps.speed??0)>PILL.maxSpeed;
 const pose=`${player.x.toFixed(1)},${player.y.toFixed(1)},${Math.round(player.heading/2)},${Math.round(player.pitch/2)},${labels.anchors.length},${innerWidth}x${innerHeight}`;
 let candidates;if(!ready||fast)candidates=[];else if(!force&&pose===labels.pose&&labels.visible)candidates=labels.visible;else{labels.trace=[];candidates=visibleLabels(labels.anchors,labels.blockers,{...player,half:viewHalf(),rise:viewRise()},LABELS.shown,labels.trace);}
 // Only a real pick is cached: before the scene is ready (or while driving) the next tick must pick again.
 labels.pose=ready&&!fast?pose:null;labels.visible=candidates;
 const seen=new Set();
 for(const v of candidates){seen.add(v.id);let slot=labels.slots.get(v.id);
  if(!slot){if(labels.slots.size>=LABELS.shown+LABELS.special+4)continue;slot={el:pillElement(),first:now,shown:false};labels.slots.set(v.id,slot);
   const el=slot.el;el.dataset.id=v.id;el.dataset.info=v.infoId||v.id;el.dataset.name=v.name;el.querySelector('b').textContent=v.name;const sub=el.querySelector('small');sub.textContent=v.sub||'';sub.hidden=!v.sub;el.title=[v.name,v.sub,v.basis].filter(Boolean).join(' · ');el.classList.toggle('inferred',v.tier==='inferred'||v.tier==='street');el.classList.toggle('approx',v.tier==='near');el.classList.toggle('minor',v.tier==='type'||v.tier==='street');el.classList.toggle('attr',v.tier==='type');el.classList.toggle('food',v.special==='food');el.classList.toggle('landmark',v.special==='landmark');}
  slot.v=v;slot.last=now;if(!slot.shown&&now-slot.first>=PILL.debounce)slot.shown=true;}
 let waiting=false;
 for(const [id,slot] of labels.slots){if(seen.has(id)){if(!slot.shown)waiting=true;continue;}if(!fast&&now-slot.last<PILL.grace){waiting=true;continue;}slot.el.remove();labels.slots.delete(id);}
 // The render loop sleeps once the view settles, so pending fade-ins and grace expiries get their own short timer.
 clearTimeout(labels.timer);labels.timer=waiting?setTimeout(()=>{syncBuildingPills();map.triggerRepaint();},150):0;
 map.triggerRepaint();
}
// Per frame: project each shown pill. Pills are placed best first (food/landmarks, then by rank) and shrink with
// distance (to 70 % at 70 m). fitPill (layout.js) keeps the pill whole on screen and on its own wall: anywhere
// between the roofline and a metre above the ground, at the free spot nearest the label point, clear of the HUD,
// the street pill and better labels; one that would have to leave its wall is hidden. `slot.state` records why.
function placeBuildingPills(project){
 // Signpost blades are in the way too (v0.1.94): a label used to sit on top of the street names.
 const pins=[],taken=[...overlays.obstacles,...(overlays.street?[overlays.street.rect]:[]),...pick.blades.map(b=>({x:b.x-Math.max(40,b.w),y:b.y-Math.max(10,b.h),w:2*Math.max(40,b.w),h:2*Math.max(10,b.h)}))],view={width:innerWidth,height:innerHeight};
 const order=[...labels.slots.values()].sort((a,b)=>!!(b.v.special&&!b.v.fallback)-!!(a.v.special&&!a.v.fallback)||(a.v.score??a.v.d)-(b.v.score??b.v.d));
 for(const slot of order){const {el,v}=slot;let on=slot.shown;slot.state=on?'shown':'waiting';
  const a=on?project(v.x,v.y,v.z):null;
  if(on){const strict=v.special&&!v.fallback,k=strict?1:Math.max(.7,Math.min(1,1.06-v.d/190)),w=(el.offsetWidth||140)*k,h=(el.offsetHeight||34)*k;
   // The wall's stretch on screen at this point: from 1.2 m below the roofline down to 1 m above the ground.
   let top=project(v.x,v.y,Math.max(v.z,(v.height||v.z)-LABELS.top)),base=project(v.x,v.y,Math.min(v.z,(player.z||0)+1)),fit=a.visible?fitPill({x:a.x,y:a.y,top:top.y,base:base.y,w,h,slack:(strict?48:28)+(innerWidth<=700?70:0)},taken,view,{prefer:slot.shift||0}):{on:false,state:'off screen'};
   // A label that has just lost its place stays away for a moment (PILL.rest), so one that fits on alternate frames
   // does not blink.
   const now=performance.now();if(fit.on&&!slot.wasOn&&now<(slot.rest||0))fit={on:false,state:'resting'};
   if(fit.on){slot.shift=fit.shift||0;el.style.left=fit.x+'px';el.style.top=fit.y+'px';el.style.scale=k<1?k.toFixed(2):'';taken.push(fit.rect);}else{on=false;slot.state=fit.state;if(slot.wasOn)slot.rest=now+1200;}}
  slot.wasOn=on;
  el.classList.toggle('on',on);if(on&&v.special&&!v.fallback)pins.push(v);}
 placePins(pins,project);
}
// One pin on the pavement under each food/landmark name that is actually on screen (at most LABELS.special), so a
// name reads as belonging to a place in the street; nothing new competes with the names for screen space.
function placePins(pins,project){
 const list=pins.map(v=>{const d=Math.hypot(v.x-player.x,v.y-player.y),{s,lift,head}=pinPose(d);return {id:v.infoId||v.id,name:v.name,x:v.x+v.nx*.8,y:v.y+v.ny*.8,s,lift,head,kind:v.special,visited:way.visited.has(v.infoId||v.id),v};});
 way.screen=list.map(p=>{const a=project(p.x,p.y,p.head);return a.visible?{p,x:a.x,y:a.y}:null;}).filter(Boolean);
 const key=list.map(p=>`${p.id}:${p.s.toFixed(2)}:${p.visited}`).join(';');if(key!==way.pinKey){way.pinKey=key;worldLayer.setBeacons(list);}
}
// The card never waits for the network. It opens with what this device already knows (the label, its address and
// where that came from), then, when online, checks three sources side by side and adds each answer as it arrives:
// the OSM element's tags, a Nominatim reverse lookup compared against the label's address, and a one-line Wikipedia
// description when OSM links one. Offline, or when a source fails or times out, the card just says so.
const dlRows=list=>list.flatMap(([label,value,href])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;if(href){const a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=value;dd.append(a);}else dd.textContent=value;return[dt,dd];});
function openBuilding(id,name,button=null,v=null){
 if(labels.info?.id===id)return;closeBuilding();stop();if(button)button.disabled=true;const controller=new AbortController(),info=labels.info={controller,id,x:player.x,y:player.y,button,pending:0,timer:0};
 const live=()=>labels.info===info,osm=/^(way|relation|node)\/\d+$/.test(String(id)),inferred=v?.src==='inferred'||v?.src==='street';
 $('building-title').textContent=name;showStamp(id,name,v);$('building-osm').hidden=!osm;if(osm)$('building-osm').href=`https://www.openstreetmap.org/${id}`;
 const local=[];
 if(v?.nameBasis)local.push(['Name',v.nameBasis]);
 if(v?.address)local.push([v.src==='street'?'Street':'Address',v.address+(v.src==='near'?' (approximate)':inferred?' (inferred)':'')]);
 if(v?.postal)local.push(['Postal',v.postal]);
 if(v?.basis)local.push(['Source',v.basis]);else if(v?.address)local.push(['Source','OpenStreetMap address tags on this building.']);
 if(v?.type)local.push(['Type',v.type]);
 $('building-info').replaceChildren(...dlRows(local));$('building-dialog').show();
 const status=$('building-status'),check=$('building-check');check.className='subtle';check.textContent='';
 if(navigator.onLine===false){status.textContent='Offline: showing only what is already on this device. Nothing was checked online.';return;}
 status.textContent='Checking online sources…';
 const done=()=>{if(!live())return;if(--info.pending<=0){clearTimeout(info.timer);status.textContent=info.failed?(info.got?'Some online sources did not answer.':'Online sources did not answer; this is what the device already had.'):'';}};
 const task=async run=>{info.pending++;try{await run();if(live())info.got=true;}catch(error){if(error.name!=='AbortError'||controller.signal.reason==='timeout')info.failed=true;}finally{done();}};
 // One deadline for the whole check; closing the card aborts it sooner.
 info.timer=setTimeout(()=>controller.abort('timeout'),ADDRESS.timeoutMs);
 if(v&&Number.isFinite(v.px))task(async()=>{
  const found=await reverseLookup(toLngLat(v.px,v.py,area.origin),controller.signal);if(!live())return;
  const result=compareAddress(v,found,[id,v.buildingId]);check.textContent=result.text;check.className=`subtle check-${result.verdict}`;
  const extra=[];
  // A name Nominatim holds for this very building heads the card when the label had none of its own; a name for
  // some other object nearby is only reported.
  if(found?.name&&found.name!==name){const mine=[id,v.buildingId].includes(found.element)||found.inside===true;if(mine&&v.tier!=='name'){$('building-title').textContent=found.name;extra.push(['Name','From Nominatim; not on this building in the map data loaded here.']);}else extra.push(['Nominatim name',found.name]);}if(found?.kind)extra.push(['Nominatim type',found.kind]);if(found?.place)extra.push(['Place',found.place]);
  $('building-info').append(...dlRows(extra));});
 if(osm)task(async()=>{
  const {tags}=await fetchInfo(id,controller.signal);if(!live())return;
  // Rows the card already shows from the label are not repeated; the six most useful first, the rest behind "More".
  const said=new Set(local.map(r=>String(r[1]).toLowerCase())),rows=infoRows(tags).filter(r=>!(r[0]==='Address'&&v?.address&&v.src!=='street'&&!inferred)&&!said.has(String(r[1]).toLowerCase()));
  $('building-info').append(...dlRows(rows.slice(0,6)));
  if(rows.length>6){const more=document.createElement('button');more.type='button';more.className='building-more';more.textContent=`More (${rows.length-6})`;more.onclick=()=>{more.remove();$('building-info').append(...dlRows(rows.slice(6)));};$('building-info').after(more);info.more=more;}
  if(tags.wikipedia){const wiki=await wikiSummary(tags.wikipedia,controller.signal);if(wiki&&live())$('building-info').append(...dlRows([['About',wiki.text,wiki.url]]));}});
 if(!info.pending){clearTimeout(info.timer);status.textContent='';}
}
// Closing scrubs the card: in-flight requests are aborted, every row and link is removed, and the only reference to
// what was fetched (labels.info) is dropped. Requests are made with cache: 'no-store', so nothing stays in the HTTP
// cache either, and the service worker only ever stores the app's own files.
// The passport: a named place is stamped the first time its card is opened (delight.js). Kept on this device.
function showStamp(id,name,v){
 const el=$('building-stamp');el.hidden=true;el.classList.remove('fresh');
 if(v?.tier!=='name'||!id)return;
 // The area's name goes on the stamp, unless you came by coordinates: "48.8608° N, 2.3367° E" is not a place name.
 const [lng,lat]=toLngLat(player.x,player.y,area.origin),place=explore.active&&explore.name&&!/°/.test(explore.name)?explore.name:'';
 const {stamp,fresh,stamps}=stampPassport(localStorage,{id:String(id),name,place,lat,lng});
 el.style.setProperty('--tilt',stampTilt(stamp.id)+'deg');el.replaceChildren(Object.assign(document.createElement('b'),{textContent:fresh?'Stamped':'In your passport'}),Object.assign(document.createElement('span'),{textContent:[stamp.place,stamp.date].filter(Boolean).join(' · ')}));
 el.hidden=false;if(fresh&&!calm.matches){void el.offsetWidth;el.classList.add('fresh');}
 $('passport-open').textContent=`Passport · ${stamps.length} stamp${stamps.length===1?'':'s'}`;
}
function openPassport(){
 const stamps=readPassport(localStorage),list=$('passport-list');list.replaceChildren(...stamps.map(s=>{const li=document.createElement('li');li.style.setProperty('--tilt',stampTilt(s.id)+'deg');li.append(Object.assign(document.createElement('b'),{textContent:s.name}),Object.assign(document.createElement('span'),{textContent:[s.place,s.date].filter(Boolean).join(' · ')}));
  if(Number.isFinite(s.lat)&&Number.isFinite(s.lng)){const go=Object.assign(document.createElement('button'),{type:'button',textContent:'Go back'});go.onclick=()=>{$('passport-dialog').close();explorePlace([s.lng,s.lat],s.name,s.place);};li.append(go);}return li;}));
 $('passport-empty').hidden=stamps.length>0;$('guide').close();$('passport-dialog').showModal();
}
function closeBuilding(){if(labels.info){clearTimeout(labels.info.timer);labels.info.controller.abort();if(labels.info.button)labels.info.button.disabled=false;labels.info.more?.remove();labels.info=null;}$('building-info').replaceChildren();$('building-status').textContent='';$('building-check').textContent='';$('building-check').className='subtle';$('building-title').textContent='';$('building-osm').removeAttribute('href');if($('building-dialog').open)$('building-dialog').close();}
function locate(){if(!gps.target||positioning.state.mode!=='gps')return;worker.postMessage({type:'locate',id:++indoor.id,x:gps.target[0],y:gps.target[1],origin:area.origin});}
function showIndoor(){const v=indoor.verdict,show=!!v&&positioning.state.mode==='gps';$('indoor-pill').hidden=!show;if(show){$('indoor-text').textContent=v.text;$('indoor-meta').textContent=`GPS HINT · ${v.level==='likely'?'HIGH':'LOW'} CONFIDENCE · ±${Math.round(v.accuracy)} m`;}scheduleLayout();}
// Driving-speed position track (alpha-beta filter on receiver timestamps); walking pace returns the raw fix.
const track=createTrack();
// Sensor log for diagnosing real drives: the last 600 fix deliveries, in memory only, in metres relative to the first
// logged fix (no latitude/longitude), exported only by the "Download sensor log" tap. Cleared when location is turned off.
const driveLog={origin:null,entries:[]};
function logFix(fix,verdict){
 if(!Number.isFinite(fix.lng)||!Number.isFinite(fix.lat))return;driveLog.origin??=[fix.lng,fix.lat];const [x,y]=toLocal([fix.lng,fix.lat],driveLog.origin);
 driveLog.entries.push({t:fix.timestamp,arrival:Date.now(),x:+x.toFixed(2),y:+y.toFixed(2),accuracy:fix.accuracy,speed:fix.speed,course:fix.heading,verdict,compass:gps.rawHeading,compassAccuracy:positioning?.state.compassAccuracy??null,view:+player.heading.toFixed(1),blend:+gps.blend.toFixed(2),track:track.state()&&{x:+track.state().x.toFixed(2),y:+track.state().y.toFixed(2),vx:+track.state().vx.toFixed(2),vy:+track.state().vy.toFixed(2),latency:track.state().latency}});
 if(driveLog.entries.length>600)driveLog.entries.shift();
}
const gps={target:null,rawHeading:null,retryAt:-Infinity,failures:0,retryMs:0,fixAt:0,speed:null,course:null,blend:0,prefetch:null,prefetchId:0,prefetching:false,prefetchRetryAt:-Infinity,prefetches:0};
const metrics={renderedFrames:0,drawCalls:0,vertices:0,triangles:0,buildings:0,geometryBytes:0,roadVertices:0,frameMs:null,fps:null,queryMs:null,responseBytes:null};
const keys=new Set();let ready=false,worldLayer,roads=[],busy=false,lastBuild=[0,0],lastStreamHeading=38,requestId=0,frameId=0,lastTime=0,uiTime=0,noticeTimer,drag=null,offlineReady=false;
const worker=new Worker(new URL('./world.worker.js',import.meta.url),{type:'module'});
const started=performance.now();
// The notice pill holds a message and, beneath it, a tqdm-style progress strip for whatever the app is waiting on:
// the bundled or live area (download → parse → build, bytes and rate from the worker), a prefetch, or GPS acquisition.
// One task shows at a time; the elapsed clock ticks while it is visible and nothing runs once it is hidden.
const progress={task:null,label:'',bytes:0,total:null,fraction:null,detail:'',startedAt:0,rate:0,lastAt:0,lastBytes:0};let progressTimer=0;
function showNotice(){$('notice').hidden=!$('notice-text').textContent&&$('progress').hidden;scheduleLayout();}
function notice(message,timeout=0){clearTimeout(noticeTimer);$('notice-text').textContent=message;showNotice();if(timeout)noticeTimer=setTimeout(()=>{$('notice-text').textContent='';showNotice();},timeout);}
function beginProgress(task,label,detail=''){
 if(progress.task!==task)Object.assign(progress,{task,startedAt:performance.now(),bytes:0,total:null,fraction:null,rate:0,lastAt:0,lastBytes:0});
 progress.label=label;progress.detail=detail;$('progress').hidden=false;showNotice();renderProgress();
 if(!progressTimer)progressTimer=setInterval(renderProgress,250);
}
function updateProgress(task,{bytes=null,total=null,fraction=null,detail}={}){
 if(progress.task!==task)return;
 if(bytes!==null){progress.bytes=bytes;updateRate(progress,bytes,performance.now());}
 if(total!==null)progress.total=total;if(fraction!==null)progress.fraction=fraction;if(detail!==undefined)progress.detail=detail;
 renderProgress();
}
function endProgress(task){if(progress.task!==task)return;progress.task=null;$('progress').hidden=true;clearInterval(progressTimer);progressTimer=0;showNotice();}
function renderProgress(){
 if(progress.task===null)return;const f=progressFraction(progress),el=$('progress');
 el.classList.toggle('indeterminate',f===null);$('progress-fill').style.setProperty('--fill',f===null?'0%':`${Math.round(f*100)}%`);
 if(f===null)el.removeAttribute('aria-valuenow');else el.setAttribute('aria-valuenow',String(Math.round(f*100)));
 $('progress-label').textContent=progress.label;$('progress-meta').textContent=progressText({...progress,elapsedMs:performance.now()-progress.startedAt});
}
const PHASES={downloading:'',parsing:'parsing OSM data',building:'building geometry'};
// `live` refreshes the fixed LA box; `center` loads a square around (or ahead of) the GPS `fix`, reusing a square the worker
// already holds unless `fresh`; neither → bundled snapshot.
function request({live=false,center=null,radius=null,fix=null,fresh=false,lean=false}={}){if(busy)return false;if(drone)leaveDrone(false);busy=true;$('refresh').disabled=true;worker.postMessage({type:'load',aerial:!calm.matches&&positioning.state.mode!=='gps',id:++requestId,url:new URL('osm-snapshot.json',document.baseURI).href,live,center,radius,fix,fresh,lean,heading:player.travelBearing??player.heading,x:center?0:player.x,y:center?0:player.y});beginProgress('area',center?'Downloading the OpenStreetMap area around you':live?'Refreshing this area from OpenStreetMap':'Loading the bundled OpenStreetMap area');return true;}
// Dynamic resolution (v0.1.42): while moving, a frame interval held above `slowMs` lowers the render scale a step, and
// one held under `fastMs` raises it back, never above the device (capped at 1.5) or below `min`.
const RESOLUTION=Object.freeze({max:Math.min(devicePixelRatio,1.5),min:Math.min(devicePixelRatio,.75),step:.25,slowMs:40,fastMs:24,lowerAfterMs:1500,raiseAfterMs:5000});
const resolution={ratio:RESOLUTION.max,since:0,trend:0};
function adaptResolution(now){const f=metrics.frameMs,trend=f>RESOLUTION.slowMs?-1:f<RESOLUTION.fastMs?1:0;
 if(trend!==resolution.trend){resolution.trend=trend;resolution.since=now;return;}
 if(!trend||now-resolution.since<(trend<0?RESOLUTION.lowerAfterMs:RESOLUTION.raiseAfterMs))return;
 const ratio=Math.max(RESOLUTION.min,Math.min(RESOLUTION.max,resolution.ratio+trend*RESOLUTION.step));resolution.since=now;
 if(ratio!==resolution.ratio){resolution.ratio=ratio;map.setPixelRatio(ratio);updateDetailState();}}
// Buildings drawn with less detail or not at all are reported, never dropped silently: a line under the data source,
// the performance panel, and once per area a notice when some are not drawn.
const detail={full:0,facades:0,boxes:0,omitted:0,farBoxes:0,farOmitted:0,downgraded:0,noticed:''};
function updateDetail(geometry,far){
 if(geometry){detail.facades=geometry.facades||0;detail.boxes=geometry.boxes||0;detail.omitted=geometry.omitted||0;detail.full=geometry.count-detail.facades-detail.boxes;}
 if(far){detail.farBoxes=far.fallback||0;detail.farOmitted=far.omitted||0;detail.downgraded=far.downgraded||0;}
 updateDetailState();
 const hidden=detail.omitted+detail.farOmitted,key=area.origin.join();
 if(hidden&&detail.noticed!==key){detail.noticed=key;const say=()=>notice(`Dense area: ${hidden.toLocaleString()} distant building${hidden===1?' is':'s are'} not drawn and others are simplified, to keep moving smooth. Walk closer to see them.`,9000);if(ready)say();else setTimeout(say,7000);}
}
function updateDetailState(){const simplified=detail.facades+detail.boxes+detail.farBoxes,hidden=detail.omitted+detail.farOmitted,low=resolution.ratio<RESOLUTION.max;
 const parts=[simplified&&`${simplified.toLocaleString()} simplified`,detail.downgraded&&`${detail.downgraded} block${detail.downgraded===1?'':'s'} as outlines`,hidden&&`${hidden.toLocaleString()} not drawn`].filter(Boolean),scale=low&&`${Math.round(resolution.ratio/RESOLUTION.max*100)} % resolution`;
 const el=$('detail-state');el.hidden=!parts.length&&!low;el.textContent=parts.length?['Busy area · '+parts.join(' · '),scale].filter(Boolean).join(' · '):low?`Rendering at ${scale} for smooth movement`:'';
 el.title=[parts.length&&'To keep the frame rate smooth, distant buildings are drawn as simple blocks, and only when even those do not fit are the furthest left out.',low&&'Frames were slow, so the view renders at a lower resolution; it sharpens again when frames are quick.'].filter(Boolean).join(' ');}
const map=new maplibregl.Map({container:'map',style:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#e6cca8'}}]},center:ORIGIN,zoom:18,pitch:90,maxPitch:95,centerClampedToGround:false,interactive:false,attributionControl:false,pixelRatio:resolution.ratio,maxTileCacheSize:16,renderWorldCopies:false,canvasContextAttributes:{antialias:false,preserveDrawingBuffer:false}});
function fitView(){map.setVerticalFieldOfView(innerWidth<700?SIGN.fov.phone:SIGN.fov.wide);if(ready)camera();scheduleLayout();}
// Overlay layout. Anchored UI (brand and header buttons, area name, compass, minimap, bottom bar, footer, stats) are
// obstacles; the sun button, view-mode button, notice, indoor pill and road-status line are placed in that priority order
// into the nearest free slot of their column, then the street pill per frame. A pill shrinks only when no slot fits
// (never below 60 %). Runs once per UI tick / layout change, not per frame.
const OBSTACLES='.brand,.header-actions,.area,.compass,.mini-wrap,.position,.controls,.view-actions,footer,#stats',MOVABLE=['sun-open','view-mode','notice','indoor-pill','road-cache-status','discovery'];
const overlays={obstacles:[],streetSize:{w:200,h:44},street:null,placements:{},overlaps:0};let layoutFrame=0;
const rectOf=el=>{const r=el.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height};};
function scheduleLayout(){if(!layoutFrame)layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;layoutOverlays();});}
function layoutOverlays(){
 if(!$('street-pill'))return;const viewport={width:innerWidth,height:innerHeight};
 const fixed=[...document.querySelectorAll(OBSTACLES)].filter(el=>el.offsetParent!==null).map(rectOf).filter(r=>r.w>0&&r.h>0);
 const pills=MOVABLE.map(id=>$(id));
 for(const el of pills){el.style.top='';el.style.bottom='';el.style.scale='';}
 const placed=[];overlays.placements={};
 for(const el of pills){
  if(el.hidden||el.offsetParent===null)continue;
  const rect=rectOf(el);if(rect.w<=0||rect.h<=0)continue;const p=place(rect,[...fixed,...placed],viewport);
  if(p.moved){el.style.top=`${p.y}px`;el.style.bottom='auto';}if(p.scale<1)el.style.scale=String(p.scale);
  const shown=placedRect(rect,p);placed.push(shown);overlays.placements[el.id]={rect:shown,scale:p.scale,moved:p.moved,shrunk:p.shrunk};
 }
 overlays.obstacles=[...fixed,...placed];
 const street=$('street-pill');if(!street.hidden){overlays.streetSize={w:street.offsetWidth||overlays.streetSize.w,h:street.offsetHeight||overlays.streetSize.h};}
 const visible=[...placed,...(street.hidden||!overlays.street?[]:[overlays.street.rect])];
 overlays.fixedOverlaps=overlapCount(fixed);overlays.baseOverlaps=overlapCount([...fixed,...placed])-overlays.fixedOverlaps;overlays.overlaps=overlapCount([...fixed,...visible])-overlays.fixedOverlaps;
}
fitView();addEventListener('resize',fitView);
if(window.ResizeObserver){const watch=new ResizeObserver(scheduleLayout);for(const el of [...document.querySelectorAll('.area,.bottom'),...MOVABLE.map(id=>$(id))])if(el)watch.observe(el);}
map.on('load',()=>{terrainFeed=createTerrainFeed({io:browserIO(),now:()=>performance.now(),onChange:levels=>{worldLayer.setTerrain(levels);growLand();if(ready){camera();updateUI();}}});
 worldLayer=createWorldLayer(player,metrics,project=>{
 // The street pill sits on the current street where the view meets it (labelPoint) and shows whenever that point is on
 // screen; the layout resolver nudges (or, with no room, shrinks) it off other overlays using the cached obstacle rects.
 placeBuildingPills(project);placeGo(project);placeDrone(project);
 const pill=$('street-pill'),point=street?labelPoint(labelSegments,player):[player.x+Math.sin(player.heading*Math.PI/180)*4.5,player.y+Math.cos(player.heading*Math.PI/180)*4.5,1.65+(player.z||0)],anchor=point?project(...point):{visible:false};
 const margin=24;pill.hidden=!anchor.visible||anchor.x<margin||anchor.x>innerWidth-margin||anchor.y<margin||anchor.y>innerHeight-margin;overlays.labelPoint=point;if(pill.hidden){overlays.street=null;overlays.overlaps=overlays.baseOverlaps??overlays.overlaps;return;}
 anchor.y=Math.min(anchor.y,innerHeight-140);
 const {w,h}=overlays.streetSize,rect={x:anchor.x-w/2,y:anchor.y-h/2,w,h},p=place(rect,overlays.obstacles,{width:innerWidth,height:innerHeight});
 pill.style.left=anchor.x+'px';pill.style.top=(p.y+h/2)+'px';pill.style.scale=p.scale<1?String(p.scale):'';overlays.street={rect:placedRect(rect,p),scale:p.scale};overlays.overlaps=(overlays.baseOverlaps??0)+overlays.obstacles.filter(o=>intersects(overlays.street.rect,o)).length;
});map.addLayer(worldLayer);camera();if(!startFromUrl())request();});
map.on('error',e=>{console.error(e.error);notice('The 3D view encountered an error. Reload to try again.');});
map.getCanvas().addEventListener('webglcontextlost',e=>{e.preventDefault();stop();notice('Graphics context lost. Reload the page to restore this area.');});
// On a bridge deck the eye rides on it; under one it stays on the road below (structures.js).
// Arrival fly-in and footsteps (delight.js). `arrival` is set when you land somewhere new; `steps` is the walk rhythm.
const calm=matchMedia('(prefers-reduced-motion: reduce)');let arrival=null,pendingFly=false;
// Seen from above (the arrival), buildings need the tall flat roofs the street view leaves out (world.js, `aerial`).
const air=()=>!!arrival||pendingFly||!!explore.arrive||!!drone;const steps={phase:0,level:0,lift:0};
// THE LIE OF THE LAND (v0.1.101; terrain-data.js fetches and checks it, terrain.js draws it). Heights are asked for once
// you are somewhere of your own choosing (a place you went to, or a refreshed area) or open the drone view; never
// for the bundled start, which makes no request at all, and not while GPS is driving the view. Nothing waits on them:
// the world is flat until they arrive, then the relief grows in over a second or so (`relief.shown`).
const relief={shown:0,raf:0,t:0,asked:false};let terrainFeed=null;
// A switch, as the road downloader has: localStorage 'navigator-terrain-enabled' = 'false' asks for no heights at all.
const terrainEnabled=()=>{try{return localStorage.getItem('navigator-terrain-enabled')!=='false';}catch{return true;}};
function wantTerrain(){if(!terrainFeed||!terrainEnabled()||positioning.state.mode==='gps'||!(relief.asked||area.radius||area.live))return;const at=drone||player;terrainFeed.want(area.origin,at.x,at.y);}
function growLand(){if(relief.raf||!worldLayer)return;relief.t=performance.now();
 const step=now=>{relief.raf=0;const want=worldLayer.hasTerrain()?1:0;if(relief.shown===want)return;const dt=Math.min(.05,Math.max(0,(now-relief.t)/1000));relief.t=now;
  relief.shown=calm.matches||!want?want:Math.min(1,relief.shown+dt/TERRAIN.ease);worldLayer.setShown(relief.shown*relief.shown*(3-2*relief.shown));if(ready)camera();if(relief.shown!==want)relief.raf=requestAnimationFrame(step);};
 relief.raf=requestAnimationFrame(step);}
// A camera in the air. The land takes its true shape as the camera climbs (airFactor: none below 10 m above your
// ground, all of it by 70 m), so on the street nothing is lifted and every height in the app means what it did.
// `height` is the camera's own height above your ground, before any lift: the shape of the land depends on that
// alone, never on the lift it causes (which would feed back). The camera then keeps its height above the ground
// under it wherever that ground is higher than `least` (yours, or for the drone the ground it looks at): it does
// not fly into a hillside, and the buildings standing on that hillside are as far below it as on the flat.
function aloft(e,height=e.z-(player.z||0),least=0){if(!worldLayer?.hasTerrain())return e;worldLayer.setAir(airFactor(height));return {...e,z:e.z+Math.max(least,worldLayer.groundAt(e.x,e.y))};}
function camera(){player.deck=standingHeight(bridges,player.x,player.y,player.deck);player.z=player.deck;const h=player.heading*Math.PI/180,z=1.65+(player.z||0)+viewLift+steps.lift;
 if(drone){let e=droneEye(drone),look={x:drone.x,y:drone.y,z:0};
  if(drone.rise){const v=riseView((performance.now()-drone.rise.t0)/DRONE.rise,{eye:{x:player.x,y:player.y,z},look:{x:player.x+Math.sin(h)*20,y:player.y+Math.cos(h)*20,z}},{eye:e,look});e=v.eye;look=v.look;if(v.done)drone.rise=null;}
  // v0.1.101: the drone looks at the land, not at sea level, and keeps its height above the higher of the land it
  // looks at and the land it is over.
  if(worldLayer?.hasTerrain()){const height=e.z-(player.z||0);worldLayer.setAir(airFactor(height));const g=worldLayer.groundAt(look.x,look.y);look={...look,z:look.z+g};e=aloft(e,height,g);}
  map.jumpTo(map.calculateCameraOptionsFromTo(toLngLat(e.x,e.y,area.origin),e.z,toLngLat(look.x,look.y,area.origin),look.z));return;}
 if(arrival){
  // Survey, then descent (delight.js). Both look from a point `back` metres from you on `bearing`, `height` up.
  const now=performance.now(),place=(bearing,back)=>{const b=bearing*Math.PI/180;return toLngLat(player.x-Math.sin(b)*back,player.y-Math.cos(b)*back,area.origin);};
  const high=(bearing,back,height)=>{const b=bearing*Math.PI/180;return aloft({x:player.x-Math.sin(b)*back,y:player.y-Math.cos(b)*back,z:height}).z;};
  if(arrival.phase==='survey'){
   const v=surveyView((now-arrival.t0)/1000,arrival.from,arrival.height);arrival.bearing=v.bearing;
   map.jumpTo(map.calculateCameraOptionsFromTo(place(v.bearing,v.back),high(v.bearing,v.back,v.height),toLngLat(player.x,player.y,area.origin),player.z||0));
   if((now-arrival.t0)/1000>=SURVEY.max)land();return;}
  const v=descentView((now-arrival.t1)/(arrival.ms||ARRIVAL.ms),arrival.plan,z),to=toLngLat(player.x+Math.sin(h)*v.ahead,player.y+Math.cos(h)*v.ahead,area.origin);
  map.jumpTo(map.calculateCameraOptionsFromTo(place(v.bearing,v.back),high(v.bearing,v.back,v.height),to,v.lookHeight+(player.z||0)));if(v.done){arrival=null;document.body.classList.remove('arriving','surveying');}return;}
 worldLayer?.setAir(airFactor(z-(player.z||0)));
 const eye=toLngLat(player.x,player.y,area.origin),ahead=toLngLat(player.x+Math.sin(h)*20,player.y+Math.cos(h)*20,area.origin);map.jumpTo(map.calculateCameraOptionsFromTo(eye,z,ahead,z+Math.tan(player.pitch*Math.PI/180)*20));}
// While it runs the street pill, building labels and notices are hidden (body.arriving): from the air they point at
// nothing and sat across the middle of the picture. They fade back in on landing.
function flyIn(){if(calm.matches||positioning.state.mode==='gps')return;
 // Begin over the road you land on, high enough to clear everything near, and circle (v0.1.74).
 const at=roadAt(roads,player.x,player.y,player.heading),road=at?.on?at.along:null;
 arrival={phase:'survey',t0:performance.now(),from:approachBearing(road,player.heading)??player.heading,height:surveyHeight(labels.solids),road,bearing:0,plan:null,t1:0};
 // A title card for the flight: where this is and what kind of place, from what the area already knows.
 const facts=()=>{const c=area.context;return [c?.setting,c?.climate,c?.homes?.name&&`houses: ${c.homes.name}`].filter(Boolean).join(' · ');};
 $('arrival-name').textContent=explore.active&&explore.name&&!/°/.test(explore.name)?explore.name:(at?.road?.name||'');   // not bare coordinates: the street you land on$('arrival-facts').textContent=facts();
 document.body.classList.add('arriving','surveying');const tick=()=>{if(!arrival)return;if(!$('arrival-facts').textContent)$('arrival-facts').textContent=facts();camera();if(arrival)requestAnimationFrame(tick);else{camera();updateUI();}};requestAnimationFrame(tick);}
// Land: from wherever the survey is now, by a way down that passes through no building (planDescent).
function land(){if(arrival?.phase!=='survey')return;
 arrival.plan=planDescent({x:player.x,y:player.y},{from:arrival.bearing,height:arrival.height,heading:player.heading,road:arrival.road,blockers:labels.solids},1.65+(player.z||0));
 arrival.phase='descent';arrival.t1=performance.now();document.body.classList.remove('surveying');
 if(!arrival.plan.clear){arrival=null;document.body.classList.remove('arriving');camera();}}
addEventListener('pointerdown',()=>land(),true);
const positioning=createPositioning({
 onRaw(fix,reason){logFix(fix,reason);},
 onFix(fix,course){
  gps.target=toLocal([fix.lng,fix.lat],area.origin);gps.fixAt=performance.now();gps.speed=Number.isFinite(fix.speed)&&fix.speed>=0?fix.speed:null;gps.course=positioning.state.course;
  track.update(gps.target,fix.timestamp,{speed:gps.speed,course:Number.isFinite(fix.heading)&&fix.heading>=0?fix.heading:gps.course,arrival:Date.now(),snap:snapDistanceFor(gps.speed,positioning.state.fixIntervalMs)});
  if(course!==null)player.travelBearing=course;
  if(positioning.state.fixes.accepted===1){[player.x,player.y]=gps.target;camera();notice(`Location found (±${Math.round(fix.accuracy)} m). ${positioning.state.compass==='on'?'Turn to look around.':'Drag to look around.'}`,6000);}
  ensureAreaCovers(fix);sendRoadPosition();locate();start();
 },
 onHeading(){gps.rawHeading=positioning.state.rawHeading;sunCheck?.onHeading();const target=sunCheck?.heading(gps.rawHeading)??gps.rawHeading;if(Math.abs(headingDelta(player.chevronHeading??player.heading,target))>SENSORS.idleHeading||(followCompass&&!drag&&Math.abs(headingDelta(player.heading,target))>SENSORS.idleHeading))start();},
 onError(kind){notice(kind==='denied'?'Location permission was denied. Manual exploration continues.':kind==='unavailable'?'Location is unavailable right now. Waiting for a fix…':'No location fix yet. Move to open sky or wait.',6000);},
 onState(){
  // GPS acquisition: from the enabling tap until the first accepted fix the pill shows an elapsed clock and why fixes are still being waited for.
  const s=positioning.state;
  if(s.mode==='gps'&&s.position==='waiting'&&!s.lastFix)beginProgress('gps','Acquiring your GPS position',s.fixes.rejected?`last fix ±${Math.round(s.accuracy)} m ${s.fixes.lastReason==='inaccurate'?'(too inaccurate, need ±60 m)':`(${s.fixes.lastReason})`}`:s.error==='unavailable'?'receiver reports no position yet':s.error==='timeout'?'no fix yet — move to open sky':'');
  else endProgress('gps');
  sunCheck?.refresh();applyMode();
 }
});
sunCheck=createSunCheck({getSensors:()=>positioning.state,onChange(){applyMode();start();}});
// Download a new square when the 180 m view radius would leave the loaded data. The bundled LA snapshot is preferred when it covers the fix.
// At speed the square is larger and centred ahead (liveSquare), and the next one is prefetched before the edge is reached.
function ensureAreaCovers(fix){
 const [x,y]=toLocal([fix.lng,fix.lat],area.origin),point=[fix.lng,fix.lat];
 if(areaCovers(x,y,area.bbox,area.origin)){prefetchAhead(point,edgeRunway(x,y,area.bbox,area.origin));return;}
 if(busy||performance.now()<gps.retryAt)return;
 const [bx,by]=toLocal(point,ORIGIN);
 if(areaCovers(bx,by,BBOX,ORIGIN))request();else{const square=liveSquare(point,gps.speed,gps.course);request({center:square.center,radius:square.radius,fix:point});}
}
function prefetchAhead(point,runway){
 if(!shouldPrefetch(runway,gps.speed)||gps.prefetching||performance.now()<gps.prefetchRetryAt||performance.now()<gps.retryAt)return;
 if(gps.prefetch&&areaCovers(...toLocal(point,gps.prefetch.origin),gps.prefetch.bbox,gps.prefetch.origin))return;
 // The bundled LA box never needs a download: from a live square, skip the prefetch when the runway ends back inside it.
 const ahead=liveSquare(point,gps.speed,gps.course,LIMITS.prefetchLeadS),square=liveSquare(ahead.center,gps.speed,gps.course);
 if(area.live){const exit=liveSquare(point,gps.speed,gps.course,Math.max(0,runway+1)/gps.speed).center;if(areaCovers(...toLocal(exit,ORIGIN),BBOX,ORIGIN))return;}
 gps.prefetching=true;gps.prefetches++;worker.postMessage({type:'prefetch',id:++gps.prefetchId,center:square.center,radius:square.radius,fix:ahead.center});beginProgress('prefetch','Preparing the next area ahead');
}
function reanchor(origin,bbox){
 const ll=toLngLat(player.x,player.y,area.origin);
 const targetLL=gps.target?toLngLat(...gps.target,area.origin):null;
 area.origin=origin;area.bbox=bbox;
 [player.x,player.y]=toLocal(ll,origin);if(targetLL){const before=gps.target;gps.target=toLocal(targetLL,origin);track.shift(gps.target[0]-before[0],gps.target[1]-before[1]);}
 worldLayer.setOrigin(origin);terrainFeed?.place(origin);cacheRoads=null;lastRoadPoint=null;sendRoadPosition();
}
worker.onmessage=({data})=>{
 if(data.type==='located'){
  if(data.id!==indoor.id)return;indoor.located=data.located;const verdict=indoorVerdict(data.located,positioning.state.accuracy,gps.speed);
  if(verdict){indoor.verdict=verdict;indoor.misses=0;}else if(++indoor.misses>=INDOOR.holdFixes)indoor.verdict=null;
  showIndoor();return;
 }
 if(data.type==='labels'){if(ready&&data.labels){for(const slot of labels.slots.values())slot.el.remove();labels.slots.clear();labels.anchors=data.labels.anchors;labels.blockers=data.labels.blockers;labels.solids=data.labels.solids||data.labels.blockers;labels.addresses=data.labels.addresses||null;labels.measured=data.labels.measured||null;labels.pose=null;syncBuildingPills(true);if(pendingFly){pendingFly=false;flyIn();}}return;}
 if(data.type==='extras'){if(ready&&data.extras){worldLayer.setSurfaces(data.extras.surfaces);worldLayer.setTrees(data.extras.trees);metrics.extras={areas:data.extras.areaCount,trees:data.extras.treeCount,mapped:data.extras.mappedTrees};}return;}
 if(data.type==='progress'){
  if(data.task==='prefetch'?data.id===gps.prefetchId:data.id===requestId)updateProgress(data.task==='prefetch'?'prefetch':'area',{bytes:data.bytes??null,total:data.total??null,detail:PHASES[data.phase]??''});
  return;
 }
 if(data.type==='prefetched'||data.type==='prefetch-error'){
  if(data.id!==gps.prefetchId)return;gps.prefetching=false;endProgress('prefetch');
  if(data.type==='prefetched'){if(data.bbox)gps.prefetch={bbox:data.bbox,origin:data.origin,radius:data.radius};}
  else{gps.prefetchRetryAt=performance.now()+retryDelay(1,data.retryMs);if(data.retryMs)gps.retryAt=Math.max(gps.retryAt,performance.now()+data.retryMs);}
  return;
 }
 if(data.id!==requestId)return;busy=false;$('refresh').disabled=false;endProgress('area');
 if(data.type==='error'){
  if(edge.stepping){edge.stepping=false;edge.asked=false;}
  if(explore.pending){const first=!ready;explore.pending=null;$('place-status').textContent=data.message;if(first){notice('That place could not be downloaded. Showing the Los Angeles demo instead.',7000);request();return;}}
  // Exponential backoff with jitter; a Retry-After from the service is never undercut and no second provider is tried on a rate limit.
  gps.failures++;gps.retryMs=retryDelay(gps.failures,data.retryMs);gps.retryAt=performance.now()+gps.retryMs;
  notice(ready?(data.oversized?'This area is too dense for the 8 MiB cap. Nearby streets stay empty beyond the loaded data.':`Area download unavailable. Your current area is still usable; next attempt in ${Math.round(gps.retryMs/1000)} s.`):'Could not load the bundled area. Reload when online.');$('refresh-info').textContent=data.message;return;}
 if(data.areaLoaded){
  gps.failures=0;gps.retryMs=0;gps.retryAt=-Infinity;if(gps.prefetch&&gps.prefetch.bbox.join()===data.bbox.join())gps.prefetch=null;
  if(data.origin.join()!==area.origin.join()||data.bbox.join()!==area.bbox.join())reanchor(data.origin,data.bbox);
  // An explored place (or the return to LA) starts at the centre of its square, like the demo.
  if(edge.stepping){edge.stepping=false;edge.asked=false;}
  if(explore.pending){explore.active=!!explore.pending.point;explore.name=explore.pending.name;if(explore.label&&explore.labelFor!==explore.pending.name)explore.label='';explore.point=explore.pending.point;explore.pending=null;explore.arrive=true;Object.assign(player,{x:0,y:0,pitch:0,travelBearing:null,chevronHeading:null});camera();}
  locate();
  area.live=data.live;area.radius=data.radius;area.provider=data.provider;area.cached=!!data.cached;area.kinds=data.kinds||null;area.prior=!!data.prior;metrics.responseBytes=data.bytes;
  $('area-name').textContent=explore.active?(explore.label||explore.name):data.radius?'Live area around you':'Downtown Los Angeles';
  area.context=data.context||null;worldLayer.setGround(area.context?.ground??0,area.context?.biome,area.context?.homes?.look??0);const eyebrow=area.context?`${area.context.setting} · ${area.context.climate}`.toUpperCase():'EXPLORING';$('area-eyebrow').textContent=eyebrow;$('area-eyebrow').title=eyebrow;
  $('data-state').textContent=`${data.live?'Live '+data.provider:'Bundled OSM'} · ${data.timestamp?data.timestamp.slice(0,10):data.radius?'this session':'fixed LA area'}${data.radius?` · ${data.radius*2} m square${data.cached?' · reused':''}`:''}`;
 }
 if(data.labels){labels.anchors=data.labels.anchors;labels.blockers=data.labels.blockers;labels.solids=data.labels.solids||data.labels.blockers;labels.addresses=data.labels.addresses||null;labels.measured=data.labels.measured||null;labels.pose=null;}if(arrival?.returning&&arrival.phase==='survey'&&data.labels)land();
 // The fly-in starts once this area's building outlines are in hand: its height and its way down depend on them.
 if(pendingFly){pendingFly=false;flyIn();}
 if(data.bridges){bridges=data.bridges;worldLayer.setBridges(bridges);player.deck=null;}
 if(data.roads){baseRoads=data.roads;roads=cacheRoads?.length?cacheRoads:baseRoads;worldLayer.setRoads(roads);}
 if(explore.arrive&&data.roads){explore.arrive=false;const start=roadStart(baseRoads,player,{face:true});if(start?.moved){Object.assign(player,{x:start.x,y:start.y,heading:start.heading,deck:null});camera();}
  // v0.1.76: you land looking DOWN THE STREET, not across it at the place you asked for. Of the road's two
  // directions, the one nearer the place, so it is ahead of you to one side and not behind you.
  {const on=roadAt(baseRoads,player.x,player.y,player.heading);if(on?.on){player.heading=on.along;camera();}}
  // v0.1.88: arriving by coordinates (a link, the passport) the header showed bare numbers. It names the street you
  // land on, then adds the town or district when one lookup says which.
  if(explore.active&&/°/.test(explore.name||'')){const street=roadAt(baseRoads,player.x,player.y,player.heading)?.road?.name||'',named=explore.name,show=t=>{if(explore.name!==named)return;explore.label=t;explore.labelFor=named;$('area-name').textContent=t;};
   if(street)show(street);const [lng,lat]=toLngLat(player.x,player.y,area.origin);localityAt(lat,lng).then(place=>{if(place)show(street&&!street.includes(place)?`${street}, ${place}`:street||place);});}
  // v0.1.75: start the fly-in here when this message brought the area's building outlines (it normally does). In
  // v0.1.74 the check for a pending fly-in sat above this line, so it was never started by the message that set it,
  // and fired later, at the next map update, mid-walk.
  if(data.labels)flyIn();else pendingFly=true;}
 if(data.bridges)camera();
 if(data.geometry)worldLayer.setBuildings({...data.geometry,far:data.far});if(data.geometry||data.far)updateDetail(data.geometry,data.far);if(data.extras){worldLayer.setSurfaces(data.extras.surfaces);worldLayer.setTrees(data.extras.trees);metrics.extras={areas:data.extras.areaCount,trees:data.extras.treeCount,mapped:data.extras.mappedTrees};}metrics.stream=data.stream;lastBuild=[data.x,data.y];lastStreamHeading=data.heading;
 if(Math.hypot(player.x-data.x,player.y-data.y)>12){busy=true;worker.postMessage({type:'rebuild',aerial:air(),id:++requestId,x:player.x,y:player.y,heading:player.travelBearing??player.heading});}
 metrics.queryMs=data.ms;wantTerrain();
 if(!ready){metrics.firstViewMs=performance.now()-started;ready=true;startRoadCache();showRoadCache();notice('Drag to look. Use the arrows or W A S D to explore, or enable your location.',7000);}
 else if(data.areaLoaded)notice(explore.active&&data.radius?`Exploring ${explore.name}. Use the arrows or W A S D; walk to the edge of the 800 m area to load the next one.`:data.radius?(data.cached?'OpenStreetMap area reused from this session.':`OpenStreetMap area loaded around you (${data.provider}).`):'OpenStreetMap area refreshed for this session.',5000);
 updateUI();drawMini();camera();syncBuildingPills(true);if(positioning.state.mode==='gps')start();
};
worker.onerror=()=>{busy=false;$('refresh').disabled=false;endProgress('area');endProgress('prefetch');notice('Map processing failed. Reload to restart the worker.');};
const mini={labels:[]};
// The circle is small, so it grows when you ask (v0.1.55): hovering or tabbing to it doubles it, and on a touch
// screen the first tap enlarges it and the second opens OpenStreetMap. It shrinks again when you leave or after a pause.
{const link=$('mini-link');let timer=0;
 const grow=on=>{clearTimeout(timer);if(link.classList.contains('big')===on)return;link.classList.toggle('big',on);drawMini();};
 link.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')grow(true);});
 link.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')grow(false);});
 link.addEventListener('focus',()=>{if(link.matches(':focus-visible'))grow(true);});link.addEventListener('blur',()=>grow(false));
 let touch=false;link.addEventListener('pointerdown',e=>{touch=e.pointerType!=='mouse';});
 link.addEventListener('click',e=>{if(touch&&!link.classList.contains('big')){e.preventDefault();grow(true);timer=setTimeout(()=>grow(false),8000);}});
 addEventListener('pointerdown',e=>{if(touch&&!link.contains(e.target))grow(false);});}
function drawMini(){
 // Drawn in 240 units whatever the circle's size; the backing store matches the screen's pixels (v0.1.55), so the
 // names are sharp instead of a 240-pixel bitmap stretched or squeezed to fit.
 const canvas=$('minimap'),css=Math.max(60,canvas.clientWidth||150),px=Math.min(900,Math.round(css*Math.min(3,devicePixelRatio||1)));if(canvas.width!==px){canvas.width=px;canvas.height=px;}
 const c=canvas.getContext('2d'),size=240,scale=.65,big=$('mini-link').classList.contains('big');c.setTransform(px/size,0,0,px/size,0,0);c.clearRect(0,0,size,size);c.fillStyle='#b9c3c8';c.fillRect(0,0,size,size);c.save();c.translate(120,120);c.scale(scale,-scale);c.translate(-player.x,-player.y);
 c.strokeStyle='#edf1f2';c.lineCap='round';c.lineJoin='round';for(const road of roads){c.lineWidth=road.width; c.beginPath();road.points.forEach((p,i)=>i?c.lineTo(...p):c.moveTo(...p));c.stroke();}
 drawWayfindingMini(c,scale);
 if(gps.target&&positioning.state.mode==='gps'){c.fillStyle='#2b8fa326';c.strokeStyle='#2b8fa3';c.lineWidth=1.5;c.beginPath();c.arc(gps.target[0],gps.target[1],Math.max(positioning.state.accuracy||0,1.5),0,Math.PI*2);c.fill();c.stroke();}
 c.restore();
 // Street names (v0.1.53), sized to read at about 9 px whatever size the circle is drawn at, and the link target:
 // the circle opens OpenStreetMap on the spot you are standing on.
 const font=Math.round((big?MINI.big.cssFont:MINI.cssFont)*size/css*10)/10;c.font=`600 ${font}px Inter,-apple-system,"Segoe UI",sans-serif`;c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';
 // Whole streets, not the road cache's two-point pieces: a name needs an unbroken run to lie along, and on a curve
 // or a roundabout no single piece is long enough (v0.1.89: the audit found no names at the Arc de Triomphe).
 mini.labels=miniLabels(baseRoads.length?baseRoads:roads,player,{font,measure:t=>c.measureText(t).width,first:street?.name||null,max:big?MINI.big.labels:MINI.labels});mini.font=font*css/size;mini.big=big;mini.pixels=px;
 for(const l of mini.labels){c.save();c.translate(l.x,l.y);c.rotate(l.angle);c.strokeStyle='#e9eef0e6';c.lineWidth=Math.max(3,font*.28);c.strokeText(l.text,0,0);c.fillStyle='#1f333a';c.fillText(l.text,0,0);c.restore();}
 // The scale bar is as long as 100 m is drawn, at any size of the circle.
 const bar=document.querySelector('.mini-scale'),len=Math.round(100*scale*css/size);if(bar&&bar.dataset.len!==String(len)){bar.dataset.len=len;bar.style.width=len+'px';bar.style.left=`calc(50% - ${len/2}px)`;}
 if(area?.origin)$('mini-link').href=osmLink(toLngLat(player.x,player.y,area.origin));
 c.save();c.translate(120,120);c.rotate(player.heading*Math.PI/180);c.fillStyle='#45dbdd44';c.beginPath();c.moveTo(0,0);c.arc(0,0,38,-Math.PI*.7,-Math.PI*.3);c.closePath();c.fill();c.fillStyle='#075963';c.strokeStyle='#8afff5';c.lineWidth=2;c.beginPath();c.moveTo(0,-13);c.lineTo(8,10);c.lineTo(0,6);c.lineTo(-8,10);c.closePath();c.fill();c.stroke();c.restore();
}
function applyMode(){
 const s=positioning.state,live=s.mode==='gps',compass=live&&s.compass==='on'&&followCompass;
 if(!live||s.compass!=='on')player.chevronHeading=null;
 document.body.dataset.mode=s.mode;document.body.dataset.heading=compass?'compass':'manual';
 $('gps').classList.toggle('on',live);$('gps').setAttribute('aria-pressed',String(live));$('gps-label').textContent=live?(s.position==='on'?`Live GPS · ±${Math.round(s.accuracy)} m`:s.position==='paused'?'GPS paused':'Waiting for GPS…'):'Use my location';
 $('gps-toggle').textContent=live?'Stop using my location':'Use my location';
 $('position-label').textContent=live?(s.position==='on'?`GPS POSITION · ±${Math.round(s.accuracy)} m`:'GPS POSITION · WAITING FOR FIX'):'VIRTUAL POSITION · GPS OFF';
 $('view-mode').hidden=!live;$('view-mode').disabled=s.compass!=='on';$('view-mode').setAttribute('aria-pressed',String(!followCompass));$('view-mode').textContent=s.compass!=='on'?'View: manual':followCompass?'View: compass':'View: free look';
 $('heading-source').textContent=live&&!followCompass?'FREE LOOK':compass&&drag?'LOOK AROUND':compass&&sunCheck?.snapshot().applied?'SUN-ALIGNED':compass&&gps.blend>=.5?'GPS COURSE':compass?(s.compassAccuracy!==null?`COMPASS ±${Math.round(s.compassAccuracy)}°`:'COMPASS'):live?({waiting:'COMPASS…',denied:'COMPASS DENIED',unavailable:'NO COMPASS',paused:'PAUSED'}[s.compass]||'MANUAL LOOK'):'MANUAL';
 $('reset').title=live?'Snap to the latest GPS fix':'Return to starting point';$('reset-label').textContent=live?'Snap':'Recenter';
 if(live&&s.compass!=='on'&&s.compass!=='waiting'&&!applyMode.warned){applyMode.warned=true;notice(s.compass==='denied'?'Motion & orientation access was denied. Drag or use the turn buttons to look around.':s.compass==='unavailable'?'No absolute compass is available here. Drag or use the turn buttons to look around.':'',6000);}
 if(!live)applyMode.warned=false;
 updateUI();
}
function updateStreetLabel(){
 sendRoadPosition();
 if(labelRoads===roads&&labelPosition&&Math.hypot(player.x-labelPosition.x,player.y-labelPosition.y)<.75)return;
 street=nearestStreet(roads,player,labelRoads===roads?street:null);labelRoads=roads;labelPosition={x:player.x,y:player.y};labelSegments=streetSegments(roads,street,player);
 $('street-kind').textContent=street?.kind||'STREET';$('street-name').textContent=street?.name||'Street not identified';
 $('street-pill').title=street?.name||'Street not identified';
}
// Runs on the UI tick (≤5 Hz while moving), not per frame: junctions only when the road set changes, then the three
// signposts, the trail, discoveries and the cross-street line of the street pill.
function updateWayfinding(){
 if(!ready||!worldLayer)return;
 if(way.junctionRoads!==roads){way.junctions=findJunctions(roads);way.junctionRoads=roads;way.signKey='';}
 const signs=pickSignposts(way.junctions,player),signKey=signs.map(s=>s.key).join(';');way.signs=signs;if(signKey!==way.signKey){way.signKey=signKey;worldLayer.setSigns(signs);}
 const ll=toLngLat(player.x,player.y,area.origin),last=way.trail.at(-1);
 if(!last||roadDistance(last,ll)>=WAYDATA.trailStep){way.trail.push(ll);if(way.trail.length>WAYDATA.trailMax)way.trail.shift();}
 // A food place or landmark counts as discovered once you have moved and come within 20 m of its name's wall.
 if(way.trail.length>1)for(const a of labels.anchors){if(!a.special)continue;const id=a.infoId||a.id;if(way.visited.has(id)||Math.hypot(a.x-player.x,a.y-player.y)>WAYDATA.visit)continue;way.visited.set(id,{ll:toLngLat(a.x,a.y,area.origin),kind:a.special});way.pinKey='';notice(`Discovered ${a.name}`,3500);}
 if(street?.name&&!way.streets.has(street.name)){way.streets.add(street.name);if(way.streets.size>1){const pill=$('street-pill');pill.classList.remove('fresh');void pill.offsetWidth;pill.classList.add('fresh');}}
 const next=nextCrossing(way.junctions,player,street?.name),line=next?`Crosses ${next.name} · ${formatDistance(next.distance)}`:'';
 if($('street-next').textContent!==line){$('street-next').textContent=line;$('street-next').hidden=!next;}
 const plural=(n,w)=>`${n} ${w}${n===1?'':'s'}`;const found=`Discovered ${plural(way.streets.size,'street')} · ${plural(way.visited.size,'place')}`;if($('discovery').textContent!==found||$('discovery').hidden){$('discovery').hidden=false;$('discovery').textContent=found;scheduleLayout();}
}
function drawWayfindingMini(c,scale){
 if(way.trail.length>1){c.strokeStyle='#169fb0';c.globalAlpha=.85;c.lineWidth=2.6/scale;c.beginPath();way.trail.forEach((ll,i)=>{const [x,y]=toLocal(ll,area.origin);if(i)c.lineTo(x,y);else c.moveTo(x,y);});c.stroke();c.globalAlpha=1;}
 for(const {ll,kind} of way.visited.values()){const [x,y]=toLocal(ll,area.origin);if(Math.abs(x-player.x)>190||Math.abs(y-player.y)>190)continue;c.beginPath();c.arc(x,y,3.4/scale,0,Math.PI*2);c.strokeStyle=PIN_COLORS[kind];c.lineWidth=1.6/scale;c.stroke();}
 for(const {p} of way.screen){c.beginPath();c.arc(p.x,p.y,4.5/scale,0,Math.PI*2);c.fillStyle=PIN_COLORS[p.kind];c.fill();c.strokeStyle='#173039';c.lineWidth=.8/scale;c.stroke();}
}
function updateUI(){updateStreetLabel();syncBuildingPills();updateWayfinding();if(labels.info&&Math.hypot(player.x-labels.info.x,player.y-labels.info.y)>LABELS.closeDistance)closeBuilding();const h=(player.heading%360+360)%360;const [lng,lat]=toLngLat(player.x,player.y,area.origin),s=positioning.state;$('heading').textContent=String(Math.round(h)%360).padStart(3,'0')+'°';$('cardinal').textContent=['N','NE','E','SE','S','SW','W','NW'][Math.round(h/45)%8];$('coordinates').textContent=`${Math.abs(lat).toFixed(5)}° ${lat<0?'S':'N'}  ${Math.abs(lng).toFixed(5)}° ${lng<0?'W':'E'}`;$('fps').textContent=metrics.fps?`${metrics.fps.toFixed(0)} fps`:'idle';
 const entries=[['Frame interval',metrics.frameMs?`${metrics.frameMs.toFixed(1)} ms`:'Move to measure'],['World draw calls',`${metrics.drawCalls} / 14${metrics.landCalls?` · land ${metrics.landCalls}`:''}`],['Terrain',terrainLine()],['Surfaces drawn / vertices',`${metrics.surfaces||0} / ${(metrics.surfaceVertices||0).toLocaleString()} (cap 30,000)`],['Trees drawn (mapped / area total)',`${metrics.trees||0} / 700 · ${metrics.extras?`${metrics.extras.mapped} OSM + ${metrics.extras.trees-metrics.extras.mapped} illustrative`:'—'}`],['LOD chunks full / silhouette / downgraded',metrics.stream?.lod?`${metrics.stream.lod.near} / ${metrics.stream.lod.far} / ${metrics.stream.lod.downgraded}`:'—'],['Silhouette buildings / vertices',metrics.stream?.lod?`${metrics.stream.lod.impostorBuildings} / ${metrics.stream.lod.impostorVertices.toLocaleString()} (cap 40,000)`:'—'],['Near detail full / façade / box / not drawn',`${detail.full} / ${detail.facades} / ${detail.boxes} / ${detail.omitted}`],['Far silhouettes boxed / not drawn',`${detail.farBoxes} / ${detail.farOmitted}`],['Render scale',`${resolution.ratio.toFixed(2)}× (device ${devicePixelRatio}×, max ${RESOLUTION.max}×)`],['Building vertices',`${metrics.vertices.toLocaleString()} / 90,000`],['Road vertices',`${metrics.roadVertices.toLocaleString()} / 18,000`],['Loaded buildings',`${metrics.buildings}`],['Chunks active / ahead',metrics.stream?`${metrics.stream.active} / ${metrics.stream.prefetched}`:'—'],['Resident chunks',metrics.stream?`${metrics.stream.resident} / 28`:'—'],['Cached building buffers',metrics.stream?`${(metrics.stream.cacheBytes/1048576).toFixed(2)} MiB`:'—'],['Geometry estimate',metrics.stream?`${(metrics.stream.geometryEstimateBytes/1048576).toFixed(2)} MiB`:'—'],['Evicted / promoted',metrics.stream?`${metrics.stream.evicted} / ${metrics.stream.promoted}`:'—'],['Lookup',metrics.stream?.lookupMode||'—'],['Sectors visited',metrics.stream?`${metrics.stream.sectorsVisited} / ${metrics.stream.sectorCount}`:'—'],['Candidate chunks',metrics.stream?`${metrics.stream.candidateChunks} / ${metrics.stream.indexed}`:'—'],['Lookup time',metrics.stream?`${metrics.stream.lookupMs.toFixed(3)} ms`:'—'],['Sector graph bytes',metrics.stream?`${(metrics.stream.graphBytes/1024).toFixed(1)} KiB`:'—'],['Chunk update',metrics.stream?`${metrics.stream.queryMs.toFixed(2)} ms`:'—'],['Disposed meshes',String(metrics.disposedBuffers||0)],['Omitted buildings / chunks',`${metrics.omitted||0} / ${metrics.stream?.omittedChunks||0}`],['Building styles (n/h/a/s/o/u/c)',area.kinds?area.kinds.join(' / ')+(area.prior?' · small-footprint square':''):'—'],['Source coordinate estimate',metrics.stream?`${(metrics.stream.sourceNumericBytes/1048576).toFixed(2)} MiB`:'—'],['Geometry buffers',`${(metrics.geometryBytes/1048576).toFixed(2)} MiB`],['Fetch + worker processing',metrics.queryMs?`${metrics.queryMs.toFixed(0)} ms`:'—'],['OSM response',metrics.responseBytes?`${(metrics.responseBytes/1048576).toFixed(2)} MiB`:'—'],['Loaded area',area.radius?`${area.radius*2} m square · ${area.provider}`:'Fixed LA box · '+area.provider],['JS heap',performance.memory?`${(performance.memory.usedJSHeapSize/1048576).toFixed(1)} MiB`:'Unavailable'],['GPU memory','Unavailable'],['Road package state',roadCacheState.phase],['Road packages',`${roadCacheState.complete||0} / ${roadCacheState.total||0}`],['Local road storage',`${((roadCacheState.bytes||0)/1048576).toFixed(2)} / 128 MiB`],['Cached road segments',`${roadCacheState.activeSegments||0} / 2400`],['Road packages evicted',String(roadCacheState.evicted||0)],
  ['GPS accuracy',s.mode!=='gps'?'Sensors off':s.accuracy!==null?`±${s.accuracy.toFixed(0)} m · ${s.fixes.accepted} used / ${s.fixes.rejected} rejected${s.fixes.lastReason&&s.fixes.lastReason!=='ok'?' ('+s.fixes.lastReason+')':''}`:'Waiting for fix'],['Fix interval',s.fixIntervalMs?`${s.fixIntervalMs.toFixed(0)} ms`:'—'],['GPS speed · course blend',s.mode!=='gps'?'—':`${gps.speed===null?'no speed':gps.speed.toFixed(1)+' m/s'} · ${Math.round(gps.blend*100)} % course`],['Compass bearing',s.rawHeading===null?'—':`${s.rawHeading.toFixed(1)}° (sensor)`],['Compass',s.mode!=='gps'?'Off':s.compass==='on'?(s.compassAccuracy!==null?`±${s.compassAccuracy.toFixed(0)}° · ${s.headingEvents} events`:`${s.headingEvents} events · accuracy not reported`):s.compass]];
 $('measurements').replaceChildren(...entries.flatMap(([label,value])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;return[dt,dd];}));scheduleLayout();}
// One line for the performance panel: where the heights came from, and what a second source made of them.
const TERRAIN_NAMES={aws:'Terrain Tiles (AWS)',mapterhorn:'Mapterhorn','open-meteo':'Open-Meteo'};
function terrainLine(){const t=terrainFeed?.state().near,name=id=>TERRAIN_NAMES[id]||id;if(!t)return '—';if(!t.source)return t.loading?'Asking for heights…':t.verdict==='unavailable'?'No heights to be had: the ground stays flat':relief.asked||area.radius||area.live?'—':'Not asked for (bundled area)';
 const here=worldLayer?.elevationAt(player.x,player.y);return `${name(t.source)}${t.coarse?' (coarse)':''} · ${t.verdict==='confirmed'?`confirmed by ${t.by.map(name).join(', ')}`:t.verdict==='disputed'?`disputed by ${t.against.map(name).join(', ')}`:'unchecked'} · you are at ${here==null?'?':Math.round(here)} m`;}
function loop(now){frameId=0;if(!ready||document.hidden)return;const dt=Math.min((now-lastTime)/1000,.05);const interval=now-lastTime;lastTime=now;
 if(interval>0&&interval<200){metrics.frameMs=metrics.frameMs?metrics.frameMs*.9+interval*.1:interval;metrics.fps=1000/metrics.frameMs;if(keys.size||drag)adaptResolution(now);}
 if(drone){droneFrame(dt,now);return;}
 const live=positioning.state.mode==='gps',sensorCompass=live&&positioning.state.compass==='on'&&gps.rawHeading!==null,compass=sensorCompass&&followCompass&&!drag;
 // Above walking pace the camera heading blends from the compass toward the GPS course; below it this is the compass alone.
 gps.blend=live?courseWeight(gps.speed,positioning.state.compassAccuracy):0;
 const targetHeading=sensorCompass?fuseHeading(sunCheck.heading(gps.rawHeading),gps.course,gps.blend):null;
 if(sensorCompass)player.chevronHeading=smoothHeading(player.chevronHeading??player.heading,targetHeading,dt);else player.chevronHeading=null;
 if(compass)player.heading=smoothHeading(player.heading,targetHeading,dt);
 else player.heading+=(Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft')))*65*dt;
 // v0.1.64: the up and down arrows walk (they used to tilt the view, so on a road "up" did nothing useful). Tilting
 // is a drag, or Page Up / Page Down.
 player.pitch=Math.max(-20,Math.min(4,player.pitch+(Number(keys.has('PageUp'))-Number(keys.has('PageDown')))*25*dt));
 let settled=true;
 if(live){
  if(gps.target){
   // Between fixes at speed, aim ahead of the last fix along the course so the camera glides instead of stepping.
   // The track predicts on the receiver clock and leads by the easing time constant, cancelling the v × τ lag of the easing.
   const aim=track.predict(Date.now(),SENSORS.positionTau)??gps.target;
   [player.x,player.y]=smoothPosition([player.x,player.y],aim,dt,SENSORS.positionTau,snapDistanceFor(gps.speed,positioning.state.fixIntervalMs));settled=Math.hypot(aim[0]-player.x,aim[1]-player.y)<SENSORS.idlePosition;
  }
  if(compass&&Math.abs(headingDelta(player.heading,targetHeading))>SENSORS.idleHeading)settled=false;
  if(sensorCompass&&Math.abs(headingDelta(player.chevronHeading,targetHeading))>SENSORS.idleHeading)settled=false;
 }else{
  let f=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown')),s=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));const length=Math.hypot(f,s);if(length>1){f/=length;s/=length;}
  moveHeld=f||s?moveHeld+dt:0;const v=moveSpeed(moveHeld);player.speed=f||s?v:0;
  const h=player.heading*Math.PI/180,nx=player.x+(Math.sin(h)*f+Math.cos(h)*s)*v*dt,ny=player.y+(Math.cos(h)*f-Math.sin(h)*s)*v*dt;
  const oldX=player.x,oldY=player.y;
  // Staying on the road (road-follow.js): forward follows the road; a step off every road surface asks first.
  let gx=nx,gy=ny;
  if(f||s){const turning=keys.has('ArrowLeft')||keys.has('ArrowRight')||!!drag,r=followStep(follow,roads,{x:player.x,y:player.y,heading:player.heading},{x:nx,y:ny},{forward:f>0&&!s,turning,turn:Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft')),dt});
   gx=r.x;gy=r.y;player.heading=r.heading;
   if(r.ask){follow.back=r.ask;stop();$('offroad-dialog').showModal();$('offroad-no').focus();return;}
   if(r.rejoined)notice(`Back on ${r.rejoined.name||'the road'}.`,2500);}
  const [bx,by,hit]=boundedToArea(gx,gy,area.bbox,area.origin);[player.x,player.y]=[bx,by];
  steps.lift=calm.matches?0:footstep(steps,Math.hypot(bx-oldX,by-oldY),dt);updateTravelBearing(player,player.x-oldX,player.y-oldY);
  if(hit)reachEdge();else if(edge.asked&&areaEdgeDistance(player.x,player.y,area.bbox,area.origin)>edge.rearm)edge.asked=false;
 }
 camera();
 if(!busy&&(Math.hypot(player.x-lastBuild[0],player.y-lastBuild[1])>12||Math.abs(headingDelta(lastStreamHeading,player.travelBearing??player.heading))>45)){busy=true;worker.postMessage({type:'rebuild',aerial:air(),id:++requestId,x:player.x,y:player.y,heading:player.travelBearing??player.heading});}
 if(now-uiTime>200){updateUI();drawMini();uiTime=now;}
 if(keys.size||!settled)frameId=requestAnimationFrame(loop);else{metrics.fps=null;updateUI();drawMini();}
}
let moveHeld=0;
// `off` is never reset by a map update: road data is re-sent as you move, and resetting it there (v0.1.62) cancelled
// "Yes, go off road" on the next step. Stepping onto a road is what ends it, in any area.
const follow={off:false,back:null};
// Picking a street (v0.1.79, road-follow.js): tap a name on a signpost, or the button that appears on the street the
// view is turned toward (the only way a street with no name can be chosen). Either way you are carried onto that
// street, facing down it, and forward then follows it. Manual mode only: with GPS on, your position is the receiver's.
const pick={target:null,at:0,blades:[]};let glide=null;
// DRONE VIEW (v0.1.84, drone.js). A second viewpoint above where you are: it flies level at 15 mph, and moving it
// never moves you. `drone` is the point it looks at ({x, y, heading, height}); null in first person.
let drone=null;const droneTags={at:0,streets:[],marks:[],pool:new Map()};
function enterDrone(){worldLayer?.setFocus(()=>drone&&!drone.rise?drone:null);
 if(!ready||drone||arrival||glide)return;if(positioning.state.mode==='gps'){notice('Drone view works in manual mode. Turn GPS off to use it.',5000);return;}
 stop();
 // Straight up from where you stand, to look ahead from above. If a building stands in the way of the climb (you
 // are inside one or against its wall), the climb leans just clear of it.
 const height=droneWant(skylineNear(labels.solids,player.x,player.y)),up=avoid({x:player.x,y:player.y},labels.solids,-Infinity,DRONE.column),clear=avoid(up,labels.solids,height),at=droneFocus(clear,player.heading,height);
 drone={x:at.x,y:at.y,heading:player.heading,height,rise:calm.matches?null:{t0:performance.now()}};droneTags.at=0;relief.asked=true;wantTerrain();
 document.body.classList.add('droning','drone-hint');clearTimeout(droneTags.hint);droneTags.hint=setTimeout(()=>document.body.classList.remove('drone-hint'),6000);$('drone-label').textContent='Street view';$('drone-icon').textContent='⇩';$('drone').setAttribute('aria-label','Street view');$('drone').setAttribute('aria-pressed','true');
 $('arrival-name').textContent='Drone view';$('arrival-facts').textContent='You have not moved. Fly with the arrows; hold forward to speed up; drag to turn.';
 busy=true;worker.postMessage({type:'rebuild',aerial:true,id:++requestId,x:drone.x,y:drone.y,heading:drone.heading});camera();start();}
function leaveDrone(rebuild=true){
 if(!drone)return;const was=drone;drone=null;keys.clear();document.body.classList.remove('droning','drone-hint');$('arrival-card').style.bottom='';$('arrival-card').style.top='';$('drone-label').textContent='Drone view';$('drone-icon').textContent='⇧';$('drone').setAttribute('aria-label','Drone view');$('drone').setAttribute('aria-pressed','false');
 for(const el of droneTags.pool.values())el.remove();droneTags.pool.clear();$('drone-you').hidden=true;$('drone-where').hidden=true;
 if(!rebuild)return;
 // A short fly-in back to where you stand: hold above your spot, facing as the drone did, until the buildings
 // around you are known again, then the same building-checked descent as an arrival, quicker (delight.js).
 const fly=!calm.matches;busy=true;worker.postMessage({type:'rebuild',aerial:fly,id:++requestId,x:player.x,y:player.y,heading:player.travelBearing??player.heading});
 if(fly){const on=roadAt(roads,player.x,player.y,player.heading);arrival={phase:'survey',t0:performance.now(),from:was.heading,height:was.height,road:on?.on?on.along:null,bearing:was.heading,plan:null,t1:0,ms:DRONE.back_ms,returning:true};
  $('arrival-name').textContent='';$('arrival-facts').textContent='';document.body.classList.add('arriving');
  const tick=()=>{if(!arrival)return;camera();if(arrival)requestAnimationFrame(tick);else{camera();updateUI();drawMini();start();}};requestAnimationFrame(tick);}
 else{camera();updateUI();drawMini();start();}}
function droneFrame(dt,now){
 const f=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown')),s=Number(keys.has('KeyD'))-Number(keys.has('KeyA')),turn=Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'));
 if(drone.rise){camera();frameId=requestAnimationFrame(loop);return;}
 const sky=skylineNear(labels.solids,drone.x,drone.y),height=droneHeight(drone.height,sky,dt);
 // The camera is the drone: it stays out of anything that reaches its height and slides round it (drone.js).
 const moved=droneFly(drone,{f,s,turn,dt},labels.solids,height),[bx,by]=boundedToArea(moved.x,moved.y,area.bbox,area.origin);
 drone={...moved,x:bx,y:by};camera();
 if(!busy&&Math.hypot(drone.x-lastBuild[0],drone.y-lastBuild[1])>25){wantTerrain();busy=true;worker.postMessage({type:'rebuild',aerial:true,id:++requestId,x:drone.x,y:drone.y,heading:drone.heading});}
 if(keys.size||drag||Math.abs(drone.height-droneWant(sky))>.5)frameId=requestAnimationFrame(loop);}
// Tags on the picture: street names lying along their streets, landmark names over their buildings, and where you are.
function placeDrone(project){
 if(!drone)return;const box=$('drone-tags'),now=performance.now();
 if(now-droneTags.at>300){droneTags.at=now;droneTags.streets=streetSpots(baseRoads.length?baseRoads:roads,drone.x,drone.y);droneTags.marks=landmarkTags(labels.anchors,drone.x,drone.y);}
 const live=new Set(),boxes=[],items=[];
 // Where the controls begin. Held sideways the pad and the view buttons are in the two lower corners and the space
 // between them is free, so the drone's line and card go there, low, and the middle of the picture stays clear (v0.1.98).
 const rectOf=q=>(typeof q==='string'?document.querySelector(q):q)?.getBoundingClientRect(),padBox=rectOf('.controls'),viewBox=rectOf('.view-actions'),corners=!!padBox&&!!viewBox&&padBox.right<innerWidth*.4&&viewBox.left>innerWidth*.6;
 const padTop=corners?Math.min(innerHeight-34,rectOf('footer')?.top||innerHeight):Math.min(...[$('road-cache-status'),document.querySelector('.controls'),document.querySelector('.view-actions')].map(e=>{const r=e?.getBoundingClientRect();return r&&r.height?r.top:innerHeight;}));
 const el=(key,cls,html)=>{let e=droneTags.pool.get(key);if(!e){e=document.createElement('div');e.className=cls;e.innerHTML=html;box.append(e);droneTags.pool.set(key,e);}live.add(key);return e;};
 const mark=$('drone-you');let you=project(player.x,player.y,(player.z||0)+2);
 // Off the picture (straight after the climb you are below the camera): the marker waits at the edge, on your side.
 const off=!you.visible||you.x<40||you.x>innerWidth-40||you.y<90||you.y>innerHeight-200;
 if(off){const h0=drone.heading*Math.PI/180,dx0=player.x-drone.x,dy0=player.y-drone.y,r=dx0*Math.cos(h0)-dy0*Math.sin(h0),f=dx0*Math.sin(h0)+dy0*Math.cos(h0),l=Math.hypot(r,f)||1;you={x:Math.min(innerWidth-90,Math.max(90,innerWidth/2+r/l*innerWidth*.42)),y:Math.min((document.querySelector('.controls')?.getBoundingClientRect().top||innerHeight-200)-96,Math.max(110,innerHeight/2-f/l*innerHeight*.42))};}
 // v0.1.89: where you are, from the drone's point of view. A pulsing diamond sits on your spot (or waits at the edge
 // of the picture on your side, with an arrow), and a line under the picture always says how far you are from the
 // middle of the view and which way, so you can find yourself however far the drone has gone.
 const h=drone.heading*Math.PI/180,dx=player.x-drone.x,dy=player.y-drone.y,right=dx*Math.cos(h)-dy*Math.sin(h),ahead=dx*Math.sin(h)+dy*Math.cos(h),far=Math.hypot(dx,dy),turn=Math.atan2(right,ahead)*180/Math.PI;
 const side=Math.abs(turn)<25?'ahead':Math.abs(turn)>155?'behind':`${Math.abs(turn)<65?'ahead ':Math.abs(turn)>115?'behind ':''}${turn>0?'right':'left'}`;
 mark.hidden=!!drone.rise;mark.classList.toggle('edge',off);mark.lastChild.textContent=off?'':'You are here';mark.lastChild.hidden=off;   // at the edge the line below already says how farmark.children[1].style.rotate=(turn-90).toFixed(0)+'deg';mark.style.left=you.x+'px';mark.style.top=you.y+'px';boxes.push({x:you.x,y:you.y-18,w:130,h:60});items.push(null);
 // Keep the line, the hint card and the edge diamond above the controls, wherever this screen puts them (v0.1.93:
 // on a phone they lay across the movement pad).
 const where=$('drone-where');where.hidden=!!drone.rise;where.style.bottom=Math.round(innerHeight-padTop+8)+'px';{const card=$('arrival-card'),hint=document.body.classList.contains('drone-hint');card.style.bottom=!hint?'':corners?'auto':Math.round(innerHeight-padTop+52)+'px';card.style.top=hint&&corners?'8px':'';}   // sideways the hint goes to the top edge, clear of the middle (v0.1.99)$('drone-where-text').textContent=far<12?'You are at the middle of this view':`You are ${formatDistance(far)} ${side}`;$('drone-where-arrow').style.rotate=(turn-90).toFixed(0)+'deg';$('drone-where-arrow').hidden=far<12;
 for(const m of droneTags.marks){const a=project(m.x,m.y,m.z);if(!a.visible)continue;const e=el('m:'+m.id,'drone-mark'+(m.major?' major':''),`<b></b><span></span>`);e.firstChild.textContent=m.name;e.lastChild.textContent=m.sub;
  const mw=e.offsetWidth||150,mx=Math.min(innerWidth-mw/2-6,Math.max(mw/2+6,a.x));boxes.push({x:mx,y:a.y,w:mw,h:e.offsetHeight||34});items.push({e,x:mx,y:a.y,rot:0});}
 // Of the places offered along each street, the ones in the picture and clear of the panels, three a street at most
 // and no two of one street within 240 px; 22 tags in all.
 const W0=innerWidth,H0=innerHeight,open=(x,y)=>x>20&&x<W0-20&&y>70&&y<Math.min(H0-190,padTop-44)&&!(y<290&&(x<Math.min(320,W0*.42)||Math.abs(x-W0/2)<95||x>W0-215)),used=new Map();let count=0;
 for(const t of droneTags.streets){if(count>=DRONE.streets)break;const a=project(t.x,t.y,.5),b=project(t.x+t.dx*12,t.y+t.dy*12,.5);if(!a.visible||!b.visible||!open(a.x,a.y))continue;
  const mine=used.get(t.name)||[];if(mine.length>=DRONE.perStreet||mine.some(p=>Math.hypot(p.x-a.x,p.y-a.y)<240))continue;mine.push(a);used.set(t.name,mine);count++;
  const e=el('s:'+t.name+':'+mine.length,'drone-street','');e.textContent=t.name;
  const rot=screenAngle(a,b),r=rot*Math.PI/180,w=e.offsetWidth||90,h=e.offsetHeight||18;boxes.push({x:a.x,y:a.y,w:Math.abs(Math.cos(r))*w+Math.abs(Math.sin(r))*h,h:Math.abs(Math.sin(r))*w+Math.abs(Math.cos(r))*h});items.push({e,x:a.x,y:a.y,rot});}
 const keep=new Set(separate(boxes));
 // Not under the panels: the place block (top left), compass (top centre), overview circle (top right), controls (bottom).
 const W=innerWidth,H=innerHeight,free=(x,y)=>x>20&&x<W-20&&y>70&&y<Math.min(H-190,padTop-44)&&!(y<290&&(x<Math.min(320,W*.42)||Math.abs(x-W/2)<95||x>W-215));
 items.forEach((it,i)=>{if(!it)return;const on=keep.has(i)&&free(it.x,it.y);it.e.classList.toggle('on',on);if(on){it.e.style.left=it.x+'px';it.e.style.top=it.y+'px';it.e.style.rotate=it.rot?it.rot.toFixed(1)+'deg':'';}});
 for(const [key,e] of droneTags.pool)if(!live.has(key)){e.remove();droneTags.pool.delete(key);}
}
const PATHS=new Set(['footway','path','pedestrian','steps','cycleway','bridleway']);
const streetWord=t=>t.name||(PATHS.has(t.highway)?'this unnamed path':t.highway==='service'?'this unnamed service road':t.highway==='track'?'this unnamed track':'this unnamed road');
const dialogOpen=()=>!!document.querySelector('dialog[open]');
function placeGo(project){
 const b=$('street-go'),idle=ready&&!glide&&!arrival&&!drone&&positioning.state.mode!=='gps'&&!dialogOpen(),now=performance.now();
 if(!idle){pick.target=null;pick.blades=[];b.hidden=true;return;}
 if(now-pick.at>160){pick.at=now;pick.target=streetTowards(roads,player);
  const t=pick.target,text=t?(t.name?`Go down ${t.name}`:`Go down ${streetWord(t)}?`):'';if(t&&b.textContent!==text)b.textContent=text;}
 const t=pick.target,a=t?project(t.x,t.y,(player.z||0)+.3):null;
 b.hidden=!a?.visible;if(a?.visible){b.style.left=Math.min(innerWidth-110,Math.max(110,a.x))+'px';b.style.top=Math.min(innerHeight-250,Math.max(130,a.y))+'px';}
 // Where each signpost blade is on screen, for tap picking. Blades grow with distance (signScale), as drawn.
 pick.blades=[];for(const s of way.signs||[]){const d=Math.hypot(s.x-player.x,s.y-player.y),k=signScale(d);[3.38,2.92].forEach((z,j)=>{const at=project(s.x,s.y,(player.z||0)+signZ(z*1.25,k));if(at.visible)pick.blades.push({x:at.x,y:at.y,name:s.names[j],wx:s.x,wy:s.y,w:70*k*12/Math.max(6,d),h:14*k*12/Math.max(6,d)});});}
}
function goDown(to){
 if(!to||glide||drone||positioning.state.mode==='gps')return;stop();pick.target=null;$('street-go').hidden=true;
 const d=Math.hypot(to.x-player.x,to.y-player.y);glide={t0:performance.now(),ms:calm.matches?0:Math.min(2600,Math.max(600,d/14*1000)),from:{x:player.x,y:player.y,heading:player.heading},to};
 const tick=()=>{if(!glide)return;const g=glide,u=g.ms?Math.min(1,(performance.now()-g.t0)/g.ms):1,k=u*u*(3-2*u);
  const [bx,by]=boundedToArea(g.from.x+(g.to.x-g.from.x)*k,g.from.y+(g.to.y-g.from.y)*k,area.bbox,area.origin);player.x=bx;player.y=by;player.heading=g.from.heading+headingDelta(g.from.heading,g.to.heading)*k;
  if(u>=1){glide=null;Object.assign(follow,{off:false,back:null,road:g.to.road,pos:{road:g.to.road,i:g.to.i,t:g.to.t,dir:g.to.dir},lateral:0,intent:null});notice(g.to.name?`On ${g.to.name}. Forward follows it.`:'On the unnamed way. Forward follows it.',3500);}
  camera();updateUI();drawMini();if(glide)requestAnimationFrame(tick);else start();};
 requestAnimationFrame(tick);
}
$('street-go').onclick=()=>goDown(pick.target);
$('drone').onclick=()=>drone?leaveDrone():enterDrone();addEventListener('keydown',e=>{if(e.code==='Escape'&&drone&&!document.querySelector('dialog[open]'))leaveDrone();});
$('offroad-yes').onclick=()=>{follow.off=true;follow.back=null;$('offroad-dialog').close();notice('Off road. Step back onto any road to follow it again.',4000);start();};
$('offroad-no').onclick=()=>{const b=follow.back;follow.back=null;$('offroad-dialog').close();if(b){Object.assign(player,{x:b.x,y:b.y,heading:b.heading});camera();updateUI();drawMini();}start();};
// Closing it any other way (Escape) is a "no".
$('offroad-dialog').addEventListener('cancel',e=>{e.preventDefault();$('offroad-no').click();});
function start(){if(!frameId&&ready){lastTime=performance.now();frameId=requestAnimationFrame(loop);}}
function stop(){moveHeld=0;if(drag){const id=drag.id;drag=null;if($('map').hasPointerCapture(id))$('map').releasePointerCapture(id);}keys.clear();if(frameId)cancelAnimationFrame(frameId);frameId=0;document.querySelectorAll('.controls button').forEach(b=>b.classList.remove('active'));metrics.fps=null;}
const supported=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown']);
addEventListener('keydown',e=>{if(!supported.has(e.code)||$('guide').open||$('place-dialog').open||$('edge-dialog').open||$('offroad-dialog').open||$('gps-dialog').open||$('sun-dialog').open||e.metaKey||e.ctrlKey||e.altKey)return;e.preventDefault();pendingFly=false;if(arrival?.phase==='survey'){land();return;}glide=null;keys.add(e.code);start();});addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',stop);addEventListener('focus',start);
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();positioning.pause();roadWorker?.postMessage({type:'pause'});}else{positioning.resume();if(roadCacheEnabled&&!roadHold)roadWorker?.postMessage({type:'resume'});start();}});
// Long-press on a hold button (or the 3D view) must not open the context menu, start a selection, or fire a click on
// release that re-triggers the button; the pointer handlers below are the only input path.
for(const el of [...document.querySelectorAll('[data-key]'),$('map')]){el.addEventListener('contextmenu',e=>e.preventDefault());el.addEventListener('selectstart',e=>e.preventDefault());}
for(const button of document.querySelectorAll('[data-key]')){button.addEventListener('click',e=>e.preventDefault());
 // iOS starts its long-press text/callout gesture from touchstart; cancelling it (non-passive) stops that while pointer events still fire.
 button.addEventListener('touchstart',e=>{if(e.cancelable)e.preventDefault();},{passive:false});}
// v0.1.91: pointer capture can be refused (the pointer has already gone, or the event did not come from a finger), and
// it used to throw before the key was set, so the press did nothing. A press now counts whether or not capture is
// given, and letting go is heard three ways, so a control can never be left held down.
// v0.1.95: the bottom panel sat a fixed 36 px above the screen's foot, on the assumption that the footer is 36 px
// tall. On a phone the footer wraps to two lines, and each time its text grew it rose over the position readout.
// The panel now sits on whatever height the footer really has.
{const foot=document.querySelector('footer'),set=()=>document.documentElement.style.setProperty('--footer',foot.offsetHeight+'px');set();try{new ResizeObserver(set).observe(foot);}catch{addEventListener('resize',set);}}
// FOLDS (v0.1.95). On a phone the screen is the picture, and the panels were taking it: a place block of five lines and
// two buttons, a position readout, a status line and a two-line footer. They are folded away behind two small
// buttons, and open on a tap: the place block shows its name with search beside it (the rest behind ▾), and the foot
// of the screen shows the map credit (position, road status, the full credit and Performance behind ⓘ). The movement
// pad, the view buttons, the compass, the overview and the street name are never folded: you play with those.
for(const [id,cls,shut,open] of [['area-toggle','area-open','▾','▴'],['info-toggle','info-open','ⓘ','✕']]){const b=$(id);b.onclick=()=>{const on=document.body.classList.toggle(cls);b.setAttribute('aria-expanded',String(on));b.textContent=on?open:shut;scheduleLayout();};}
const capture=(el,id)=>{try{el.setPointerCapture(id);}catch{/* the press still counts */}};
for(const button of document.querySelectorAll('[data-key]')){const up=()=>{keys.delete(button.dataset.key);button.classList.remove('active');};
 button.addEventListener('pointerdown',e=>{e.preventDefault();capture(button,e.pointerId);keys.add(button.dataset.key);button.classList.add('active');start();});for(const type of ['lostpointercapture','pointerup','pointercancel'])button.addEventListener(type,up);}
// A compass-follow drag temporarily owns the view; release eases back to the latest sensor heading.
$('map').addEventListener('pointerdown',e=>{if(!ready||drag||e.button!==0||!e.isPrimary)return;drag={x:e.clientX,y:e.clientY,id:e.pointerId,sx:e.clientX,sy:e.clientY,t:performance.now()};capture($('map'),e.pointerId);applyMode();});
$('map').addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;
 const peek=positioning.state.mode==='gps'&&positioning.state.compass==='on'&&followCompass;
 // A sweep across 80% of the viewport covers a full circle, in either direction, without a yaw limit.
 if(drone){drone.heading+=(e.clientX-drag.x)*.18;drag.x=e.clientX;drag.y=e.clientY;camera();start();return;}
 player.heading+=(e.clientX-drag.x)*(peek?360/Math.max(1,$('map').clientWidth*.8):.18);
 player.pitch=Math.max(-20,Math.min(4,player.pitch-(e.clientY-drag.y)*.12));drag.x=e.clientX;drag.y=e.clientY;camera();updateUI();drawMini();start();});
// A short tap with little movement on a street-level pin (within 44 px of it) opens that place's details card.
function endLook(e){if(!drag||e.pointerId!==drag.id)return;const tap=e.type==='pointerup'&&Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy)<8&&performance.now()-drag.t<500;drag=null;applyMode();start();
 if(!tap||drone)return;let best=null;for(const s of way.screen){const d=Math.hypot(e.clientX-s.x,e.clientY-Math.min(Math.max(e.clientY,s.y-14),s.y+40));if(d<44&&(!best||d<best.d))best={d,p:s.p};}if(best){openBuilding(best.p.id,best.p.v?.title||best.p.name,null,best.p.v);return;}
 // A tap on a signpost's blade takes you down the street it names (v0.1.79).
 let sign=null;for(const b of pick.blades){const dx=Math.abs(e.clientX-b.x),dy=Math.abs(e.clientY-b.y);if(dx<Math.max(48,b.w)&&dy<Math.max(22,b.h)&&(!sign||dy<sign.dy))sign={dy,b};}
 if(sign){const b=sign.b,to=streetNamed(roads,b.name,[b.wx,b.wy],(Math.atan2(b.wx-player.x,b.wy-player.y)*180/Math.PI+360)%360,player);if(to)goDown(to);}}
for(const event of ['pointerup','pointercancel','lostpointercapture'])$('map').addEventListener(event,endLook);
$('reset').onclick=()=>{stop();
 if(positioning.state.mode==='gps'){player.pitch=0;if(gps.target){[player.x,player.y]=gps.target;}if(positioning.state.course!==null)player.travelBearing=positioning.state.course;camera();drawMini();updateUI();start();notice(gps.target?'Snapped to the latest GPS fix.':'Waiting for a GPS fix.',2500);return;}
 Object.assign(player,{x:0,y:0,z:0,deck:null,heading:38,pitch:0,travelBearing:null,chevronHeading:null});camera();drawMini();updateUI();if(!busy){busy=true;worker.postMessage({type:'rebuild',aerial:air(),id:++requestId,x:0,y:0,heading:player.heading});}notice('Returned to the starting point.',2500);};
$('view-mode').onclick=()=>{followCompass=!followCompass;applyMode();start();notice(followCompass?'View follows the compass again.':'Free look: drag or use turn buttons. GPS still moves your position.',4000);};
function toggleGps(){if(positioning.state.mode==='gps'){followCompass=true;positioning.disable();track.clear();driveLog.origin=null;driveLog.entries.length=0;gps.target=null;gps.rawHeading=null;gps.speed=null;gps.course=null;gps.blend=0;gps.prefetch=null;indoor.verdict=null;indoor.misses=0;showIndoor();[player.x,player.y]=boundedToArea(player.x,player.y,area.bbox,area.origin);camera();drawMini();notice('Location off. Explore by hand up to the edge of the loaded area.',5000);}else{$('guide').close();$('gps-dialog').showModal();}}
$('gps').onclick=toggleGps;$('gps-toggle').onclick=toggleGps;$('gps-cancel').onclick=()=>$('gps-dialog').close();
$('gps-enable').onclick=()=>{$('gps-dialog').close();explore.active=false;setPlaceUrl(null);followCompass=true;stop();positioning.enable().then(ok=>{if(ok)notice('Waiting for your location…');});};
$('road-cache-toggle').onclick=()=>{roadCacheEnabled=!roadCacheEnabled;try{localStorage.setItem('navigator-roads-enabled',String(roadCacheEnabled));}catch{}if(roadCacheEnabled)startRoadCache();else roadWorker?.postMessage({type:'pause'});showRoadCache();};
$('road-cache-area').onclick=()=>{roadCacheEnabled=true;startRoadCache();sendRoadPosition(true);showRoadCache();};
$('road-cache-clear').onclick=()=>{roadCacheEnabled=false;try{localStorage.setItem('navigator-roads-enabled','false');}catch{}if(!roadWorker)startRoadCache();roadWorker.postMessage({type:'clear'});showRoadCache();};
$('menu').onclick=()=>{stop();$('guide').showModal();};
// At the edge: ask once, then download an 800 m square centred on the player (dropping the old one) or stay.
function reachEdge(){if(edge.asked||busy||edge.stepping||$('edge-dialog').open)return;edge.asked=true;stop();$('edge-dialog').showModal();}
$('edge-stay').onclick=()=>{$('edge-dialog').close();notice('Staying in this area. Walk back in and out to be asked again, or use Change place.',5000);};
$('edge-next').onclick=()=>{$('edge-dialog').close();const point=toLngLat(player.x,player.y,area.origin);
 if(!request({center:point,radius:LIMITS.area,fix:point,lean:true})){edge.asked=false;notice('An area is still loading. Try again in a moment.',4000);return;}
 edge.stepping=true;beginProgress('area','Downloading the next 800 m area');
 if(!explore.active){explore.active=true;explore.name=area.radius?'Next area':'Near downtown Los Angeles';}explore.point=point;setPlaceUrl(point,explore.name);};
// Explore a place: coordinates are parsed locally; anything else is looked up with Nominatim. GPS is turned off first,
// because a live fix would pull the scene back to where you are.
function setPlaceUrl(point,name){const url=new URL(location.href);if(point){url.searchParams.set('at',`${point[1].toFixed(5)},${point[0].toFixed(5)}`);if(name)url.searchParams.set('name',name);else url.searchParams.delete('name');}else{url.searchParams.delete('at');url.searchParams.delete('name');}history.replaceState(null,'',url);}
function explorePlace(point,name,detail=''){
 if(positioning.state.mode==='gps'){followCompass=true;positioning.disable();track.clear();gps.target=null;gps.rawHeading=null;gps.speed=null;gps.course=null;gps.blend=0;gps.prefetch=null;indoor.verdict=null;showIndoor();}
 const label=name||formatPoint(point);
 if(!request(point?{center:point,radius:LIMITS.area,fix:point}:{}))return false;
 explore.pending={point,name:label};if(point)beginProgress('area',detail?`Going to ${label}, ${detail}`:`Downloading OpenStreetMap around ${label}`);setPlaceUrl(point,name);return true;
}
function startFromUrl(){const at=new URL(location.href).searchParams.get('at'),point=at&&parseCoordinates(at);if(!point)return false;return explorePlace(point,new URL(location.href).searchParams.get('name')||null);}
function openPlace(){$('guide').close();stop();$('place-status').textContent='';placeSearch.text='';showChoices([]);$('place-input').value=explore.point?`${explore.point[1].toFixed(5)}, ${explore.point[0].toFixed(5)}`:'';$('place-dialog').showModal();$('place-input').focus();}
$('passport-open').onclick=openPassport;$('passport-close').onclick=()=>$('passport-dialog').close();{const n=readPassport(localStorage).length;$('passport-open').textContent=`Passport · ${n} stamp${n===1?'':'s'}`;}
$('building-close').onclick=closeBuilding;$('building-dialog').addEventListener('close',()=>{if(labels.info)closeBuilding();});
$('place-open').onclick=openPlace;$('guide-place').onclick=openPlace;$('place-cancel').onclick=()=>$('place-dialog').close();
const placeSearch={text:'',choices:[],landmarks:0};
function placeList(list,items,go){list.replaceChildren();for(const c of items){const li=document.createElement('li'),b=document.createElement('button'),n=document.createElement('strong'),d=document.createElement('span');b.type='button';n.textContent=c.name;d.textContent=c.detail||formatPoint(c.point);b.append(n,d);b.onclick=()=>go(c);li.append(b);list.append(li);}list.hidden=!items.length;}
function showLandmarks(place,items){placeList($('place-landmarks'),items,c=>goToChoice({point:c.point,name:c.name,detail:place.name}));$('place-landmarks-title').hidden=!items.length;if(place)$('place-landmarks-title').textContent=`Landmarks in ${place.name}`;}
// Best effort after a place is found: no landmarks, or Wikipedia being busy, just leaves the section out.
async function findLandmarks(place){const token=placeSearch.landmarks;try{const items=await searchLandmarks(place);if(token===placeSearch.landmarks&&$('place-dialog').open)showLandmarks(place,items);}catch{}}
function showChoices(choices){
 placeSearch.choices=choices;placeSearch.landmarks++;showLandmarks(null,[]);placeList($('place-choices'),choices,goToChoice);
 $('place-choices-title').hidden=!choices.length;$('place-choices-title').textContent=choices.length>1?'Did you mean':'Found';
 $('place-go').textContent=choices.length?`Go to ${choices[0].name}${choices[0].detail?`, ${choices[0].detail.split(', ').slice(-2)[0]}`:''}`:'Explore here';
}
function goToChoice(c){if(busy){$('place-status').textContent='An area is still loading. Try again in a moment.';return;}$('place-dialog').close();explorePlace(c.point,c.name,c.detail);}
$('place-input').addEventListener('input',()=>{if(placeSearch.choices.length&&$('place-input').value.trim()!==placeSearch.text){showChoices([]);$('place-status').textContent='';}});
$('place-form').onsubmit=async e=>{
 e.preventDefault();const text=$('place-input').value.trim();if(!text){$('place-status').textContent='Type coordinates or a place name.';return;}
 const point=parseCoordinates(text);
 if(point){showChoices([]);if(busy){$('place-status').textContent='An area is still loading. Try again in a moment.';return;}$('place-dialog').close();explorePlace(point,null);return;}
 if(text===placeSearch.text&&placeSearch.choices.length){goToChoice(placeSearch.choices[0]);return;}
 $('place-go').disabled=true;showChoices([]);$('place-status').textContent='Looking up that place with OpenStreetMap Nominatim…';
 // An address is searched loosely (places.js): near the place typed, or near where the map is when none is typed
 // (never in GPS mode: the search must not reveal where you are), with house numbers from the address register.
 const o=positioning.state.mode==='gps'?null:explore.point||area.origin,near=o?[Math.round(o[0]*10)/10,Math.round(o[1]*10)/10]:null;
 const register=async bbox=>{placeSearch.archive||=addressArchive(await latestRelease());return (await placeSearch.archive.points(bbox)).points;};
 try{const choices=await searchPlaces(text,fetch,undefined,{near,register});placeSearch.text=text;
  if(!choices.length){$('place-status').textContent='No place found. Check the spelling, add a region or country, or use coordinates such as 36.0957, -79.2670.';return;}
  showChoices(choices);findLandmarks(choices[0]);$('place-status').textContent=choices[0].exact?(choices.length>1?'Found that address. Other matches are listed below it.':'Found that address.'):choices[0].street?'Found the street, but not that house number.':choices.length>1?'Several places match. Pick the one you mean.':'Check this is the right place, then go.';}
 catch(error){$('place-status').textContent=`Place search is unavailable (${error.message}). Coordinates still work.`;}
 finally{$('place-go').disabled=false;}
};
$('place-la').onclick=()=>{$('place-dialog').close();if(!explore.active&&!area.live){notice('Already showing the Los Angeles demo.',3000);return;}explore.active=false;explorePlace(null,'Downtown Los Angeles');setPlaceUrl(null);};$('close-guide').onclick=()=>$('guide').close();
$('refresh').onclick=()=>request(area.live&&area.radius?{center:area.origin,radius:area.radius,fresh:true}:{live:true});
$('stats-toggle').onclick=()=>{const hidden=!$('stats').hidden;$('stats').hidden=hidden;$('stats-toggle').setAttribute('aria-expanded',String(!hidden));updateUI();};
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else notice('For a full-screen view on iPhone, use Share → Add to Home Screen.',6000);}catch{notice('Fullscreen is unavailable in this browser.',4000);}};
addEventListener('offline',()=>roadWorker?.postMessage({type:'pause'}));addEventListener('online',()=>{if(roadCacheEnabled&&!roadHold)roadWorker?.postMessage({type:'resume'});});
let installPrompt;addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});$('install').onclick=async()=>{await installPrompt?.prompt();installPrompt=null;$('install').hidden=true;};
if('serviceWorker'in navigator&&import.meta.env.PROD){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offlineReady=true;$('offline-status').textContent='App and bundled area are ready offline. Live building areas last for this session; downloaded road packages stay on this device. iPhone: Share → Add to Home Screen.';}).catch(()=>{$('offline-status').textContent='Offline setup failed. Keep this tab online and reload to retry.';});}else $('offline-status').textContent='Offline caching is enabled in the production build.';
applyMode();
// Read-only diagnostic snapshot. Sensor state is exposed for testing; no camera APIs exist in Prototype E.
// Development-only hook for browser checks: place the manual camera. Absent from production builds.
if(import.meta.env.DEV)window.navigatorTeleport=(x,y,heading=player.heading,pitch=player.pitch,lift=0)=>{viewLift=lift;Object.assign(player,{x,y,heading,pitch,deck:null});camera();updateUI();start();};
window.navigatorDriveLog=()=>({version:1,note:'metres east/north of the first logged fix; t = receiver ms, arrival = delivery ms',entries:driveLog.entries.slice()});
$('drive-log').onclick=()=>{const blob=new Blob([JSON.stringify(window.navigatorDriveLog(),null,1)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`navigator-sensor-log-${new Date().toISOString().slice(0,19).replace(/:/g,'')}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
// For the audit (src/audit): whether the 3D view is a picture. Reads a 7 by 7 grid of pixels straight after a frame
// is drawn (the only moment the drawing buffer can be read) and reports how much they vary.
window.navigatorProbe={picture:()=>new Promise(done=>{const t=setTimeout(()=>done(null),1500);map.once('render',()=>{try{const gl=map.painter.context.gl,w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,px=new Uint8Array(4),lum=[];
 for(let j=1;j<8;j++)for(let i=1;i<8;i++){gl.readPixels(Math.floor(w*i/8),Math.floor(h*j/8),1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);lum.push(.2126*px[0]+.7152*px[1]+.0722*px[2]);}
 const mean=lum.reduce((a,b)=>a+b,0)/lum.length,spread=Math.sqrt(lum.reduce((a,b)=>a+(b-mean)**2,0)/lum.length);clearTimeout(t);done({mean:Math.round(mean),spread:Math.round(spread*10)/10,distinct:new Set(lum.map(v=>Math.round(v/8))).size});}catch{clearTimeout(t);done(null);}});map.triggerRepaint();})};
{const audit=new URLSearchParams(location.search).get('audit');if(audit!==null)import('./audit/runner.js').then(m=>m.startAudit(audit));}
window.navigatorDiagnostics=()=>({terrain:{...(terrainFeed?.state()||{}),...(worldLayer?.terrainState()||{}),asked:relief.asked,enabled:terrainEnabled(),elevation:worldLayer?.elevationAt(player.x,player.y)??null,lift100:worldLayer?.groundAt(player.x+100,player.y)??0},player:{...player},viewMode:followCompass?'compass':'free',metrics:{...metrics},ready,busy,offlineReady,roadCache:{...roadCacheState,hold:roadHold,gpsPlanned:roadGpsPlanned},wayfinding:{...(worldLayer?.wayfindingState()||{}),junctions:way.junctions.length,signs:way.signKey,pins:way.screen.map(s=>({name:s.p.name,kind:s.p.kind,x:s.x,y:s.y})),visited:way.visited.size,streets:way.streets.size,trail:way.trail.length,next:$('street-next').hidden?null:$('street-next').textContent},layout:{overlaps:overlays.overlaps,fixedOverlaps:overlays.fixedOverlaps||0,placements:overlays.placements,street:overlays.street,obstacles:overlays.obstacles.length},indoor:{verdict:indoor.verdict,located:indoor.located,misses:indoor.misses,visible:!$('indoor-pill').hidden},progress:{task:progress.task,label:progress.label,bytes:progress.bytes,total:progress.total,fraction:progressFraction(progress),detail:progress.detail,visible:!$('progress').hidden,text:$('progress-meta').textContent},street:street?{...street}:null,limits:LIMITS,labels:{anchors:labels.anchors.length,blockers:labels.blockers.length,tiers:labels.anchors.reduce((t,a)=>{const k=a.special||a.tier||'name';t[k]=(t[k]||0)+1;return t;},{}),half:+(viewHalf()*180/Math.PI).toFixed(1),visible:(labels.visible||[]).map(v=>v.name),shown:[...labels.slots.values()].filter(s=>s.el.classList.contains('on')).map(s=>s.v.name),pills:[...labels.slots.values()].map(s=>({name:s.v.name,sub:s.v.sub||'',tier:s.v.special||s.v.tier,state:s.state||'waiting',d:Math.round(s.v.d)})),notShown:(labels.trace||[]).reduce((t,r)=>{t[r.reason]=(t[r.reason]||0)+1;return t;},{}),addresses:labels.addresses||null,measured:labels.measured||null},pick:{offer:pick.target?{name:pick.target.name,highway:pick.target.highway,distance:Math.round(pick.target.distance),shown:!$('street-go').hidden,text:$('street-go').textContent}:null,gliding:!!glide,blades:pick.blades.map(b=>({name:b.name,x:Math.round(b.x),y:Math.round(b.y)}))},drone:drone?{speed:Math.round((drone.speed||0)*10)/10,held:Math.round((drone.held||0)*10)/10,rising:!!drone.rise,dodging:!!drone.dodging,x:Math.round(drone.x),y:Math.round(drone.y),heading:Math.round(drone.heading),height:Math.round(drone.height),streets:[...document.querySelectorAll('.drone-street.on')].map(e=>e.textContent),landmarks:[...document.querySelectorAll('.drone-mark.on b')].map(e=>e.textContent),you:!$('drone-you').hidden,where:$('drone-where-text').textContent,youAtEdge:$('drone-you').classList.contains('edge')}:null,follow:{off:follow.off,asking:$('offroad-dialog').open,intent:follow.intent?{side:follow.intent.side>0?'right':'left',seconds:Math.round(follow.intent.seconds*10)/10}:null,on:follow.pos?{name:follow.pos.road.name||'',highway:follow.pos.road.highway||'',segment:follow.pos.i,of:follow.pos.road.points.length-1,dir:follow.pos.dir}:null,at:(a=>a?{on:a.on,d:Math.round(a.d*10)/10,half:a.half,name:a.road.name||''}:null)(roadAt(roads,player.x,player.y,player.heading))},arrival:arrival?{phase:arrival.phase,height:Math.round(arrival.height),bearing:Math.round(arrival.bearing),plan:arrival.plan&&{approach:Math.round(arrival.plan.approach),reach:arrival.plan.reach,clear:arrival.plan.clear},blockers:labels.solids.length}:null,mini:{font:mini.font,big:mini.big,pixels:mini.pixels,labels:mini.labels.map(l=>l.text),href:$('mini-link').getAttribute('href')},area:{...area},explore:{active:explore.active,name:explore.name,point:explore.point,pending:!!explore.pending},gps:{track:track.state(),target:gps.target?[...gps.target]:null,rawHeading:gps.rawHeading,speed:gps.speed,course:gps.course,blend:gps.blend,failures:gps.failures,retryMs:gps.retryMs,retryInMs:gps.retryAt===-Infinity?null:Math.max(0,gps.retryAt-performance.now()),prefetch:gps.prefetch,prefetching:gps.prefetching,prefetches:gps.prefetches},sun:sunCheck.snapshot(),sensors:JSON.parse(JSON.stringify(positioning.state))});
