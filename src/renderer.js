import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import {ORIGIN, LIMITS} from './world.js';
import {createChevron} from './chevron.js';
import {createWayfinding} from './wayfinding.js';
import {LOD} from './chunks.js';
import {underDeck} from './structures.js';
import {createTerrain,TERRAIN_VERTEX,TERRAIN_FRAGMENT} from './terrain.js';
import {TERRAIN,drape} from './terrain-data.js';
export const TREES=Object.freeze({max:700,radius:220});
// Unit tree (1 m tall, crown radius 1): trunk to 40 % height, crown centred at 62 %. ~78 vertices, shared by every instance.
function treeModel(){
  const trunk=new THREE.CylinderGeometry(.07,.10,.45,3,1,true).rotateX(Math.PI/2).translate(0,0,.225),crown=new THREE.IcosahedronGeometry(1,1).scale(1,1,.36).translate(0,0,.62);
  const parts=[trunk.toNonIndexed(),crown],g=new THREE.BufferGeometry();let n=0;for(const p of parts)n+=p.attributes.position.count;
  const pos=new Float32Array(n*3),nor=new Float32Array(n*3),style=new Uint8Array(n*2);let at=0;
  parts.forEach((p,k)=>{p.computeVertexNormals();pos.set(p.attributes.position.array,at*3);nor.set(p.attributes.normal.array,at*3);for(let i=0;i<p.attributes.position.count;i++)style[(at+i)*2]=k+1;at+=p.attributes.position.count;});
  g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(n*2),2));g.setAttribute('style',new THREE.BufferAttribute(style,2));return g;
}

// `tone` is the per-building variant (1–255, 0 none; world.js VARIETY); only building geometry carries it.
// v0.1.101: every vertex is lifted by the land under it (terrain.js). `local` stays the flat position: façades, haze and
// the draw radius are worked out on the flat, as before.
const vertexShader = `${TERRAIN_VERTEX}uniform float kind; attribute vec2 anchor; attribute vec2 style; attribute float tone; varying vec3 local; varying vec3 norm; varying vec2 facade; varying vec2 buildingStyle; varying float height; varying float clump; varying float variant;
void main(){height=0.;clump=.5;variant=tone;local=position;norm=normal;facade=uv;buildingStyle=style;tShade=terrainLit(position.xy);
 // A building (kind 0, or 3 for a far silhouette) is lifted whole, by the land at its anchor; flat things vertex by vertex.
 vec2 at=kind<.5||(kind>2.5&&kind<3.5)?anchor:position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy,position.z+terrainZ(at),1.);}`;
// Trees: one instanced low-poly model (3-sided trunk, 20-face crown); each instance matrix carries position and size.
// Per-instance shape (0 broadleaf, 1 conifer, 2 palm) morphs one shared unit model in the vertex shader, so three
// species shapes still cost one draw call. Each instance also gets a yaw, and crown vertices a stable radial jitter
// (hash of instance position + vertex position; shared corners hash alike, so the crown never cracks).
const treeVertexShader = `${TERRAIN_VERTEX}attribute vec2 style; attribute float shape; varying vec3 local; varying vec3 norm; varying vec2 facade; varying vec2 buildingStyle; varying float height; varying float clump; varying float variant;
float h1(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
float hv(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float nv(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hv(i),hv(i+vec3(1,0,0)),f.x),mix(hv(i+vec3(0,1,0)),hv(i+vec3(1,1,0)),f.x),f.y),mix(mix(hv(i+vec3(0,0,1)),hv(i+vec3(1,0,1)),f.x),mix(hv(i+vec3(0,1,1)),hv(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){
 vec3 p=position,n=normal;clump=.5;variant=0.;vec2 id=instanceMatrix[3].xy;float yaw=h1(vec3(id,1.))*6.2832,c=cos(yaw),s=sin(yaw);
 // Per-tree seed: a hashed offset into the noise field (nearby trees no longer sample neighbouring, similar noise),
 // plus independent crown stretch, lump strength and crown-height placement.
 vec3 seed=vec3(h1(vec3(id,3.)),h1(vec3(id,7.)),h1(vec3(id,11.)))*vec3(41.,59.,23.);
 float k1=h1(vec3(id,13.)),k2=h1(vec3(id,17.)),k3=h1(vec3(id,19.)),k4=h1(vec3(id,23.));
 if(style.x>1.5){
  vec3 q=p-vec3(0,0,.62);vec3 u=normalize(position-vec3(0,0,.62))*(1.8+k3*1.4)+seed;
  float lump=.55*nv(u)+.3*nv(u*2.1+4.7)+.15*nv(u*4.3+1.9);clump=lump;
  if(shape>1.5){
   // Palm: a small crown of drooping fronds. Radial spikes come from a high-frequency angular term, varied per tree.
   float a=atan(q.y,q.x),spike=pow(abs(sin(a*(3.5+floor(k1*2.)*.5)+k2*6.2832)),2.5);
   q.xy*=(.35+1.05*spike)*(.9+.3*lump);q.z=q.z*.09+.02-dot(q.xy,q.xy)*(.06+.03*k3);
   p=vec3(0,0,.94)+q;n=normalize(mix(n,normalize(vec3(q.xy,.8)),.7));
  }else{
   float j=1.+(lump-.5)*(.45+.35*k4);q.xy*=j*vec2(.85+.3*k1,.85+.3*k2);q.z*=shape>.5?1.:mix(1.,j,.5)*(.85+.3*k3);
   vec3 soft=normalize(q*vec3(1,1,2.6));n=normalize(mix(n,soft,.85));
   if(shape>.5){float t=clamp((q.z+.36)/.72,0.,1.);p=vec3(q.xy*(1.25-t)*1.1,.14+(q.z+.36)*1.25);n=normalize(vec3(n.xy,.5));}
   // Broadleaf: crown centre between 58 % and 70 % of height, so trunk-to-crown ratio differs tree to tree.
   else p=vec3(0,0,.58+.12*k2)+q;
  }
 }else if(shape>1.5){p.xy*=mix(.75,.42,p.z/.45);p.z*=1.98;}
 // Palms lean and curve a little (quadratic in height), trunk and crown together.
 if(shape>1.5){vec2 lean=(vec2(k1,k4)-.5)*1.6;p.xy+=lean*p.z*p.z;}
 p.xy=mat2(c,s,-s,c)*p.xy;n.xy=mat2(c,s,-s,c)*n.xy;
 vec4 w=instanceMatrix*vec4(p,1.);local=w.xyz;norm=normalize(mat3(instanceMatrix)*n);facade=id;buildingStyle=vec2(style.x,shape);height=p.z;w.z+=terrainZ(id);tShade=vec2(1.,0.);gl_Position=projectionMatrix*modelViewMatrix*w;}`;
