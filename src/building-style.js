// Compact visual cues, not a claim about surveyed façades or current occupancy.
import {landmarkShape,landmarkSurface} from './landmarks.js';
export const BUILDING_STYLES=['neutral','home','apartments','storefront','office','utility','civic'];
const homes=new Set(['house','detached','semidetached_house','terrace','bungalow','cabin','farm','hut','stilt_house','static_caravan','houseboat']);
const homesMany=new Set(['apartments','residential','dormitory','hotel']);
const utility=new Set(['industrial','warehouse','garage','garages','parking','shed','barn','hangar','roof','bridge','construction','vacant','farm_auxiliary','greenhouse','carport','stable','cowshed','sty','kiosk']);
const civic=new Set(['civic','public','government','school','university','hospital','church','cathedral','chapel','mosque','synagogue','temple','train_station']);
const civicUses=new Set(['school','university','college','hospital','courthouse','townhall','police','fire_station','library','place_of_worship']);
const shops=new Set(['restaurant','cafe','fast_food','pub','bar','bank','pharmacy']);
const present=v=>!!v&&!['no','vacant','disused'].includes(v);
// Road classes that mark a residential street when no land-use polygon exists (small-town US OSM often has none).
export const residentialRoads=new Set(['residential','service','unclassified','living_street']);
// `heightDefault`: the height is a documented default, not a tag; `nearRoad`: class of the nearest non-footway road within
// 60 m when there is no land-use polygon; `prior`: most generic footprints in this square are small (see parseWorld).
// `countryside`: the square reads as a village or rural area (see context.js).
export function buildingStyle(tags,{landuse=null,height=12,area=0,heightDefault=false,nearRoad=null,prior=false,countryside=false}={}){
 const b=String(tags.building||'yes').toLowerCase(),uses=String(tags['building:use']||'').toLowerCase().split(';');
 const shop=present(tags.shop)||shops.has(tags.amenity)||uses.includes('retail');
 let kind=0,evidence='unknown';
 if(homes.has(b))kind=1;
 else if(homesMany.has(b))kind=2;
 else if(b==='retail')kind=3;
 else if(b==='office')kind=4;
 else if(utility.has(b))kind=5;
 else if(civic.has(b))kind=6;
 if(kind)evidence='building tag';
 // `building=residential` says someone lives there, not that it is a block of flats. With a house-sized footprint
 // and no storeys or height stated it is a house (v0.1.65): the twenty in Rowena Village, Cebu, are 50 to 245 m²
 // and were drawn as four-storey apartment blocks.
 if(b==='residential'&&area>0&&area<=250&&heightDefault&&!tags['building:levels']&&!tags['building:flats']){kind=1;evidence='footprint inference';}
 // A shop in apartments does not turn the upper floors into an office or shop.
 if(!kind){
  if(uses.includes('residential')||uses.includes('apartments'))kind=2;
  else if(civicUses.has(tags.amenity))kind=6;
  else if(uses.includes('industrial')||uses.includes('warehouse'))kind=5;
  else if(uses.includes('office')||present(tags.office))kind=4;
  else if(shop)kind=3;
  if(kind)evidence='use tag';
 }
 // In a village or the countryside an untagged footprint with no use or height evidence is a home if small, else a
 // farm or utility shed; a city default (glazed 12 m block) is the least likely reading there.
 if(countryside&&heightDefault&&(!kind&&['yes','building'].includes(b)||b==='residential'&&kind===2&&area<=300)&&!shop&&!present(tags.office)&&!civicUses.has(tags.amenity)&&!tags.amenity){kind=area<=300?1:5;evidence='area context';}
 // Generic commercial is not proof of an office. Explicit unusual types remain neutral.
 if(!kind&&['yes','building'].includes(b)&&landuse){
  if(landuse==='residential')kind=height<=10&&area<=250?1:2;
  else if(landuse==='retail')kind=3;
  else if(landuse==='industrial')kind=5;
  if(kind)evidence=kind===1&&heightDefault?'footprint inference':'landuse inference';
 }
 // No land-use polygon: a small generic footprint with no height evidence and no commercial cue, on a residential or
 // service street, in a square that is mostly small footprints, is a home by footprint. Anything else stays neutral.
 if(!kind&&['yes','building'].includes(b)&&!landuse&&prior&&heightDefault&&residentialRoads.has(nearRoad)&&area<=250&&!shop&&!present(tags.office)&&!tags.amenity){kind=1;evidence='footprint inference';}
 const levels=Number(tags['building:levels']);
 // Homes without a level count get 2.9 m floors; every other untagged style keeps 3.2 m.
 const floorHeight=Number.isFinite(levels)&&levels>0?Math.max(2.4,Math.min(6,height/levels)):kind===1?2.9:3.2;
 // A landmark type (pavilion, obelisk, tower…) where the tags or the name give one: such a building is drawn as
 // that type, never as a block with office windows.
 const shape=buildingShape(tags)||landmarkShape(tags,area);
 // `open`: nothing says what this is (a bare building=yes with no shop, office or amenity), so a later measurement
 // may decide it (measured.js).
 const open=!kind&&['yes','building'].includes(b)&&!shop&&!present(tags.office)&&!tags.amenity&&!tags.tourism;
 return {kind,evidence,storefront:kind===3||(shop&&[0,1,2,4].includes(kind)),floorHeight,...(open?{open:true}:{}),...(shape?{shape,...(landmarkSurface(shape)?{surface:landmarkSurface(shape)}:{}),tagged:!heightDefault,...(tags.material==='wood'?{stone:false}:{})}:{})};
}
// Landmark massing (structures.js) from the building type, or from a place of worship's religion on a generic
// footprint. Hindu and Jain temples are towers of a different form, so they keep the ordinary extrusion.
const WORSHIP={christian:'church',muslim:'mosque',buddhist:'temple',shinto:'temple',taoist:'temple'};
export function buildingShape(tags){
 const b=String(tags.building||'').toLowerCase(),religion=String(tags.religion||'').toLowerCase();
 if(['church','cathedral','chapel','basilica'].includes(b))return 'church';
 if(b==='mosque')return 'mosque';
 if(['temple','shrine','pagoda'].includes(b))return ['hindu','jain'].includes(religion)?null:'temple';
 if(tags.amenity==='place_of_worship'&&['yes','building','religious','civic'].includes(b)&&WORSHIP[religion])return WORSHIP[religion];
 // Mapped as a roof: a carport, a filling-station canopy, a covered court, a shelter (v0.1.82).
 if(['roof','carport'].includes(b)||(tags.amenity==='shelter'&&['yes','building','shelter'].includes(b)))return 'canopy';
 if(['industrial','warehouse','factory','manufacture','hangar'].includes(b))return 'industrial';
 if(['barn','cowshed','stable'].includes(b))return 'barn';
 if(b==='silo'||tags.man_made==='silo')return 'silo';
 if(['storage_tank','tank','gasometer'].includes(b)||['storage_tank','gasometer'].includes(tags.man_made))return 'tank';
 return null;
}
// Class of the nearest road (not footway/steps/path/cycleway) whose segment passes within `reach` of the footprint bounds.
// 60 m rather than the 35 m shopfront search: houses sit further back from the centreline than shopfronts do.
export function nearestRoadClass(bounds,roads,reach=60){
 const cx=(bounds[0]+bounds[2])/2,cy=(bounds[1]+bounds[3])/2;let best=reach*reach,kind=null,seen=0;
 for(const r of roads){if(['footway','steps','path','cycleway'].includes(r.highway))continue;
  for(let j=1;j<r.points.length;j++){const c=r.points[j-1],d=r.points[j];
   if(Math.max(c[0],d[0])<bounds[0]-reach||Math.min(c[0],d[0])>bounds[2]+reach||Math.max(c[1],d[1])<bounds[1]-reach||Math.min(c[1],d[1])>bounds[3]+reach)continue;
   const dx=d[0]-c[0],dy=d[1]-c[1],n=dx*dx+dy*dy,t=n?Math.max(0,Math.min(1,((cx-c[0])*dx+(cy-c[1])*dy)/n)):0,q=(cx-c[0]-t*dx)**2+(cy-c[1]-t*dy)**2;
   if(q<best){best=q;kind=r.highway;}if(++seen>=256)return kind;
  }
 }
 return kind;
}
export function containsPoint(rings,p){
 function ring(r){let yes=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;}return yes;}
 return ring(rings[0])&&!rings.slice(1).some(ring);
}
export function contextLanduse(zones,bounds){const point=[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2];return zones.find(z=>containsPoint(z.rings,point))?.use||null;}
// At most one street-facing edge; no storefronts on every courtyard/back wall. Homes use the same edge for a front door.
export function storefrontEdge(building,roads){
 if(!(building.style?.storefront||building.style?.kind===1)||building.rings[0].length>128)return -1;
 const ring=building.rings[0],bounds=building.bounds,candidates=[];
 for(const r of roads){if(['footway','steps','path','cycleway'].includes(r.highway))continue;
  for(let j=1;j<r.points.length;j++){const c=r.points[j-1],d=r.points[j];
   if(Math.max(c[0],d[0])<bounds[0]-35||Math.min(c[0],d[0])>bounds[2]+35||Math.max(c[1],d[1])<bounds[1]-35||Math.min(c[1],d[1])>bounds[3]+35)continue;
   candidates.push([c,d]);if(candidates.length>=64)break;
  }if(candidates.length>=64)break;
 }
 let best=35*35,index=-1;
 for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length],p=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  for(const [c,d] of candidates){const dx=d[0]-c[0],dy=d[1]-c[1],n=dx*dx+dy*dy,t=n?Math.max(0,Math.min(1,((p[0]-c[0])*dx+(p[1]-c[1])*dy)/n)):0,q=(p[0]-c[0]-t*dx)**2+(p[1]-c[1]-t*dy)**2;if(q<best){best=q;index=i;}}
 }
 return index;
}
