// Bridges and shaped landmark buildings (v0.1.41). Illustrative massing from OSM tags, like the gables and tower
// crowns: a church is a stone nave under a steep slate gable with a west tower and spire, a mosque a block under a
// dome with a minaret, a temple or shrine a deep hipped tile roof, a warehouse a shallow metal gable, a barn a tall
// gable, and a silo or tank a cylinder. Bridges are raised decks with parapets and piers. Nothing here is surveyed.
import {ShapeUtils, Vector2} from 'three';

// Style codes from 32 up are extended surface types; the shader decodes code − 25 as type 7 and above.
export const SURFACE = Object.freeze({deck: 32, concrete: 33, stone: 34, slate: 35, dome: 36, metal: 37, tile: 38, tank: 39, timber: 40, masonry: 41, terracotta: 42, iron: 43});
// Deck height: `clearance` per OSM layer (1–3), reached at `grade` from each end over at most `rampShare` of the
// length, so a 20 m creek bridge stays under a metre high and a 120 m river bridge clears 5.5 m. Decks are split into
// pieces of at most `piece` metres so each lands in the level-of-detail chunk it crosses.
export const BRIDGE = Object.freeze({clearance: 5.5, grade: .1, rampShare: .42, thickness: .9, parapet: 1.05, parapetWidth: .3, pierEvery: 24, pierMin: 2.2, piece: 40, deckStep: 1.2});
export const isBridge = road => !!road?.bridge && road.bridge !== 'no' && !(road.tunnel && road.tunnel !== 'no');

export function bridgeProfile(length, layer = 1) {
  const target = BRIDGE.clearance * Math.min(3, Math.max(1, parseInt(layer) || 1));
  const ramp = Math.min(length * BRIDGE.rampShare, target / BRIDGE.grade), top = ramp * BRIDGE.grade;
  return s => {const e = Math.max(0, Math.min(s, length - s)); if (e >= ramp) return top; const t = e / ramp; return top * t * t * (3 - 2 * t);};
}
// Each bridge road as pieces {bridge: true, points: [[x, y, z, s]…], width, bounds, height}; s is metres along the bridge.
export function bridgePieces(roads) {
  const out = [];
  for (const road of roads || []) {
    if (!isBridge(road) || (road.points || []).length < 2) continue;
    const pts = road.points, along = [0];
    for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const length = along.at(-1);
    if (length < 2) continue;
    const z = bridgeProfile(length, road.layer);
    // Resample so the ramps are smooth and no piece is longer than BRIDGE.piece.
    const samples = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], l = along[i] - along[i - 1], n = Math.max(1, Math.ceil(l / 8));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {const t = k / n, s = along[i - 1] + l * t; samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z(s), s]);}
    }
    let piece = [samples[0]];
    const flush = () => {if (piece.length < 2) return; const xs = piece.map(p => p[0]), ys = piece.map(p => p[1]), h = road.width / 2;
      out.push({bridge: true, points: piece, width: road.width, bounds: [Math.min(...xs) - h, Math.min(...ys) - h, Math.max(...xs) + h, Math.max(...ys) + h], height: Math.max(...piece.map(p => p[2]))});};
    for (const p of samples.slice(1)) {piece.push(p); if (p[3] - piece[0][3] >= BRIDGE.piece) {flush(); piece = [p];}}
    flush();
  }
  return out;
}
// Nearest point of a piece's centre line to (x, y): {d, z, ex, ey} (distance, deck height, segment direction).
function nearestOnPiece(p, x, y) {
  let best = null;
  for (let i = 1; i < p.points.length; i++) {
    const a = p.points[i - 1], b = p.points[i], ex = b[0] - a[0], ey = b[1] - a[1], l = ex * ex + ey * ey;
    if (!l) continue;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / l)), d = Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t);
    if (!best || d < best.d) best = {d, z: a[2] + (b[2] - a[2]) * t, ex, ey};
  }
  return best;
}
const inBounds = (p, x, y) => x >= p.bounds[0] && x <= p.bounds[2] && y >= p.bounds[1] && y <= p.bounds[3];
// Deck heights under (x, y): every deck whose carriageway covers the point.
export function decksAt(pieces, x, y) {
  const zs = [];
  for (const p of pieces || []) {if (!inBounds(p, x, y)) continue; const n = nearestOnPiece(p, x, y); if (n && n.d <= p.width / 2 + .25) zs.push(n.z);}
  return zs;
}
// Height to stand at: the deck closest to where you were, if within `deckStep`, else the ground. So you climb a ramp
// from its end but walk under a bridge on the road below. With no previous height (arrival) take the top deck.
export function standingHeight(pieces, x, y, previous = null) {
  const decks = decksAt(pieces, x, y);
  if (previous === null || previous === undefined) return Math.max(0, ...decks);
  let best = null;
  for (const z of decks) if (Math.abs(z - previous) <= BRIDGE.deckStep && (best === null || Math.abs(z - previous) < Math.abs(best - previous))) best = z;
  return best ?? 0;
}
// True when a flat road quad centred at (x, y) running along (dx, dy) lies under a raised deck going the same way:
// that strip is the bridge's own road, now drawn by the deck, and would otherwise show on the water below.
export function underDeck(pieces, x, y, dx, dy) {
  const l0 = Math.hypot(dx, dy) || 1;
  for (const p of pieces || []) {
    if (!inBounds(p, x, y)) continue;
    const n = nearestOnPiece(p, x, y);
    if (n && n.d <= p.width / 2 + .5 && n.z > .3 && Math.abs(dx * n.ex + dy * n.ey) / (l0 * Math.hypot(n.ex, n.ey)) > .85) return true;
  }
  return false;
}