// Contact shadow: an 8-sided disc per tree, offset away from the art-direction sun and stretched along it.
const shadowVertexShader = `${TERRAIN_VERTEX}varying vec2 disc; varying vec3 local;
void main(){disc=position.xy;vec3 p=position;float r=instanceMatrix[0].x,h=instanceMatrix[2].z;p.xy*=r*1.05;p.x+=.65*h*.18;p.y+=.35*h*.18;p.x*=1.;vec4 w=vec4(instanceMatrix[3].xy+p.xy,.03,1.);local=w.xyz;w.z+=terrainZ(instanceMatrix[3].xy);gl_Position=projectionMatrix*modelViewMatrix*w;}`;
const shadowFragmentShader = `precision highp float;varying vec2 disc;varying vec3 local;uniform vec2 eye;uniform float radius;
void main(){float d=distance(local.xy,eye);if(d>radius)discard;float a=(1.-smoothstep(.35,1.,length(disc)))*.34*(1.-smoothstep(radius*.5,radius,d));gl_FragColor=vec4(.08,.07,.05,a);}`;
// Analytic material cues: no textures, shadow maps, reflection targets or extra passes.
// The afternoon light is art direction, independent of the measured compass/sun check.
const fragmentShader = `precision highp float;
${TERRAIN_FRAGMENT}uniform vec2 eye; uniform float radius; uniform float fogRadius; uniform vec2 fade; uniform float kind; uniform float ground; uniform vec3 earthA; uniform vec3 earthB; uniform vec3 leafTint; uniform float homeLook;
varying vec3 local; varying vec3 norm; varying vec2 facade; varying vec2 buildingStyle; varying float height; varying float clump; varying float variant;
vec3 pick5(float t,vec3 a,vec3 b,vec3 c,vec3 d,vec3 e){return t<.2?a:t<.4?b:t<.6?c:t<.8?d:e;}
float grain(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(grain(i),grain(i+vec2(1,0)),f.x),mix(grain(i+vec2(0,1)),grain(i+vec2(1,1)),f.x),f.y);}
// Bare ground between mapped surfaces: paving tiles in a city (ground 0), patchy ground in the countryside (1) in the
// climate's two earth tones (climate.js): green and brown in a temperate place, red sand in a hot desert. Paving is
// concrete grey warmed by the local earth, so a subarctic city does not read as sand.
vec3 bareGround(vec2 p){vec2 tile=abs(fract(p/2.)-.5);vec3 paving=mix(vec3(.58,.57,.54),earthB,.35)*(1.-.10*step(.48,max(tile.x,tile.y)));
 float mottle=vnoise(p/9.)*.65+vnoise(p/2.3)*.35;vec3 earth=mix(earthA,earthB,smoothstep(.45,.8,mottle))*(1.+(grain(floor(p*2.))-.5)*.08);
 return mix(paving,earth,ground);}
void main(){
 float d=distance(local.xy,eye);if(d>radius)discard;
 vec3 fog=vec3(.90,.85,.77);
 vec3 sun=normalize(vec3(-.65,-.35,.48));
 vec3 view=normalize(vec3(eye,1.65)-local);
 vec3 color;
 // kind 0: full-detail buildings; kind 3: far-field silhouettes (same light, no façade); 1 ground; 2 roads.
 if(kind<.5||(kind>2.5&&kind<3.5)){
  vec3 n=normalize(norm);
  // Façade detail fades out across the LOD band so near and far buildings share one surface at the boundary.
  float detail=kind>2.5?0.:1.-smoothstep(fade.x,fade.y,d);
  float light=max(dot(n,sun),0.);
  // Neutral stone: warmth comes from incident sunlight, not a brown base pigment.
  vec3 illumination=vec3(.65,.69,.75)+vec3(.38,.31,.20)*light;
  // Style codes below 32: the low three bits are the style kind, 8 marks a street-facing shopfront edge, 16 a home's
  // street-facing door edge. From 32 (structures.js): 7 bridge deck, 8 concrete, 9 stone, 10 slate, 11 dome, 12 metal
  // roof, 13 roof tile, 14 tank metal, 15 timber, 16 plain masonry (coursed, no windows), 17 terracotta roof tile, 18 painted ironwork (lattice).
  float type=buildingStyle.x>31.5?buildingStyle.x-25.:mod(buildingStyle.x,8.);
  float flag=buildingStyle.x>31.5?0.:floor(buildingStyle.x/8.+.001);
  vec3 albedo=vec3(.83,.84,.85);
  // Building variety (v0.1.44): three stable pseudo-random numbers from the building's variant pick its wall tone,
  // roof colour, window rhythm and trim. Illustrative, like the windows; variant 0 keeps the single neutral stone.
  float vid=floor(variant+.5),varied=step(.5,vid),r1=fract(vid*.6180339),r2=fract(vid*.3819660+.25),r3=fract(vid*.7548777+.5);
  bool roofFace=abs(n.z)>=.5;
  if(varied>.5&&type<6.5){
   vec3 brick=vec3(.66,.42,.34),buff=vec3(.78,.68,.55),cream=vec3(.88,.84,.74),white=vec3(.90,.89,.86),grey=vec3(.72,.73,.74);
   // Unknown buildings stay neutral: a few greys and off-whites, no claim about material or use.
   if(type<.5)albedo=pick5(r1,vec3(.83,.84,.85),vec3(.77,.76,.73),vec3(.86,.84,.80),vec3(.71,.73,.75),vec3(.80,.78,.75));
   else if(type<1.5)albedo=r1<.5?pick5(r1*2.,white,cream,vec3(.86,.80,.60),vec3(.68,.75,.66),vec3(.62,.70,.78)):pick5(r1*2.-1.,grey,brick,vec3(.76,.66,.54),vec3(.84,.86,.88),vec3(.78,.62,.52));
   else if(type<2.5)albedo=pick5(r1,buff,brick,grey,cream,vec3(.80,.63,.53));
   else if(type<3.5)albedo=pick5(r1,brick,cream,vec3(.50,.64,.63),vec3(.80,.69,.43),white);
   else if(type<4.5)albedo=pick5(r1,vec3(.81,.81,.80),vec3(.82,.76,.66),vec3(.46,.43,.40),vec3(.62,.68,.74),white);
   else if(type<5.5)albedo=pick5(r1,vec3(.73,.75,.76),vec3(.80,.76,.66),vec3(.66,.74,.68),vec3(.64,.72,.78),vec3(.64,.48,.40));
   else albedo=pick5(r1,vec3(.84,.80,.72),brick,vec3(.80,.70,.56),vec3(.71,.71,.72),cream);
   // Roofs do not take the wall paint: shingle or tile colours on homes, a membrane grey on everything else.
   if(roofFace)albedo=type>.5&&type<1.5?pick5(r2,vec3(.30,.30,.32),vec3(.40,.31,.26),vec3(.60,.38,.29),vec3(.36,.40,.46),vec3(.46,.46,.45)):mix(vec3(.58,.58,.57),vec3(.72,.71,.69),r2);
   // What a house looks like depends on where it is (home-style.js; homeLook 0-6). 0 keeps the clapboard and shingle
   // above; the rest swap the wall and roof palettes.
   if(homeLook>.5&&type>.5&&type<1.5){
    float w=r1,q=r2;
    if(homeLook<1.5)albedo=roofFace?pick5(q,vec3(.66,.68,.70),vec3(.56,.36,.27),vec3(.62,.25,.21),vec3(.26,.43,.34),vec3(.28,.41,.57)):(w<.5?pick5(w*2.,vec3(.75,.74,.71),vec3(.90,.89,.86),vec3(.90,.84,.62),vec3(.70,.82,.72),vec3(.67,.79,.87)):pick5(w*2.-1.,vec3(.88,.72,.62),vec3(.82,.82,.80),vec3(.86,.78,.68),vec3(.92,.90,.82),vec3(.64,.66,.66)));
    else if(homeLook<2.5)albedo=roofFace?pick5(q,vec3(.80,.74,.62),vec3(.84,.80,.72),vec3(.74,.64,.50),vec3(.78,.70,.58),vec3(.86,.82,.74)):pick5(w,vec3(.82,.72,.56),vec3(.90,.88,.82),vec3(.80,.62,.42),vec3(.72,.56,.43),vec3(.88,.80,.66));
    else if(homeLook<3.5)albedo=roofFace?pick5(q,vec3(.70,.38,.26),vec3(.62,.33,.24),vec3(.74,.45,.30),vec3(.66,.36,.28),vec3(.58,.32,.25)):pick5(w,vec3(.93,.91,.86),vec3(.90,.84,.70),vec3(.86,.70,.45),vec3(.88,.72,.62),vec3(.92,.86,.62));
    else if(homeLook<4.5)albedo=roofFace?pick5(q,vec3(.30,.32,.36),vec3(.60,.31,.24),vec3(.42,.30,.25),vec3(.25,.25,.27),vec3(.70,.42,.27)):pick5(w,vec3(.62,.36,.29),vec3(.78,.68,.50),vec3(.90,.89,.85),vec3(.74,.73,.70),vec3(.52,.38,.31));
    else if(homeLook<5.5)albedo=roofFace?pick5(q,vec3(.26,.27,.30),vec3(.30,.36,.46),vec3(.18,.18,.20),vec3(.40,.30,.26),vec3(.22,.34,.30)):pick5(w,vec3(.90,.90,.88),vec3(.78,.78,.77),vec3(.84,.80,.70),vec3(.72,.64,.55),vec3(.88,.86,.80));
    else albedo=roofFace?pick5(q,vec3(.20,.20,.22),vec3(.42,.22,.20),vec3(.38,.38,.40),vec3(.26,.28,.30),vec3(.30,.24,.22)):pick5(w,vec3(.55,.20,.16),vec3(.88,.74,.38),vec3(.92,.91,.88),vec3(.45,.55,.62),vec3(.40,.50,.40));
   }
  }
  if(type>6.5)albedo=type<7.5?(n.z>.6?vec3(.33,.33,.31):vec3(.62,.61,.58)):type<8.5?vec3(.70,.69,.65):type<9.5?vec3(.80,.74,.63):type<10.5?vec3(.34,.37,.42):type<11.5?vec3(.70,.75,.74):type<12.5?vec3(.70,.72,.73):type<13.5?vec3(.30,.27,.26):type<14.5?vec3(.82,.82,.80):type<15.5?vec3(.52,.36,.26):type<16.5?vec3(.84,.78,.67):type<17.5?vec3(.68,.36,.25):vec3(.42,.38,.30);
  color=albedo*illumination;
  float stoneHighlight=pow(max(dot(n,normalize(sun+view)),0.),20.)*light;
  color+=vec3(.16,.14,.10)*stoneHighlight;
  color*=mix(.72,1.,smoothstep(0.,5.,local.z));
  // Homes get a darker roof (flat or gabled) so the roofline reads against pale walls.
  if(roofFace&&type>.5&&type<1.5&&varied<.5)color*=vec3(.60,.55,.52);
  // Corrugations on a tropical home's sheet roof.
  if(homeLook>.5&&homeLook<1.5&&roofFace&&type>.5&&type<1.5)color*=1.-.11*step(.5,fract((local.x+local.y)/.45))*detail;
  if(type<6.5&&abs(n.z)<.5&&detail>0.){
   float floorH=max(2.4,buildingStyle.y*.1);
   float bay=type<.5?4.8:type<1.5?3.8:type<2.5?3.2:type<3.5?4.2:type<4.5?2.8:type<5.5?6.:4.5;
   // Bay width varies ±20 % per building and the windows widen or narrow with it.
   bay*=mix(1.,mix(.84,1.22,r2),varied);
   vec2 cell=fract(facade/vec2(bay,floorH));
   cell.x=(cell.x-.5)/(1.+(r3-.5)*.24*varied)+.5;
   // Brick and terracotta walls show their courses; some buildings stand on a darker plinth.
   color*=1.-.07*step(.82,fract(local.z/.24))*detail*varied*step(.2,albedo.r-albedo.b)*step(albedo.r,.82);
   color*=1.-.13*step(local.z,.8)*step(.5,r2)*varied*detail*step(1.5,type+step(type,.5)*2.);
   float window=step(.19,cell.x)*step(cell.x,.73)*step(.22,cell.y)*step(cell.y,.79)*step(1.,local.z);
   // Residential windows have more solid wall; offices alone get broad repeated glazing.
   if(type<.5)window*=step(.38,cell.y);
   else if(type<1.5)window=step(.32,cell.x)*step(cell.x,.62)*step(.34,cell.y)*step(cell.y,.74)*step(.7,local.z);
   else if(type<2.5)window=step(.30,cell.x)*step(cell.x,.66)*step(.30,cell.y)*step(cell.y,.75)*step(.7,local.z);
   else if(type>4.5&&type<5.5)window=0.;
   else if(type>5.5)window=step(.37,cell.x)*step(cell.x,.63)*step(.18,cell.y)*step(cell.y,.84)*step(.9,local.z);
   float frame=step(.15,cell.x)*step(cell.x,.77)*step(.18,cell.y)*step(cell.y,.83)*step(1.,local.z);
   // Offices: a third are curtain wall (glass almost edge to edge), a third ribbon windows, the rest punched openings.
   if(varied>.5&&type>3.5&&type<4.5){
    if(r3<.3){window=step(.05,cell.x)*step(cell.x,.95)*step(.08,cell.y)*step(cell.y,.92)*step(1.,local.z);frame=window;}
    else if(r3>.7){window=step(.30,cell.y)*step(cell.y,.72)*step(1.,local.z);frame=step(.26,cell.y)*step(cell.y,.76)*step(1.,local.z);}
   }
   frame=type>3.5&&type<4.5?frame:window;
   if(type>4.5&&type<5.5)color*=mix(1.,.92+.08*smoothstep(.02,.08,fract(facade.x/1.6)),detail);
   // Home walls: faint horizontal siding lines; a front door in the first bay of the street-facing edge replaces its window.
   float door=0.;
   if(type>.5&&type<1.5){
    color*=1.-.05*step(.5,fract(local.z/.3))*detail*(homeLook<.5||homeLook>5.5?1.:0.);
    if(flag>1.5){door=step(.32,cell.x)*step(cell.x,.62)*step(facade.x,bay)*step(local.z,2.1);window*=1.-door;frame*=1.-door;}
   }
   window*=detail;frame*=detail;door*=detail;
   color=mix(color,vec3(.92,.93,.94)*illumination,frame);
   color=mix(color,(varied>.5?pick5(r3,vec3(.30,.22,.16),vec3(.50,.17,.14),vec3(.16,.22,.36),vec3(.18,.32,.24),vec3(.20,.20,.22)):vec3(.30,.22,.16))*illumination,door);
   // An analytic sky/ground environment creates angle-dependent glass, not scene reflections.
   vec3 reflected=reflect(-view,n);
   float sky=smoothstep(-.12,.65,reflected.z);
   vec3 glass=mix(vec3(.18,.24,.27),vec3(.59,.72,.78),sky);
   float fresnel=1.-max(dot(n,view),0.);fresnel*=fresnel;
   glass=mix(glass,vec3(.94,.88,.74),.16*fresnel*light);
   float glint=pow(max(dot(reflected,sun),0.),24.);
   glass+=vec3(.85,.70,.45)*glint;
   // Recessed top edge gives each pane depth without geometry or shadow sampling.
   glass*=mix(.76,1.,smoothstep(.22,.34,cell.y));
   if(varied>.5&&type>3.5&&type<4.5)glass*=mix(vec3(1.),r2<.33?vec3(.80,.95,1.05):r2<.66?vec3(.85,1.02,.92):vec3(1.05,.92,.78),.6);
   if(type>1.5&&type<2.5)glass=mix(glass,vec3(.49,.52,.51),.30);
   // Home panes: no sky tint or glint; a flat dark pane reads domestic rather than curtain-wall.
   else if(type>0.5&&type<1.5)glass=mix(glass,vec3(.34,.37,.36),.75);
   // Tagged retail/mixed use gets a ground-floor display and a shallow painted fascia.
   if(flag>.5&&flag<1.5&&local.z<floorH){
    window=step(.12,cell.x)*step(cell.x,.87)*step(.18,local.z)*step(local.z,floorH*.77)*detail;
    float fascia=step(floorH*.79,local.z)*step(local.z,floorH*.94);
    color=mix(color,(varied>.5?pick5(r2,vec3(.22,.34,.35),vec3(.48,.17,.15),vec3(.15,.21,.37),vec3(.17,.31,.21),vec3(.16,.16,.17)):vec3(.22,.34,.35))*illumination,fascia*detail);
   }
   color=mix(color,glass,window);
   color*=1.-.12*step(.96,cell.y)*detail;
  }else if(type>6.5&&detail>0.){
   // Deck asphalt grain; concrete formwork joints every 3 m; slate and tile courses; metal roof ribs; tank seams.
   if(type<7.5&&n.z>.6){color*=1.+(grain(floor(local.xy*14.))-.5)*.06*detail;
    // A deck at least 10 m wide keeps its road's double yellow centre line (style y is the deck width × 10).
    float width=buildingStyle.y*.1,a=abs(facade.y*width*.5),aa=max(fwidth(facade.y*width*.5),1e-4);
    if(width>9.5)color=mix(color,vec3(.80,.66,.25)*illumination*.8,smoothstep(.08-aa,.08+aa,a)*(1.-smoothstep(.2-aa,.2+aa,a))*.85*detail);}
   else if(type<8.5&&abs(n.z)<.5)color*=1.-.10*step(.96,fract(facade.x/3.))*detail;
   else if(type<9.5&&abs(n.z)<.5){
    // Coursed stone and one tall lancet window per 4 m bay (2.2–8 m up, repeating every 12 m up a tower), its
    // pointed head two arcs meeting at the top.
    color*=1.-.05*step(.92,fract(local.z/.6))*detail;
    float x=abs(fract(facade.x/4.)-.5)*4.,z=mod(local.z,12.),w=.45,top=8.,spring=top-w*1.6;
    float arch=z<spring?1.:step(x,w*sqrt(max(0.,1.-pow((z-spring)/(top-spring),2.)))*(1.-.35*(z-spring)/(top-spring)));
    float lancet=step(x,w)*arch*step(2.2,z)*step(z,top)*step(1.,local.z);
    color=mix(color,mix(vec3(.13,.15,.22),vec3(.36,.29,.20),.35*grain(floor(local.xy*3.)))*illumination*.85,lancet*detail);
   }
   else if((type>9.5&&type<10.5)||(type>12.5&&type<13.5)||(type>16.5&&type<17.5))color*=1.-.12*step(.75,fract(local.z/(type<10.5?.35:.3)))*detail;
   else if(type>11.5&&type<12.5)color*=1.-.08*step(.8,fract((local.x+local.y)/.7))*detail;
   else if(type>13.5&&type<14.5&&abs(n.z)<.5)color*=1.-.08*step(.9,fract(facade.x/1.2))*detail;
   // Timber: dark posts every 2.2 m, a tie beam at 2.6 m, and shaded lattice panels between.
   else if(type>15.5&&type<16.5&&abs(n.z)<.5)color*=1.-.05*step(.92,fract(local.z/.45))*detail;
   // Ironwork: crossed diagonal braces and a girder line every 6 m.
   else if(type>17.5&&abs(n.z)<.5)color*=1.-.22*max(max(step(.82,fract((facade.x+local.z)/2.4)),step(.82,fract((facade.x-local.z)/2.4))),step(.93,fract(local.z/6.)))*detail;
   else if(type>14.5&&type<15.5&&abs(n.z)<.5){float post=step(.86,fract(facade.x/2.2)),beam=step(2.45,local.z)*step(local.z,2.75);
    color=mix(color*(.82+.1*step(.5,fract(local.z/.5))),vec3(.24,.16,.12)*illumination,max(post,beam)*detail);}
  }
 }else if(kind<1.5){
   color=bareGround(local.xy);
 }else if(kind>3.5){
   // Trees: trunk darker at the base; crown lit, darker underneath (self-shadow), lighter at the top, tinted per
   // instance and broken up by a 0.4 m leaf-clump grain. Palms are yellower, conifers bluer and darker.
   vec3 n=normalize(norm);float light=max(dot(n,sun),0.);float h=fract(sin(dot(facade,vec2(12.9898,78.233)))*43758.5453);
   if(buildingStyle.x<1.5)color=mix(vec3(.24,.19,.15),vec3(.42,.34,.26),smoothstep(0.,.35,height))*(.72+.4*light)*(buildingStyle.y>1.5?1.25:1.);
   else{
    vec3 leaf=buildingStyle.y>1.5?mix(vec3(.36,.44,.20),vec3(.46,.50,.24),h):buildingStyle.y>.5?mix(vec3(.16,.28,.18),vec3(.22,.34,.21),h):mix(vec3(.23,.35,.17),vec3(.37,.46,.22),h);
    // Clump value comes from the vertex-shader fBm (interpolated, so no per-pixel noise cost or shimmer).
    float f=clamp(clump,0.,1.),near=1.-smoothstep(60.,120.,d);
    // Wrapped diffuse and a sky-bounce fill keep the underside a shaded green, not a near-black band.
    float wrap=clamp((dot(n,sun)+.4)/1.4,0.,1.),under=smoothstep(-.9,.5,n.z);
    color=leaf*leafTint*(.60+.52*wrap)*mix(.88,1.05,under);
    color+=vec3(.035,.05,.06)*(1.-under);
    color*=mix(1.,.78+.44*f,near);
    color+=vec3(.08,.07,.03)*pow(wrap,4.)*under*(.6+.4*f);
   }
 }else{
   // Style x: 0 two-way road, 7 one-way road, 8 road of unknown direction, 6 footway, 9 curb, 1 grass, 2 wood, 3 water, 4 parking, 5 plaza,
   // 10 wetland, 11 farmland, 12 sand/bare ground, 13 scrub. Style y: road width × 10.
   float surf=buildingStyle.x,width=buildingStyle.y*.1;
   float grazing=1.-max(view.z,0.);grazing*=grazing;
   float footprint=max(fwidth(local.x*14.),fwidth(local.y*14.));
   float detail=(1.-smoothstep(8.,38.,d))*(1.-smoothstep(.35,1.,footprint));
   if(surf<.5||(surf>5.5&&surf<9.5)||(surf>3.5&&surf<4.5)){
    color=(surf>5.5&&surf<6.5)||surf>8.5?vec3(.60,.58,.54):surf>3.5?vec3(.34,.34,.32):vec3(.29,.29,.27);
    color+=vec3(.14,.105,.055)*grazing;
    color+=(grain(floor(local.xy*14.))-.5)*.035*detail;
    // Painted markings from the quad's (along, across) coordinates, only on roads at least 10 m wide and faded out by
    // 90 m so they never shimmer. Two-way (0): double yellow centre. One-way (7): dashed white lane divider. Roads whose
    // direction is unknown (8, older cached road packages) and one-lane one-ways stay plain. No edge lines: overlapping
    // OSM ways at junctions would paint them across the carriageway. No geometry is added.
    if(width>9.5&&(surf<.5||(surf>6.5&&surf<7.5))){
     float across=facade.y*width*.5,paint=1.-smoothstep(40.,90.,d);
     // Antialiased with the screen-space footprint; lines thinner than a pixel fade instead of shimmering.
     float a=abs(across),aa=max(fwidth(across),1e-4),thin=clamp(.12/aa,0.,1.);
     if(surf<.5){float centre=smoothstep(.08-aa,.08+aa,a)*(1.-smoothstep(.2-aa,.2+aa,a));color=mix(color,vec3(.80,.66,.25),centre*paint*thin*.85);}
     else{float fa=max(fwidth(facade.x/9.),1e-4),dash=smoothstep(0.,fa,fract(facade.x/9.))*(1.-smoothstep(.33-fa,.33+fa,fract(facade.x/9.)));float lane=1.-smoothstep(.07-aa,.07+aa,a);color=mix(color,vec3(.86,.86,.82),lane*dash*paint*thin*.75);}
    }
    // Surface parking: illustrative stalls in the lot's own frame — two 5.5 m rows of 2.6 m bays either side of a
    // 7 m aisle (an 18 m module), 12 cm faded-white lines, a darker oil band mid-bay, gone by 70 m. No geometry.
    if(surf>3.5&&surf<4.5){
     float m=mod(facade.y,18.),row=step(m,5.5)+step(12.5,m),paint=(1.-smoothstep(35.,70.,d));
     float aa=max(fwidth(facade.x),1e-3),bay=abs(fract(facade.x/2.6+.5)-.5)*2.6;
     float stall=row*(1.-smoothstep(.06-aa,.06+aa,bay));
     float endl=(1.-smoothstep(.06-aa,.06+aa,abs(m-5.5)))+(1.-smoothstep(.06-aa,.06+aa,abs(m-12.5)));
     float thin=clamp(.1/aa,0.,1.);
     float depth=m<9.?m/5.5:(18.-m)/5.5;
     color*=1.-.07*row*smoothstep(.25,.55,depth)*(1.-smoothstep(.55,.9,depth))*step(.4,bay);
     color=mix(color,vec3(.78,.78,.74),clamp(stall+endl,0.,1.)*paint*thin*.8);
    }
    if(surf>5.5&&surf<6.5){float f=fract(facade.x/1.5),fw=max(fwidth(facade.x/1.5),1e-4);color*=1.-.10*smoothstep(.94-fw,.94+fw,f)*(1.-smoothstep(.3,.9,fw*8.));}
   }else if(surf<1.5){color=vec3(.41,.50,.28)*(1.+(grain(floor(local.xy*2.))-.5)*.14);}
   else if(surf<2.5){color=vec3(.29,.38,.22)*leafTint*(1.+(grain(floor(local.xy*1.5))-.5)*.2);}
   else if(surf<3.5){vec3 reflected=reflect(-view,vec3(0,0,1));color=mix(vec3(.19,.30,.34),vec3(.58,.70,.76),smoothstep(-.1,.5,reflected.z)*.55+grazing*.35);color+=vec3(.85,.70,.45)*pow(max(dot(reflected,sun),0.),40.);}
   else if(surf<5.5){color=vec3(.70,.65,.56);vec2 tile=abs(fract(local.xy/1.2)-.5);color*=1.-.08*step(.46,max(tile.x,tile.y));}
   // Wetland: reedy olive with soft standing-water pools that catch the sky.
   else if(surf<10.5){float pool=smoothstep(.58,.66,vnoise(local.xy/6.)*.7+vnoise(local.xy/1.7)*.3);vec3 reflected=reflect(-view,vec3(0,0,1));
    vec3 water=mix(vec3(.20,.29,.29),vec3(.55,.66,.70),smoothstep(-.1,.5,reflected.z)*.5+grazing*.3);
    color=mix(vec3(.34,.42,.25)*(1.+(grain(floor(local.xy*3.))-.5)*.18),water,pool*.85);}
   // Farmland: crop rows along the field's longest edge (uv frame from buildSurfaces), fading out by 80 m.
   else if(surf<11.5){float row=abs(fract(facade.y/1.6)-.5)*2.,rows=(1.-smoothstep(25.,80.,d))*(1.-smoothstep(.35,1.,fwidth(facade.y)*2.));
    color=mix(vec3(.50,.54,.29),vec3(.58,.55,.33),vnoise(local.xy/14.))*(1.-.16*smoothstep(.55,.95,row)*rows);}
   else if(surf<12.5){color=mix(vec3(.73,.66,.52),earthB,.5)*(1.+(vnoise(local.xy/3.)-.5)*.14+(grain(floor(local.xy*4.))-.5)*.06);}
   else{color=mix(vec3(.30,.37,.22),vec3(.40,.43,.26),vnoise(local.xy/2.5))*leafTint*(1.+(grain(floor(local.xy*2.))-.5)*.16);}
   // Roads end at their own 180 m reach; blend them into the ground before it so no edge shows in the wider fog.
   color=mix(color,bareGround(local.xy),smoothstep(radius*.72,radius,d));
 }
 // Ground, land cover and roads take the light of the slope they lie on (terrain.js); level ground is unchanged.
 if(kind>.5&&kind<2.5)color=terrainTint(color,tShade);
 float haze=smoothstep(fogRadius*.35,fogRadius*.98,d);
 gl_FragColor=vec4(mix(color,fog,haze*.94),1.);
}`;
export function createWorldLayer(player, metrics, onChevronAnchor=null) {
  let focusOf=null;
  let renderer, scene, camera, building, far, ground, roads, surfaces, trees, shadows, map, chevron, wayfinding, bridges=[], lastRoads=null, lastSurfaces=null, draped=false;
  const anchor=new THREE.Vector4();
  const eye=new THREE.Vector2(), projection=new THREE.Matrix4(), localMatrix=new THREE.Matrix4();
  // Local metres → Mercator. Re-anchoring a GPS area moves the origin; geometry arrives already relative to it.
  function setOrigin(origin){const mc=maplibregl.MercatorCoordinate.fromLngLat(origin), s=mc.meterInMercatorCoordinateUnits();localMatrix.makeTranslation(mc.x,mc.y,0).scale(new THREE.Vector3(s,-s,s));map?.triggerRepaint();}
  setOrigin(ORIGIN);
  // Buildings, silhouettes and ground are cut off at the far LOD radius; roads keep 180 m. One fog curve spans all of them.
  const fade=new THREE.Vector2(...LOD.fade);
  // Shared uniforms from the area context (context.js): 0 city paving … 1 countryside earth, and the climate's earth
  // tones and foliage tint (climate.js).
  const homeLook={value:0},groundTone={value:0},earthA={value:new THREE.Vector3(.40,.47,.26)},earthB={value:new THREE.Vector3(.52,.46,.31)},leafTint={value:new THREE.Vector3(1,1,1)};
  // The lie of the land (v0.1.101): its uniforms are shared by every material below, so one set moves the whole scene.
  const terrain=createTerrain({eye,earthA,earthB,cover:LOD.far*.9});
  // Materials: 0 buildings, 1 ground, 2 roads (180 m), 3 silhouettes, 4 surfaces (road shader, far radius), 5 trees.
  const materials=[0,1,2,3,2,4].map((kind,i)=>new THREE.ShaderMaterial({vertexShader:kind===4?treeVertexShader:vertexShader,fragmentShader,uniforms:{eye:{value:eye},radius:{value:i===2?LIMITS.radius:i===5?TREES.radius:LOD.far},fogRadius:{value:LOD.far},fade:{value:fade},kind:{value:kind},ground:groundTone,earthA,earthB,leafTint,homeLook,...terrain.uniforms},side:kind===4?THREE.FrontSide:THREE.DoubleSide,defaultAttributeValues:{style:[0,32],shape:[0],tone:[0],anchor:[0,0]}}));
  // Flat layers (ground, surfaces, roads) are drawn first, in order, without depth: painter's order replaces the
  // millimetre z offsets that flickered at distance. Buildings, trees and the chevron then depth-test normally over them.
  for(const i of [1,2,4]){materials[i].depthTest=false;materials[i].depthWrite=false;}
  const shadowMaterial=new THREE.ShaderMaterial({vertexShader:shadowVertexShader,fragmentShader:shadowFragmentShader,uniforms:{eye:{value:eye},radius:{value:TREES.radius},...terrain.uniforms},transparent:true,depthWrite:false});
  function geometry(data){const g=new THREE.BufferGeometry();for(const [key,size] of [['position',3],['normal',3],['uv',2]])g.setAttribute(key,new THREE.BufferAttribute(data[key],size));g.setAttribute('style',new THREE.BufferAttribute(data.style||new Uint8Array(data.position.length/3*2),2));if(data.tone)g.setAttribute('tone',new THREE.BufferAttribute(data.tone,1));if(data.anchor)g.setAttribute('anchor',new THREE.BufferAttribute(data.anchor,2));return g;}
  const layer={id:'osm-world',type:'custom',renderingMode:'3d',setOrigin,
    onAdd(m,gl){
      map=m;scene=new THREE.Scene();camera=new THREE.Camera();
      renderer=new THREE.WebGLRenderer({canvas:m.getCanvas(),context:gl});renderer.autoClear=false;renderer.info.autoReset=false;   // two passes a frame (the land, then the scene): counted together
      ground=new THREE.Mesh(new THREE.PlaneGeometry(1200,1200,128,128),materials[1]);ground.position.z=-.04;ground.frustumCulled=false;ground.renderOrder=-3;scene.add(ground);
      chevron=createChevron(player);scene.add(chevron.group);metrics.chevron=chevron.diagnostics();
      wayfinding=createWayfinding(scene,()=>map?.triggerRepaint(),eye,terrain.uniforms);
    },
    setBuildings(data){
      if(building){scene.remove(building);building.geometry.dispose();metrics.disposedBuffers=(metrics.disposedBuffers||0)+1;}
      building=new THREE.Mesh(geometry(data),materials[0]);building.frustumCulled=false;scene.add(building);
      metrics.vertices=data.position.length/3;metrics.buildings=data.count;metrics.simplified=data.simplified;metrics.omitted=data.omitted;
      metrics.geometryBytes=data.position.byteLength+data.normal.byteLength+data.uv.byteLength+(data.style?.byteLength||0)+(data.anchor?.byteLength||0);
      if(data.far){
        if(far){scene.remove(far);far.geometry.dispose();metrics.disposedBuffers=(metrics.disposedBuffers||0)+1;}
        far=new THREE.Mesh(geometry(data.far),materials[3]);far.frustumCulled=false;scene.add(far);
        metrics.impostors=data.far.count;metrics.impostorVertices=data.far.position.length/3;
        metrics.geometryBytes+=data.far.position.byteLength+data.far.normal.byteLength+data.far.uv.byteLength+data.far.style.byteLength;
      }
      map.triggerRepaint();
    },
    setBeacons(list){wayfinding?.setBeacons(list);},
    setSigns(list){wayfinding?.setSigns(list);},
    // Sign names on screen: centre and cap height in CSS pixels of each blade, null when behind the eye.
    wayfindingState(){const s=wayfinding?.diagnostics();if(!s||!camera||!map)return s||null;const canvas=map.getCanvas();
      const at=(x,y,z)=>{const v=new THREE.Vector4(x,y,z+terrain.zAt(x,y),1).applyMatrix4(camera.projectionMatrix);return v.w>0?[(v.x/v.w+1)*canvas.clientWidth/2,(1-v.y/v.w)*canvas.clientHeight/2]:null;};
      s.screen=s.posts.map(p=>p.heights.map(z=>{const c=at(p.x,p.y,z),top=at(p.x,p.y,z+p.text/2),bottom=at(p.x,p.y,z-p.text/2);return c&&top&&bottom?{x:c[0],y:c[1],px:Math.abs(bottom[1]-top[1])}:null;}));return s;},
    setGround(value,biome,look=0){homeLook.value=look;groundTone.value=Math.max(0,Math.min(1,Number(value)||0));
      if(biome){earthA.value.fromArray(biome.earth[0]);earthB.value.fromArray(biome.earth[1]);leafTint.value.fromArray(biome.leaf);}
      map?.triggerRepaint();},groundTone(){return groundTone.value;},
    // Raised bridge decks (structures.js) draw their own road; the flat strip along one is left out so it does not
    // show on the water or road below. Roads crossing under a deck are kept.
    setBridges(list){bridges=list||[];if(lastRoads)layer.setRoads(lastRoads);},
    setRoads(data){
      lastRoads=data;
      if(roads){scene.remove(roads);roads.geometry.dispose();metrics.disposedBuffers=(metrics.disposedBuffers||0)+1;}
      // uv = (metres along the road, −1…1 across) and style = (surface, width × 10) let the shader paint markings.
      const p=[],uv=[],st=[];
      // Footways, then service roads, then carriageways: later triangles paint over earlier ones.
      for(const road of [...data].sort((a,b)=>a.width-b.width)){let along=0;for(let i=1;i<road.points.length;i++){
        const a=road.points[i-1],b=road.points[i],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);if(len<.01)continue;
        if(p.length/3+6>18000)break;
        const x=-dy/len*road.width/2,y=dx/len*road.width/2,surf=road.width<=2?6:road.oneway===undefined?8:road.oneway?(road.lanes===1?8:7):0,w=Math.min(255,Math.round(road.width*10));
        const near=bridges.length&&bridges.some(q=>Math.max(a[0],b[0])>=q.bounds[0]&&Math.min(a[0],b[0])<=q.bounds[2]&&Math.max(a[1],b[1])>=q.bounds[1]&&Math.min(a[1],b[1])<=q.bounds[3]),parts=Math.max(near?Math.ceil(len/6):1,Math.ceil(len/TERRAIN.drape));   // v0.1.101: no piece longer than 30 m, so a road follows the land
        for(let k=0;k<parts;k++){
          const t0=k/parts,t1=(k+1)/parts,A=[a[0]+dx*t0,a[1]+dy*t0],B=[a[0]+dx*t1,a[1]+dy*t1];
          if(near&&underDeck(bridges,(A[0]+B[0])/2,(A[1]+B[1])/2,dx,dy))continue;
          const v=[[A[0]+x,A[1]+y,0],[A[0]-x,A[1]-y,0],[B[0]-x,B[1]-y,0],[B[0]+x,B[1]+y,0]],t=[[along+len*t0,1],[along+len*t0,-1],[along+len*t1,-1],[along+len*t1,1]];
          for(const j of [0,1,2,0,2,3]){p.push(...v[j]);uv.push(...t[j]);st.push(surf,w);}
        }
        along+=len;
      }}
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(p.length),3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setAttribute('style',new THREE.BufferAttribute(new Uint8Array(st),2));
      roads=new THREE.Mesh(g,materials[2]);roads.frustumCulled=false;roads.renderOrder=-1;scene.add(roads);metrics.roadVertices=p.length/3;
    },
    setSurfaces(data){
      // v0.1.101: where the land's heights are known, large flat pieces are cut small enough to follow it (terrain-data.js).
      lastSurfaces=data;draped=!!terrain.levels().near;if(draped)data=drape(data);
      if(surfaces){scene.remove(surfaces);surfaces.geometry.dispose();metrics.disposedBuffers=(metrics.disposedBuffers||0)+1;}
      surfaces=new THREE.Mesh(geometry(data),materials[4]);surfaces.frustumCulled=false;surfaces.renderOrder=-2;scene.add(surfaces);metrics.surfaceVertices=data.position.length/3;metrics.surfaces=data.count;map?.triggerRepaint();
    },
    // `packed` is [x, y, height, crown radius] × n. The instance buffer is allocated once at TREES.max and reused.
    setTrees(packed){
      if(!trees){
        const model=treeModel();model.setAttribute('shape',new THREE.InstancedBufferAttribute(new Float32Array(TREES.max),1));
        trees=new THREE.InstancedMesh(model,materials[5],TREES.max);trees.frustumCulled=false;scene.add(trees);
        const disc=new THREE.CircleGeometry(1,8);shadows=new THREE.InstancedMesh(disc,shadowMaterial,TREES.max);shadows.instanceMatrix=trees.instanceMatrix;shadows.frustumCulled=false;shadows.renderOrder=1;scene.add(shadows);
      }
      const m=new THREE.Matrix4(),n=Math.min(TREES.max,packed.length/5),shape=trees.geometry.attributes.shape;
      for(let i=0;i<n;i++){const [x,y,h,r,k]=packed.subarray(i*5,i*5+5);m.makeScale(r,r,h).setPosition(x,y,0);trees.setMatrixAt(i,m);shape.array[i]=k;}
      trees.count=shadows.count=n;trees.instanceMatrix.needsUpdate=true;shape.needsUpdate=true;metrics.trees=n;map?.triggerRepaint();
    },
    setFocus(get){focusOf=get;},
    // THE LIE OF THE LAND (v0.1.101, terrain.js). `setTerrain` takes the grids the feed has; `setAir` is how far the
    // camera is into the air (0 on the street, 1 from the drone) and `setShown` how far the relief has grown in.
    setTerrain(levels){terrain.set(levels);if(lastSurfaces&&draped!==!!levels.near)layer.setSurfaces(lastSurfaces);map?.triggerRepaint();},
    setAir(v){if(v!==terrain.air()){terrain.setAir(v);map?.triggerRepaint();}},setShown(v){if(v!==terrain.shown()){terrain.setShown(v);map?.triggerRepaint();}},
    hasTerrain(){return terrain.has();},
    // Metres the land lifts a point of the scene, as drawn this frame, and its height above sea level (null if unknown).
    groundAt(x,y){terrain.locate(player);return terrain.zAt(x,y);},elevationAt(x,y){return terrain.elevation(x,y);},
    terrainState(){return terrain.diagnostics();},
    render(gl,args){
      // Haze and the draw radius are measured from where the view is centred: you, or the point the drone looks at (v0.1.85).
      const centre=focusOf?.()||player;eye.set(centre.x,centre.y);
      chevron.update();
      projection.fromArray(args.defaultProjectionData.mainMatrix);
      camera.projectionMatrix.copy(projection).multiply(localMatrix);
      const land=terrain.update(player,camera);
      if(onChevronAnchor){
        // The caller picks a world point (the street label's spot); this projects it with the frame's own camera.
        const canvas=map.getCanvas();
        onChevronAnchor((x,y,z)=>{anchor.set(x,y,z+terrain.zAt(x,y),1).applyMatrix4(camera.projectionMatrix);return {x:(anchor.x/anchor.w+1)*canvas.clientWidth/2,y:(1-anchor.y/anchor.w)*canvas.clientHeight/2,visible:anchor.w>0&&Math.abs(anchor.x)<anchor.w&&Math.abs(anchor.y)<anchor.w};});
      }
      renderer.resetState();renderer.info.reset();
      // The country beyond is drawn first, with depth of its own; the depth buffer is then cleared and the scene goes over it.
      if(land){renderer.render(terrain.scene,camera);renderer.clearDepth();}
      // Counted apart: `drawCalls` stays the scene's own (budget 14); the land adds at most two when it is in view.
      metrics.landCalls=renderer.info.render.calls;metrics.landTriangles=renderer.info.render.triangles;renderer.info.reset();
      renderer.render(scene,camera);
      metrics.drawCalls=renderer.info.render.calls;metrics.triangles=renderer.info.render.triangles;metrics.renderedFrames++;
      metrics.chevron.bearing=player.chevronHeading??player.heading;
    },
    onRemove(){for(const object of [building,far,ground,roads,surfaces,trees,shadows])object?.geometry.dispose();chevron?.dispose();wayfinding?.dispose();terrain.dispose();materials.forEach(m=>m.dispose());renderer?.dispose();}
  };return layer;
}
