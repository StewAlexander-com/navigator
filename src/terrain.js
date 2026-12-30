// TERRAIN, DRAWN (v0.1.101). terrain-data.js fetches and checks the heights; this file gives them shape.
//
// Two things are drawn from the same heights:
//  1. THE SCENE ITSELF. Every vertex of the ground, roads, land cover, buildings, trees and signs is lifted by the
//     height of the land under it (`terrainZ`, added to each vertex shader), and the flat layers are lit by its slope
//     (`terrainShade`). On foot the lift is nil near you, so the street is as flat and exact as before; as the
//     camera climbs (the drone, an arrival) the land takes its true shape.
//  2. THE COUNTRY BEYOND, as two shaded meshes drawn before the scene: `near` (4.8 km) and `far` (77 km). They have
//     real depth among themselves (a ridge hides the valley behind it), then the depth buffer is cleared and the
//     scene is drawn over them. From the street this is where hills and mountains on the horizon come from.
// Heights are relative to the ground under you, so you always stand at zero and nothing else in the app moves.
import * as THREE from 'three';
import {TERRAIN, heightAt, reliefAt, risesAbove} from './terrain-data.js';

const f = v => v.toFixed(1), PAD = `smoothstep(${f(TERRAIN.pad[0])},${f(TERRAIN.pad[1])},`;
// TWO CUES, as on a relief map, since true shape alone is hard to read from above. The slope takes the scene's
// afternoon sun (drawn 2.5× steeper for the light only, so gentle country still reads); and ground below you is a
// little darker and cooler, ground above you a little lighter and warmer (the full tint 90 m either way). Level
// ground at your own height is unchanged. `LIGHT` works both out at a point: x the light (1 on the level), y the tint (−1…1).
const SUN = 'normalize(vec3(-.65,-.35,.48))';
const LIGHT = (map, box, cell, ref) => `vec2 uv=(p-${box}.xy)*${box}.z;float e=${cell}*${box}.z;
 float dx=(texture2D(${map},uv+vec2(e,0.)).r-texture2D(${map},uv-vec2(e,0.)).r)/(2.*${cell}),dy=(texture2D(${map},uv+vec2(0.,e)).r-texture2D(${map},uv-vec2(0.,e)).r)/(2.*${cell});
 vec3 n=normalize(vec3(-dx*m*2.5,-dy*m*2.5,1.)),sun=${SUN};return vec3(clamp(.42+.58*dot(n,sun)/sun.z,.5,1.32),clamp((texture2D(${map},uv).r+${ref}-tPad.w)/90.,-1.,1.)*m,length(vec2(dx,dy))*m);`;
const TINT = `vec3 terrainTint(vec3 c,vec2 l){c*=l.x*(1.+.13*l.y);return mix(mix(c,c*vec3(.84,.92,1.07),max(-l.y,0.)*.6),c*vec3(1.05,1.02,.93),max(l.y,0.)*.5);}`;
// For a vertex shader. `terrainZ` is the metres to lift a point at local (x, y); tPad = (your x, your y, air 0…1,
// height under you). `terrainLit` works the two cues out once per vertex (the heights are no finer than the
// vertices are) and hands them to the fragment shader in `tShade`.
export const TERRAIN_VERTEX = `uniform sampler2D tNear;uniform vec4 tNearBox;uniform float tNearRef;uniform float tNearCell;uniform vec4 tPad;varying vec2 tShade;
float terrainZ(vec2 p){if(tNearBox.w<=0.)return 0.;float h=texture2D(tNear,(p-tNearBox.xy)*tNearBox.z).r+tNearRef-tPad.w;
 return h*mix(${PAD}distance(p,tPad.xy)),1.,tPad.z)*tNearBox.w;}
vec3 terrainLit3(vec2 p){if(tNearBox.w<=0.)return vec3(1.,0.,0.);float m=mix(${PAD}distance(p,tPad.xy)),1.,tPad.z)*tNearBox.w;if(m<=.001)return vec3(1.,0.,0.);
 ${LIGHT('tNear', 'tNearBox', 'tNearCell', 'tNearRef')}}
vec2 terrainLit(vec2 p){return terrainLit3(p).xy;}
`;
// For a fragment shader: a colour as the land under it shows it.
export const TERRAIN_FRAGMENT = `varying vec2 tShade;${TINT}
`;