// ---- Mesh helpers. `emit(a, b, c, n, code, ua, ub, uc)`; uv is (metres along a wall, height) for façade patterns.
const signedArea = r => r.reduce((s, a, i) => {const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1];}, 0) / 2;
const ccw = r => signedArea(r) < 0 ? r.slice().reverse() : r;
const centroid = r => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const inRing = (r, x, y) => {let inside = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {const a = r[j], b = r[i]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;} return inside;};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MONUMENTS = new Set(['obelisk', 'statue', 'pavilion', 'tower', 'lighthouse', 'arch']);
// Open structures (v0.1.82): a roof on posts. A carport is small.
const OPEN = new Set(['canopy', 'stage']);
function face(emit, a, b, c, code, centre) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n);
  if (l < 1e-9) return;
  n = n.map(x => x / l);
  const out = Math.abs(n[2]) > 1e-3 ? n[2] : n[0] * ((a[0] + b[0] + c[0]) / 3 - centre[0]) + n[1] * ((a[1] + b[1] + c[1]) / 3 - centre[1]);
  if (out < 0) n = n.map(x => -x);
  emit(a, b, c, n, code, [0, a[2]], [0, b[2]], [0, c[2]]);
}
function walls(emit, ring, z0, z1, code) {
  const r = ccw(ring);
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (l < .01) continue;
    const n = [dy / l, -dx / l, 0], p = [...a, z0], q = [...b, z0], s = [...b, z1], t = [...a, z1];
    emit(p, q, s, n, code, [0, z0], [l, z0], [l, z1]); emit(p, s, t, n, code, [0, z0], [l, z1], [0, z1]);
  }
}
// Walls with one round-headed opening in every face wide enough for it (v0.1.57): a pier at each end, an arch
// between, and an inner skin, jambs and soffit `t` metres in, so the wall has thickness and the inside can be seen.
function arcade(emit, ring, z0, z1, code, t = .4) {
  const r = ccw(ring), sub3 = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  // A quad wound to face `n`.
  const quad = (p, q, s, w, n) => {
    const e = sub3(q, p), f = sub3(s, p), front = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2] >= 0;
    const [A, B, C, D] = front ? [p, q, s, w] : [p, w, s, q], uv = v => [Math.hypot(v[0] - p[0], v[1] - p[1]), v[2]];
    emit(A, B, C, n, code, uv(A), uv(B), uv(C)); emit(A, C, D, n, code, uv(A), uv(C), uv(D));
  };
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (l < .01) continue;
    const u = [dx / l, dy / l, 0], n = [dy / l, -dx / l, 0], inn = [-n[0], -n[1], 0], P = (x, z, inset = 0) => [a[0] + u[0] * x - n[0] * inset, a[1] + u[1] * x - n[1] * inset, z];
    const pier = Math.max(.45, l * .2), w = l - 2 * pier, crown = z0 + (z1 - z0) * .84, spring = crown - Math.min(w / 2, (crown - z0) * .4);
    if (w < 1 || z1 - z0 < 2.4) {quad(P(0, z0), P(l, z0), P(l, z1), P(0, z1), n); quad(P(0, z0, t), P(l, z0, t), P(l, z1, t), P(0, z1, t), inn); continue;}
    const N = 6, xs = [], hs = []; for (let k = 0; k <= N; k++) {const s = k / N * 2 - 1; xs.push(pier + w * k / N); hs.push(spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - s * s)));}
    for (const [inset, face] of [[0, n], [t, inn]]) {
      quad(P(0, z0, inset), P(pier, z0, inset), P(pier, z1, inset), P(0, z1, inset), face); quad(P(l - pier, z0, inset), P(l, z0, inset), P(l, z1, inset), P(l - pier, z1, inset), face);
      for (let k = 0; k < N; k++) quad(P(xs[k], hs[k], inset), P(xs[k + 1], hs[k + 1], inset), P(xs[k + 1], z1, inset), P(xs[k], z1, inset), face);
    }
    quad(P(pier, z0), P(pier, z0, t), P(pier, spring, t), P(pier, spring), u); quad(P(l - pier, z0), P(l - pier, z0, t), P(l - pier, spring, t), P(l - pier, spring), [-u[0], -u[1], 0]);
    for (let k = 0; k < N; k++) {const m = P((xs[k] + xs[k + 1]) / 2, (hs[k] + hs[k + 1]) / 2), o = P(pier + w / 2, spring), d = sub3(o, m), dl = Math.hypot(...d) || 1; quad(P(xs[k], hs[k]), P(xs[k + 1], hs[k + 1]), P(xs[k + 1], hs[k + 1], t), P(xs[k], hs[k], t), d.map(v => v / dl));}
  }
}
// A flat face seen from below: a ceiling, or the underside of eaves.
const under = (emit, ring, z, code) => cap((a, b, c, n, cd, ua, ub, uc) => emit(a, c, b, [0, 0, -1], cd, ua, uc, ub), ring, z, code);
function cap(emit, ring, z, code) {
  const r = ccw(ring), tris = ShapeUtils.triangulateShape(r.map(p => new Vector2(...p)), []);
  for (const t of tris) emit(...t.map(i => [...r[i], z]), [0, 0, 1], code, [0, z], [0, z], [0, z]);
}
function pyramid(emit, ring, z, rise, code) {
  const r = ccw(ring), c = centroid(r), apex = [...c, z + rise];
  for (let i = 0; i < r.length; i++) face(emit, [...r[i], z], [...r[(i + 1) % r.length], z], apex, code, c);
}
// Ridge roof over a counter-clockwise rectangle whose first edge is a long side: `inset` 0 gives a gable with
// vertical end walls (`endCode`), half the short side gives a hipped roof.
function ridgeRoof(emit, q, z, rise, inset, roofCode, endCode) {
  const c = centroid(q), L = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), u = [(q[1][0] - q[0][0]) / L, (q[1][1] - q[0][1]) / L], k = L / 2 - inset;
  const A = [c[0] - u[0] * k, c[1] - u[1] * k, z + rise], B = [c[0] + u[0] * k, c[1] + u[1] * k, z + rise], P = q.map(p => [...p, z]);
  face(emit, P[0], P[1], B, roofCode, c); face(emit, P[0], B, A, roofCode, c);
  face(emit, P[2], P[3], A, roofCode, c); face(emit, P[2], A, B, roofCode, c);
  face(emit, P[1], P[2], B, inset > 0 ? roofCode : endCode, c); face(emit, P[3], P[0], A, inset > 0 ? roofCode : endCode, c);
}
const circle = (c, r, n) => Array.from({length: n}, (_, i) => [c[0] + r * Math.cos(i / n * 2 * Math.PI), c[1] + r * Math.sin(i / n * 2 * Math.PI)]);
export function dome(emit, c, z, r, n, code) {
  const bands = Math.max(3, Math.round(n / 3)), at = (i, j) => {const t = i / n * 2 * Math.PI, f = j / bands * Math.PI / 2; return [c[0] + r * Math.cos(f) * Math.cos(t), c[1] + r * Math.cos(f) * Math.sin(t), z + r * Math.sin(f)];};
  for (let j = 0; j < bands; j++) for (let i = 0; i < n; i++) {
    const p = at(i, j), q = at(i + 1, j), s = at(i + 1, j + 1), t = at(i, j + 1);
    face(emit, p, q, s, code, c); if (j < bands - 1) face(emit, p, s, t, code, c);
  }
}
// Minimum-area bounding rectangle: centre, long axis u, its normal v, length L ≥ width W.
export function orientedBox(ring) {
  let best = null;
  const r = ring.length > 300 ? null : ring;
  const axes = r ? r.map((a, i) => {const b = r[(i + 1) % r.length]; return [b[0] - a[0], b[1] - a[1]];}) : [[1, 0]];
  for (const [dx, dy] of axes) {
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const u = [dx / l, dy / l], v = [-u[1], u[0]];
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const p of ring) {const pu = p[0] * u[0] + p[1] * u[1], pv = p[0] * v[0] + p[1] * v[1]; a = Math.min(a, pu); b = Math.max(b, pu); c = Math.min(c, pv); d = Math.max(d, pv);}
    if (!best || (b - a) * (d - c) < best.area) best = {area: (b - a) * (d - c), u, v, a, b, c, d};
  }
  let {u, v, a, b, c, d} = best;
  if (d - c > b - a) {[u, v, a, b, c, d] = [v, [-v[1], v[0]], c, d, -b, -a];}
  const mu = (a + b) / 2, mv = (c + d) / 2;
  return {c: [u[0] * mu + v[0] * mv, u[1] * mu + v[1] * mv], u, v, L: b - a, W: d - c};
}
// Counter-clockwise rectangle around `c` along `u`, first edge a long side (length L).
const rect = (c, u, L, W) => {const v = [-u[1], u[0]], p = (su, sv) => [c[0] + u[0] * su * L / 2 + v[0] * sv * W / 2, c[1] + u[1] * su * L / 2 + v[1] * sv * W / 2]; return [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)];};

export function emitBridge(piece, emit, full = true) {
  const {points, width} = piece, h = width / 2, T = BRIDGE.thickness, P = BRIDGE.parapet, pw = BRIDGE.parapetWidth, D = SURFACE.deck, C = SURFACE.concrete;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (l < .01) continue;
    const nx = -dy / l, ny = dx / l, za = a[2] + .02, zb = b[2] + .02, ua = Math.max(.02, za - T), ub = Math.max(.02, zb - T);
    const at = (p, o, z) => [p[0] + nx * o, p[1] + ny * o, z], sa = a[3], sb = b[3];
    const top = [at(a, h, za), at(a, -h, za), at(b, -h, zb), at(b, h, zb)];
    emit(top[0], top[1], top[2], [0, 0, 1], D, [sa, 1], [sa, -1], [sb, -1]); emit(top[0], top[2], top[3], [0, 0, 1], D, [sa, 1], [sb, -1], [sb, 1]);
    if (za - T > .05 || zb - T > .05) {const u = [at(a, h, ua), at(a, -h, ua), at(b, -h, ub), at(b, h, ub)]; emit(u[0], u[2], u[1], [0, 0, -1], C, [sa, ua], [sb, ub], [sa, ua]); emit(u[0], u[3], u[2], [0, 0, -1], C, [sa, ua], [sb, ub], [sb, ub]);}
    for (const sgn of [1, -1]) {
      const n = [nx * sgn, ny * sgn, 0], o = h * sgn, oi = (h - pw) * sgn;
      // Fascia: the deck edge, from its underside to the road.
      emit(at(a, o, ua), at(b, o, ub), at(b, o, zb), n, D, [sa, ua], [sb, ub], [sb, zb]); emit(at(a, o, ua), at(b, o, zb), at(a, o, za), n, D, [sa, ua], [sb, zb], [sa, za]);
      if (!full) continue;
      const ni = [-n[0], -n[1], 0];
      emit(at(a, o, za), at(b, o, zb), at(b, o, zb + P), n, C, [sa, za], [sb, zb], [sb, zb + P]); emit(at(a, o, za), at(b, o, zb + P), at(a, o, za + P), n, C, [sa, za], [sb, zb + P], [sa, za + P]);
      emit(at(a, oi, za), at(b, oi, zb), at(b, oi, zb + P), ni, C, [sa, za], [sb, zb], [sb, zb + P]); emit(at(a, oi, za), at(b, oi, zb + P), at(a, oi, za + P), ni, C, [sa, za], [sb, zb + P], [sa, za + P]);
      emit(at(a, o, za + P), at(b, o, zb + P), at(b, oi, zb + P), [0, 0, 1], C, [sa, 0], [sb, 0], [sb, 0]); emit(at(a, o, za + P), at(b, oi, zb + P), at(a, oi, za + P), [0, 0, 1], C, [sa, 0], [sb, 0], [sa, 0]);
    }
    if (!full) continue;
    for (let k = Math.floor(sa / BRIDGE.pierEvery) + 1; k * BRIDGE.pierEvery <= sb; k++) {
      const t = (k * BRIDGE.pierEvery - sa) / (sb - sa), z = za + (zb - za) * t - T;
      if (z < BRIDGE.pierMin) continue;
      walls(emit, rect([a[0] + dx * t, a[1] + dy * t], [dx / l, dy / l], 1.4, width * .7), 0, z, C);
    }
  }
}
// Landmark massing for a building whose style has a `shape` (building-style.js). Returns false to fall back to the
// ordinary extrusion (courtyards, tiny footprints, or a footprint the shape does not suit).
export function emitShaped(b, emit, segments = 16) {
  const shape = b.style?.shape;
  if (!shape || b.part || b.hasParts || b.rings.length !== 1 || b.rings[0].length < 3) return false;
  const ring = ccw(b.rings[0]), area = Math.abs(signedArea(ring));
  // Monuments are small: a statue's plinth is a few square metres. Everything else needs a real footprint.
  if (area < (MONUMENTS.has(shape) ? 2 : OPEN.has(shape) ? 8 : 25)) return false;
  const box = orientedBox(ring), fill = area / Math.max(1e-6, box.L * box.W), {L, W} = box, h = b.height, tagged = !!b.style.tagged;
  const S = SURFACE, own = b.style.kind || 0;
  const top = z => {if (!tagged) b.height = z; return z;};
  if (shape === 'church') {
    const rise = Math.min(.6 * W, 12);
    const eave = tagged && h <= 25 ? Math.max(3.5, h - rise) : clamp(W * .55, 5, 14), ridge = eave + rise;
    walls(emit, ring, 0, eave, S.stone);
    if (fill >= .8) ridgeRoof(emit, rect(box.c, box.u, L, W), eave, rise, 0, S.slate, S.stone);
    else {cap(emit, ring, eave, S.slate); ridgeRoof(emit, rect(box.c, box.u, L * .92, W * .5), eave, rise * .5, 0, S.slate, S.stone);}
    if (L >= 14) {
      // West tower (churches are traditionally entered from the west); on a north–south nave, the south end.
      const s = clamp(W * .36, 3, 8), k = L / 2 - s / 2, ends = [1, -1].map(g => [box.c[0] + box.u[0] * k * g, box.c[1] + box.u[1] * k * g]);
      const end = Math.abs(box.u[0]) >= .38 ? (ends[0][0] < ends[1][0] ? ends[0] : ends[1]) : (ends[0][1] < ends[1][1] ? ends[0] : ends[1]);
      const top = tagged && h > 25 ? h * .6 : ridge + Math.max(4, s * 1.2), spire = tagged && h > 25 ? h * .4 : s * 2.4, tower = rect(end, box.u, s, s);
      walls(emit, tower, 0, top, S.stone); pyramid(emit, tower, top, spire, S.slate);
    }
    return true;
  }
  if (shape === 'mosque') {
    const eave = tagged ? Math.max(3.5, Math.min(h, 14)) : clamp(W * .42, 5, 12), rd = clamp(Math.min(L, W) * .22, 2.5, 12);
    const c = inRing(ring, ...box.c) ? box.c : centroid(ring), drum = rd * .3;
    walls(emit, ring, 0, eave, S.stone); cap(emit, ring, eave, S.stone);
    walls(emit, circle(c, rd, segments), eave, eave + drum, S.stone); dome(emit, c, eave + drum, rd, segments, S.dome);
    pyramid(emit, circle(c, .35, 6), eave + drum + rd - .1, rd * .3, S.dome);
    if (L >= 12) {
      const m = [box.c[0] + box.u[0] * (L / 2 - 1.8) + box.v[0] * (W / 2 - 1.8), box.c[1] + box.u[1] * (L / 2 - 1.8) + box.v[1] * (W / 2 - 1.8)];
      const top = Math.max(eave * 2.5, eave + drum + rd + 6, 16), n = Math.max(6, segments / 2);
      walls(emit, circle(m, 1.2, n), 0, top, S.stone);
      walls(emit, circle(m, 1.8, n), top * .8, top * .8 + .7, S.stone); cap(emit, circle(m, 1.8, n), top * .8 + .7, S.stone);
      pyramid(emit, circle(m, 1.3, n), top, 3.5, S.dome);
    }
    return true;
  }
  if (shape === 'temple') {
    const eave = tagged ? Math.max(3, h * .55) : clamp(W * .35, 3.5, 8), rise = tagged ? Math.max(1.5, h - eave) : W * .42, o = clamp(W * .12, .6, 2);
    const eaves = rect(box.c, box.u, L + 2 * o, W + 2 * o);
    walls(emit, ring, 0, eave, S.timber); cap(emit, eaves, eave, S.tile);
    ridgeRoof(emit, eaves, eave, rise, Math.min((W + 2 * o) / 2, (L + 2 * o) / 2 - .5), S.tile, S.tile);
    return true;
  }
  if (shape === 'industrial' || shape === 'barn') {
    if (area < 60 || fill < .85) return false;
    const rise = shape === 'barn' ? W * .45 : Math.min(W * .08, 4), eave = Math.max(3, h - (tagged ? rise : 0));
    const wall = shape === 'barn' ? S.timber : own;
    walls(emit, ring, 0, eave, wall); ridgeRoof(emit, rect(box.c, box.u, L, W), eave, rise, 0, S.metal, wall);
    return true;
  }
  // Open structures (v0.1.82): what is mapped as a roof (a carport, a filling-station canopy, a covered court, a
  // shelter) is a roof on posts you can see and walk under, not a windowed block; a stage is the same with a raised
  // floor and its two ends closed. Which long side an audience sits on is not in the data, so both are open.
  if (OPEN.has(shape)) {
    const stage = shape === 'stage', neat = fill >= .8, q = neat ? rect(box.c, box.u, L, W) : ring, c = centroid(q);
    const rise = neat ? clamp(W * .12, .3, 2.5) : 0, floor = stage ? .9 : 0;
    const eave = tagged ? Math.max(floor + 2.2, h - rise) : stage ? clamp(W * .5, 3.4, 6.5) : clamp(W * .32, 2.6, 8);
    const thick = clamp(W * .035, .18, .5), roofCode = S.metal, frame = stage ? S.timber : S.metal;
    const piece = (r, z0, z1, code) => {walls(emit, r, z0, z1, code); cap(emit, r, z1, code);};
    // Posts: one at each corner and along each side so no span is over 7 m, set in from the edge; at most 40.
    let posts = 0;
    for (let i = 0; i < q.length && posts < 40; i++) {
      const a = q[i], bb = q[(i + 1) % q.length], l = Math.hypot(bb[0] - a[0], bb[1] - a[1]); if (l < 1.5 && !neat) continue;
      const n = Math.max(1, Math.ceil(l / 7));
      for (let k = 0; k < n && posts < 40; k++, posts++) {
        const x = a[0] + (bb[0] - a[0]) * k / n, y = a[1] + (bb[1] - a[1]) * k / n, dx = c[0] - x, dy = c[1] - y, d = Math.hypot(dx, dy) || 1;
        walls(emit, rect([x + dx / d * thick, y + dy / d * thick], box.u, thick, thick), floor, eave, frame);
      }
    }
    if (stage) {
      piece(q, 0, floor, S.concrete);
      // The two ends (the short sides) are walls; the long sides stay open.
      if (neat) for (const s of [-1, 1]) {const m = [box.c[0] + box.u[0] * s * (L / 2 - .15), box.c[1] + box.u[1] * s * (L / 2 - .15)]; walls(emit, rect(m, box.u, .3, W), floor, eave, S.masonry);}
    }
    if (rise) {const o = clamp(W * .06, .3, 1), over = rect(box.c, box.u, L + 2 * o, W + 2 * o); under(emit, over, eave, roofCode); ridgeRoof(emit, over, eave, rise, 0, roofCode, roofCode);}
    else {under(emit, q, eave, roofCode); piece(q, eave, eave + .25, roofCode);}
    top(eave + (rise || .25));
    return true;
  }
  // Landmarks (v0.1.55). What a place is comes from its OSM tags, its Wikidata class or a word in its name
  // (building-style.js, landmarks.js); the massing here is a type, not a likeness. Where no height is tagged the
  // shape sets its own from the footprint and records it on the building, so labels and sight lines use it too.
  if (shape === 'pavilion') {
    // A kiosk, gazebo or small shrine: low walls under a tent roof with deep eaves. Magellan's Cross in Cebu is one.
    const eave = tagged ? Math.max(2.4, h * .55) : clamp(W * .42, 2.8, 5.5), rise = tagged ? Math.max(1, h - eave) : clamp(W * .4, 1.5, 6), o = clamp(W * .1, .4, 1.4), c = centroid(ring);
    const eaves = ring.map(p => {const dx = p[0] - c[0], dy = p[1] - c[1], l = Math.hypot(dx, dy) || 1; return [p[0] + dx / l * o, p[1] + dy / l * o];});
    // Masonry ones (v0.1.57) are plain coursed stone with an open arch in each face and a clay-tile roof; before, they
    // borrowed the church's stone, which draws lancet windows, and a dark roof. Near, the arches are real openings:
    // you see the floor, the ceiling, and whatever stands inside. Far, and for timber, the walls stay plain.
    const stone = b.style.stone !== false, wall = stone ? S.masonry : S.timber, roof = stone ? S.terracotta : S.tile;
    if (stone && segments > 8) {
      arcade(emit, ring, 0, eave, wall); cap(emit, ring, .12, wall); under(emit, eaves, eave, S.timber);
      // A cross, where the place is named for one (Magellan's Cross): a timber cross on a stone base at the centre.
      if (/\b(cross|cruz|croix|kreuz|krus)\b/i.test(b.name || '') && W >= 5) {
        const tall = Math.min(eave - .5, 3.4), piece = (q, z0, z1, code) => {walls(emit, q, z0, z1, code); cap(emit, q, z1, code); under(emit, q, z0, code);};
        piece(rect(box.c, box.u, 1.2, 1.2), .12, .8, S.masonry); piece(rect(box.c, box.u, .26, .26), .8, tall, S.timber); piece(rect(box.c, box.u, 1.5, .26), tall * .68, tall * .68 + .26, S.timber);
      }
    } else {walls(emit, ring, 0, eave, wall); cap(emit, eaves, eave, roof);}
    pyramid(emit, eaves, eave, rise, roof); top(eave + rise);
    return true;
  }
  // v0.1.60: these all used the church's stone, on which the shader draws a lancet window every 4 m, so obelisks,
  // forts and towers carried church windows. They are plain masonry now, and each has the features of its type.
  // A side that narrows as it rises, between two concentric rectangles.
  const taper = (s0, s1, z0, z1, code) => {const lo = rect(box.c, box.u, s0, s0), hi = rect(box.c, box.u, s1, s1); for (let k = 0; k < 4; k++) {const a = [...lo[k], z0], bb = [...lo[(k + 1) % 4], z0], cc = [...hi[(k + 1) % 4], z1], d = [...hi[k], z1]; face(emit, a, bb, cc, code, box.c); face(emit, a, cc, d, code, box.c);}};
  if (shape === 'obelisk') {
    // A low base, one shaft tapering all the way up, and a pyramidion: the Washington Monument's outline.
    const s0 = Math.min(L, W), total = tagged ? h : clamp(s0 * 3.6, 6, 40), base = Math.min(1.2, total * .06), tip = Math.min(total * .1, s0 * .9), z1 = total - tip;
    walls(emit, ring, 0, base, S.masonry); cap(emit, ring, base, S.masonry);
    taper(s0 * .7, s0 * .5, base, z1, S.masonry); pyramid(emit, rect(box.c, box.u, s0 * .5, s0 * .5), z1, tip, S.masonry); top(total);
    return true;
  }
  if (shape === 'statue') {
    // A masonry plinth and a metal figure: legs and body narrowing to the shoulders, then a head.
    const s0 = Math.min(L, W), total = tagged ? h : clamp(s0 * 1.8, 3, 10), base = total * .42, body = base + (total - base) * .8;
    walls(emit, ring, 0, base * .2, S.masonry); cap(emit, ring, base * .2, S.masonry);
    const plinth = rect(box.c, box.u, s0 * .62, s0 * .62); walls(emit, plinth, base * .2, base, S.masonry); cap(emit, plinth, base, S.masonry);
    taper(s0 * .3, s0 * .2, base, body, S.metal); cap(emit, rect(box.c, box.u, s0 * .2, s0 * .2), body, S.metal);
    const head = rect(box.c, box.u, s0 * .13, s0 * .13); walls(emit, head, body, total, S.metal); cap(emit, head, total, S.metal); top(total);
    return true;
  }
  if (shape === 'lighthouse') {
    // A round white tower narrowing upward, a gallery, a glazed lantern and a small dome.
    const r = Math.sqrt(area / Math.PI), c = inRing(ring, ...box.c) ? box.c : centroid(ring), total = tagged ? h : clamp(r * 7, 12, 45), shaft = total * .78, lantern = total * .14, n = Math.max(8, segments);
    const ringAt = k => circle(c, r * k, n), lo = ringAt(1), hi = ringAt(.68);
    for (let k = 0; k < n; k++) {const a = [...lo[k], 0], bb = [...lo[(k + 1) % n], 0], cc = [...hi[(k + 1) % n], shaft], d = [...hi[k], shaft]; face(emit, a, bb, cc, S.tank, c); face(emit, a, cc, d, S.tank, c);}
    const deck = ringAt(.92); under(emit, deck, shaft, S.concrete); walls(emit, deck, shaft, shaft + .35, S.concrete); cap(emit, deck, shaft + .35, S.concrete);
    walls(emit, ringAt(.5), shaft + .35, shaft + lantern, S.dome); cap(emit, ringAt(.6), shaft + lantern, S.slate); dome(emit, c, shaft + lantern, r * .5, n, S.slate); top(total);
    return true;
  }
  if (shape === 'tower') {
    // Bell and clock towers, watchtowers, minarets: a masonry shaft, an open belfry near the top, and a spire.
    const s0 = Math.min(L, W), total = tagged ? h : clamp(s0 * 3.8, 12, 60), spire = total * .16, belfry = clamp(total * .16, 2.6, 7), shaft = total - spire - belfry;
    walls(emit, ring, 0, shaft, S.masonry);
    if (segments > 8 && s0 >= 3) {arcade(emit, ring, shaft, shaft + belfry, S.masonry, Math.min(.5, s0 * .1)); cap(emit, ring, shaft + .05, S.masonry); under(emit, ring, shaft + belfry, S.timber);}
    else walls(emit, ring, shaft, shaft + belfry, S.masonry);
    pyramid(emit, ring, shaft + belfry, spire, S.slate); top(total);
    return true;
  }
  if (shape === 'dome') {
    // A drum under a dome: planetariums, observatories, mausoleums, stupas.
    const r = Math.sqrt(area / Math.PI) * .82, c = inRing(ring, ...box.c) ? box.c : centroid(ring), drum = tagged ? Math.max(2.5, h - r) : clamp(r * .7, 3, 12);
    walls(emit, ring, 0, drum, S.masonry); cap(emit, ring, drum, S.masonry); dome(emit, c, drum, r, segments, S.dome); top(drum + r);
    return true;
  }
  if (shape === 'arch') {
    // Triumphal arches and city gates: a block pierced by an arch in each face that is wide enough, under a solid attic.
    const total = tagged ? h : clamp(W * 1.15, 7, 30), opening = total * .74, t = clamp(W * .22, .6, 3.5);
    if (segments > 8) {arcade(emit, ring, 0, opening, S.masonry, t); under(emit, ring, opening, S.masonry);} else walls(emit, ring, 0, opening, S.masonry);
    walls(emit, ring, opening, total, S.masonry); cap(emit, ring, total, S.masonry); top(total);
    return true;
  }
  if (shape === 'fort') {
    // Castles and forts: plain masonry to a battlemented parapet, with a taller turret at each corner of the
    // footprint's box when it is large enough to have corners worth marking.
    const wall = tagged ? h : clamp(Math.min(L, W) * .5, 6, 16), turrets = Math.min(L, W) >= 14 && fill >= .6;
    walls(emit, ring, 0, wall, S.masonry); cap(emit, ring, wall, S.masonry);
    // Battlements, near only: merlons along the wall top, at most about forty of them.
    if (segments > 8) {
      const per = ring.reduce((sum, p, k) => sum + Math.hypot(ring[(k + 1) % ring.length][0] - p[0], ring[(k + 1) % ring.length][1] - p[1]), 0), step = Math.max(2.6, per / 40);
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], bb = ring[(k + 1) % ring.length], l = Math.hypot(bb[0] - a[0], bb[1] - a[1]), count = Math.floor(l / step); if (!count) continue;
        const u = [(bb[0] - a[0]) / l, (bb[1] - a[1]) / l], inward = [-u[1], u[0]], gap = l / count;
        for (let m = 0; m < count; m++) {const mid = [a[0] + u[0] * gap * (m + .5) + inward[0] * .3, a[1] + u[1] * gap * (m + .5) + inward[1] * .3], q = rect(mid, u, gap * .5, .6); walls(emit, q, wall, wall + .9, S.masonry); cap(emit, q, wall + .9, S.masonry);}
      }
    }
    if (turrets) for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const t = clamp(Math.min(L, W) * .16, 2.5, 6), m = [box.c[0] + box.u[0] * su * (L - t) / 2 + box.v[0] * sv * (W - t) / 2, box.c[1] + box.u[1] * su * (L - t) / 2 + box.v[1] * sv * (W - t) / 2];
      walls(emit, rect(m, box.u, t, t), wall, wall * 1.3, S.masonry); cap(emit, rect(m, box.u, t, t), wall * 1.3, S.masonry);
    }
    top(wall * (turrets ? 1.3 : 1));
    return true;
  }
  if (shape === 'pagoda') {
    // Three diminishing storeys, each under its own deep tile eave.
    const s0 = Math.min(L, W), storey = tagged ? h / 3.6 : clamp(s0 * .45, 3, 7); let z = 0;
    for (const k of [1, .74, .5]) {const q = rect(box.c, box.u, s0 * k, s0 * k), e = rect(box.c, box.u, s0 * k * 1.3, s0 * k * 1.3); walls(emit, q, z, z + storey * .8, S.timber); cap(emit, e, z + storey * .8, S.tile); pyramid(emit, e, z + storey * .8, storey * .2, S.tile); z += storey;}
    pyramid(emit, rect(box.c, box.u, s0 * .3, s0 * .3), z, storey * .6, S.tile); top(z + storey * .6);
    return true;
  }
  if (shape === 'silo' || shape === 'tank') {
    const r = Math.sqrt(area / Math.PI), c = centroid(ring);
    if (ring.length < 6 || fill < .7 || fill > .86 || L / W > 1.25) {walls(emit, ring, 0, h, S.tank); cap(emit, ring, h, S.tank); return true;}
    const top = tagged ? h : shape === 'silo' ? Math.max(h, r * 2.5, 10) : Math.max(4, Math.min(h, r * 1.1, 15));
    walls(emit, circle(c, r, segments), 0, top, S.tank); pyramid(emit, circle(c, r, segments), top, r * (shape === 'silo' ? .5 : .15), S.tank);
    return true;
  }
  return false;
}