// The country beyond. One shader for both meshes: `tMap` is the mesh's own heights; `tOuter` (the far grid, on the
// near mesh) is blended in toward the edge so the two meet; `tHole` (the near grid's outline, on the far mesh) is
// left undrawn. Depth is written on the mesh's own scale (2 m to 150 km), whatever far plane the map camera has.
const landVertex = `uniform sampler2D tMap;uniform vec4 tBox;uniform float tRef;uniform sampler2D tOuter;uniform vec4 tOuterBox;uniform float tOuterRef;uniform float tBlend;
uniform vec4 tPad;uniform vec2 eye;uniform vec2 tDepth;uniform float tGrow;varying vec2 vP;varying float vH;varying float vM;
void main(){vec2 p=tBox.xy+uv*tBox.w;float h=texture2D(tMap,uv).r+tRef;
 if(tBlend>.5){vec2 q=abs(uv-.5)*2.;float ho=texture2D(tOuter,(p-tOuterBox.xy)*tOuterBox.z).r+tOuterRef;h=mix(h,ho,smoothstep(.84,.97,max(q.x,q.y)));}
 float m=mix(${PAD}distance(p,tPad.xy)),1.,tPad.z)*tGrow,d=distance(p,eye);
 // The earth curves away: 6.8 cm per km², refraction included. It is what hides a far range behind a near one.
 vP=p;vH=h;vM=m;vec4 c=projectionMatrix*modelViewMatrix*vec4(p,(h-tPad.w)*m-d*d*6.8e-8*tGrow,1.);c.z=tDepth.x*c.w+tDepth.y;gl_Position=c;}`;
const landFragment = `precision highp float;uniform sampler2D tMap;uniform vec4 tBox;uniform float tCell;uniform float tRef;uniform vec4 tHole;uniform vec4 tPad;uniform vec2 eye;uniform float tCover;uniform vec3 earthA;uniform vec3 earthB;
varying vec2 vP;varying float vH;varying float vM;
${TINT}
vec3 lit(vec2 p,float m){${LIGHT('tMap', 'tBox', 'tCell', 'tRef')}}
float grain(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(grain(i),grain(i+vec2(1,0)),f.x),mix(grain(i+vec2(0,1)),grain(i+vec2(1,1)),f.x),f.y);}
void main(){float d=distance(vP,eye);
 // Not drawn where the far grid gives way to the near one, nor under the scene, whose own ground covers it.
 if(d<tCover||(vP.x>tHole.x&&vP.x<tHole.z&&vP.y>tHole.y&&vP.y<tHole.w))discard;
 // THE LAND'S COLOUR (v0.1.102) is the scene's own ground colour, so a hill looks like the ground you stand on
 // carried up: the climate's first earth tone, patched with its second as the scene's ground is (in patches
 // hundreds of metres across, not metres), and the second tone, bare ground, wherever it is steep. Until v0.1.102
 // it was an even blend of the two washed with a third of the haze, and lightened for height, which came out a
 // pale yellow against green ground. The height tint is now a third of what the scene itself uses: every hill on
 // the horizon stands above you, so at full strength it only bleached them.
 // Only the first stretch beyond the scene is hazed, as the scene's own edge is, so the two meet without a line;
 // then distance cools and fades it, as air does. Open water (sea level, and level all round) is paler and cooler.
 vec3 fog=vec3(.90,.85,.77),l=lit(vP,vM);float blot=vnoise(vP/420.)*.6+vnoise(vP/95.)*.4;
 vec3 land=mix(earthA,earthB,max(smoothstep(.5,.82,blot),smoothstep(.45,.9,l.z)));
 vec3 c=mix(terrainTint(land,vec2(l.x,l.y*.33)),fog,mix(.93,.06,smoothstep(tCover,tCover*1.7,d)));
 if(abs(vH)<.3){vec2 q=(vP-tBox.xy)*tBox.z;float k=tCell*tBox.z,around=max(max(abs(texture2D(tMap,q+vec2(k,0.)).r+tRef),abs(texture2D(tMap,q-vec2(k,0.)).r+tRef)),max(abs(texture2D(tMap,q+vec2(0.,k)).r+tRef),abs(texture2D(tMap,q-vec2(0.,k)).r+tRef)));
  if(around<.3)c=mix(vec3(.56,.68,.76),fog,.6);}
 c=mix(c,vec3(.64,.71,.79),.72*(1.-exp(-d/11000.)));
 gl_FragColor=vec4(c,1.);}`;

const half = THREE.DataUtils.toHalfFloat;
function textureOf(level) {
  const n = level.n, data = new Uint16Array(n * n); for (let i = 0; i < data.length; i++) data[i] = half(Math.max(-60000, Math.min(60000, level.data[i])));
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.needsUpdate = true; return t;
}
const blank = () => {const t = new THREE.DataTexture(new Uint16Array(1), 1, 1, THREE.RedFormat, THREE.HalfFloatType); t.needsUpdate = true; return t;};

// `cover` is the radius (m) round the view's centre that the scene's own ground is sure to cover.
export function createTerrain({eye, earthA, earthB, cover = 0}) {
  const none = blank(), levels = {near: null, far: null}, textures = {near: none, far: none};
  // Shared with every scene material (renderer.js, wayfinding.js).
  const uniforms = {tNear: {value: none}, tNearBox: {value: new THREE.Vector4(0, 0, 1, 0)}, tNearRef: {value: 0}, tNearCell: {value: 1}, tPad: {value: new THREE.Vector4(0, 0, 0, 0)}};
  const depth = {value: new THREE.Vector2(1, 0)}, grow = {value: 0};
  const material = () => new THREE.ShaderMaterial({vertexShader: landVertex, fragmentShader: landFragment, uniforms: {tMap: {value: none}, tBox: {value: new THREE.Vector4(0, 0, 1, 1)}, tRef: {value: 0}, tCell: {value: 1},
    tOuter: {value: none}, tOuterBox: {value: new THREE.Vector4(0, 0, 1, 1)}, tOuterRef: {value: 0}, tBlend: {value: 0}, tHole: {value: new THREE.Vector4(0, 0, 0, 0)}, tPad: uniforms.tPad, eye: {value: eye}, tDepth: depth, tGrow: grow, tCover: {value: cover}, earthA, earthB}});
  const scene = new THREE.Scene(), mesh = {};
  for (const [kind, segments] of [['far', 160], ['near', 128]]) {const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, segments, segments).translate(.5, .5, 0), material()); m.frustumCulled = false; m.visible = false; scene.add(m); mesh[kind] = m;}
  // PlaneGeometry's uv runs 0…1 from the south-west corner, as the grids do; positions are not used.
  const state = {air: 0, shown: 0, base: 0, px: 0, py: 0, horizon: {near: false, far: false}, checked: null};
  function wire() {
    const {near, far} = levels, un = mesh.near.material.uniforms, uf = mesh.far.material.uniforms;
    if (near) {uniforms.tNear.value = textures.near; uniforms.tNearBox.value.set(near.x0, near.y0, 1 / near.span, state.shown); uniforms.tNearRef.value = near.ref; uniforms.tNearCell.value = near.cell;
      un.tMap.value = textures.near; un.tBox.value.set(near.x0, near.y0, 1 / near.span, near.span); un.tRef.value = near.ref; un.tCell.value = near.cell;}
    else uniforms.tNearBox.value.w = 0;
    if (far) {uf.tMap.value = textures.far; uf.tBox.value.set(far.x0, far.y0, 1 / far.span, far.span); uf.tRef.value = far.ref; uf.tCell.value = far.cell;
      un.tOuter.value = textures.far; un.tOuterBox.value.set(far.x0, far.y0, 1 / far.span, far.span); un.tOuterRef.value = far.ref;}
    un.tBlend.value = near && far ? 1 : 0;
    // The far mesh leaves the near one's place empty, a little inside its edge, where the two have the same heights.
    if (near && far) {const inset = near.span * .02; uf.tHole.value.set(near.x0 + inset, near.y0 + inset, near.x0 + near.span - inset, near.y0 + near.span - inset);} else uf.tHole.value.set(0, 0, 0, 0);
    state.checked = null;
  }
  const one = () => levels.near || levels.far;
  const api = {
    scene, uniforms, levels: () => levels, has: () => !!one(), shown: () => state.shown, air: () => state.air,
    // New grids from the feed. A grid that is the same object as before keeps its texture (it may only have moved).
    set(next) {
      for (const kind of ['near', 'far']) {const level = next[kind] || null; if (level !== levels[kind]) {if (textures[kind] !== none) textures[kind].dispose(); textures[kind] = level ? textureOf(level) : none; levels[kind] = level;}}
      if (!one()) state.shown = 0; wire();
    },
    setAir(v) {state.air = Math.max(0, Math.min(1, v));}, setShown(v) {state.shown = Math.max(0, Math.min(1, v));},
    // Metres a point is lifted, as the shaders lift it. Scene points use the near grid only.
    zAt(x, y) {return levels.near ? reliefAt(levels.near, x, y, state) : 0;},
    // Absolute height of the ground (m above sea level) at a point, from the finer grid that covers it; null if unknown.
    elevation(x, y) {const l = levels.near || levels.far; return l ? heightAt(l, x, y) : null;},
    // Once a frame: where you are, the height under you, and the depth scale for this frame's camera.
    locate(player) {const l = one(); state.px = player.x; state.py = player.y; state.base = l ? heightAt(l, player.x, player.y) : 0;},
    update(player, camera) {
      const l = one(); if (!l) {mesh.near.visible = mesh.far.visible = false; return false;}
      api.locate(player);
      uniforms.tPad.value.set(state.px, state.py, state.air, state.base); uniforms.tNearBox.value.w = levels.near ? state.shown : 0; grow.value = state.shown;
      const e = camera.projectionMatrix.elements, k = Math.hypot(e[3], e[7], e[11]) || 1, n = 2 * k, far = 150000 * k; depth.value.set((far + n) / (far - n), -2 * far * n / (far - n));
      // On foot the country beyond is drawn only where some of it stands above the horizon (looked at again every 40 m).
      const c = state.checked;
      if (!c || Math.hypot(c.x - state.px, c.y - state.py) > 40) {state.checked = {x: state.px, y: state.py}; for (const kind of ['near', 'far']) state.horizon[kind] = risesAbove(levels[kind], state.px, state.py, state.base);}
      const up = state.air > 0 && state.shown > 0;
      mesh.near.visible = !!levels.near && state.shown > 0 && (up || state.horizon.near); mesh.far.visible = !!levels.far && state.shown > 0 && (up || state.horizon.far);
      return mesh.near.visible || mesh.far.visible;
    },
    diagnostics: () => ({air: +state.air.toFixed(3), shown: +state.shown.toFixed(3), base: Math.round(state.base * 10) / 10, drawn: {near: mesh.near.visible, far: mesh.far.visible}}),
    dispose() {for (const kind of ['near', 'far']) {mesh[kind].geometry.dispose(); mesh[kind].material.dispose(); if (textures[kind] !== none) textures[kind].dispose();} none.dispose();}
  };
  return api;
}
