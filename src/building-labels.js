// Building pills (v0.1.27; every building that has something to say since v0.1.44). A pill sits on the wall that faces
// the street and carries the best label OSM supports (addresses.js): a name, an address, an inferred address marked
// as such, a building type, or the street it fronts. Tapping a pill opens a card that shows what is already known,
// then checks it online (OSM API, Nominatim, Wikipedia) without blocking; everything fetched is dropped when the card
// closes (✕, or 2.5 m of movement).
import {simplifyRing} from './world.js';
import {buildingLabel} from './addresses.js';
// `shown` plain pills at once, the best first; each tier is readable out to its `reach` (metres) and pays `penalty`
// metres in the ranking, so a name 40 m away beats a bare street label 20 m away.
export const LABELS = Object.freeze({radius: 175, occluderRadius: 160, shown: 10, special: 3, specialDistance: 150, foodDistance: 85, near: 6, nearMax: 9, maxDistance: 120, lift: 5, minLift: 2.4, offset: .6, closeDistance: 2.5, api: 'https://api.openstreetmap.org/api/0.6',
  walls: 6, minWall: 5, aim: .27, cone: .78, nearCone: .5, tall: 2, tallPer: 15, reach: Object.freeze({name: 70, address: 55, inferred: 45, type: 35, street: 30}), penalty: Object.freeze({name: 0, address: 8, inferred: 14, type: 22, street: 26})});
const orient = r => r.reduce((s, a, i) => {const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1];}, 0) > 0 ? 1 : -1;
// The wall that faces the street: of edges at least 4 m long, the one whose midpoint is nearest a non-footway road
// (within 40 m), computed once per building and cached. Falls back to the longest edge.
const FOOT = ['footway','path','steps','cycleway','bridleway','pedestrian'];
export function streetEdge(b, roads) {
  if (b.streetEdge !== undefined) return b.streetEdge;
  const r = b.rings[0], [a0, c0, a1, c1] = b.bounds, segs = [];
  for (const road of roads) {if (FOOT.includes(road.highway)) continue; for (let j = 1; j < road.points.length; j++) {const c = road.points[j-1], d = road.points[j]; if (Math.max(c[0], d[0]) < a0-40 || Math.min(c[0], d[0]) > a1+40 || Math.max(c[1], d[1]) < c0-40 || Math.min(c[1], d[1]) > c1+40) continue; segs.push([c, d]);}}
  let best = Infinity, index = -1, longest = -1, li = 0;
  for (let k = 0; k < r.length; k++) {
    const p = r[k], q = r[(k + 1) % r.length], l = Math.hypot(q[0]-p[0], q[1]-p[1]); if (l > longest) {longest = l; li = k;}
    if (l < 4) continue;
    const mx = (p[0]+q[0]) / 2, my = (p[1]+q[1]) / 2;
    for (const [c, d] of segs) {const dx = d[0]-c[0], dy = d[1]-c[1], L = dx*dx + dy*dy || 1, t = Math.max(0, Math.min(1, ((mx-c[0])*dx + (my-c[1])*dy) / L)), dist = Math.hypot(mx-c[0]-t*dx, my-c[1]-t*dy); if (dist < best) {best = dist; index = k;}}
  }
  return (b.streetEdge = index >= 0 ? index : li);
}
const inRing = (r, x, y) => {let inside = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {const a = r[j], b = r[i]; if ((a[1] > y) !== (b[1] > y) && x < (b[0]-a[0]) * (y-a[1]) / (b[1]-a[1]) + a[0]) inside = !inside;} return inside;};
const segDist = (p, q, x, y) => {const dx = q[0]-p[0], dy = q[1]-p[1], l = dx*dx + dy*dy || 1, t = Math.max(0, Math.min(1, ((x-p[0])*dx + (y-p[1])*dy) / l)); return Math.hypot(x-p[0]-t*dx, y-p[1]-t*dy);};
// Food places and landmarks mapped as points get attached to the footprint that contains them (or lies within 3 m);
// one per building, landmarks before food. The pill then goes on that building's wall nearest the point.
export function attachPlaces(buildings, places) {
  const order = [...places].sort((a, b) => (a.kind === 'landmark' ? 0 : 1) - (b.kind === 'landmark' ? 0 : 1));
  for (const p of order) {
    let best = null, bestD = 3;
    for (const b of buildings) {
      const [a0, c0, a1, c1] = b.bounds; if (p.x < a0-3 || p.x > a1+3 || p.y < c0-3 || p.y > c1+3 || b.place) continue;
      const r = b.rings[0];
      if (inRing(r, p.x, p.y)) {best = b; break;}
      for (let k = 0; k < r.length; k++) {const d = segDist(r[k], r[(k + 1) % r.length], p.x, p.y); if (d < bestD) {bestD = d; best = b;}}
    }
    if (best && !best.place) best.place = p;
  }
  return buildings;
}
// Anchor on the street-facing wall (the storefront/door edge when known), 0.6 m outside it, at 45 % of the height
// clamped to 2.4–5 m.
export function namedAnchors(buildings, x, y, radius = LABELS.radius, roads = []) {
  const out = [];
  for (const b of buildings) {
    const special = b.place?.kind || (b.name ? b.kind : null), label = buildingLabel(b);
    if (!label) continue;
    const [a0, c0, a1, c1] = b.bounds;
    if (Math.hypot(Math.max(a0 - x, 0, x - a1), Math.max(c0 - y, 0, y - c1)) > radius) continue;
    const r = b.rings[0]; let i = b.frontEdge ?? -1;
    if (b.place) {let bd = Infinity; for (let k = 0; k < r.length; k++) {const p = r[k], q = r[(k + 1) % r.length]; if (Math.hypot(q[0]-p[0], q[1]-p[1]) < 3) continue; const d = segDist(p, q, b.place.x, b.place.y); if (d < bd) {bd = d; i = k;}}}
    if (i < 0) i = streetEdge(b, roads);
    const p = r[i], q = r[(i + 1) % r.length], l = Math.hypot(q[0]-p[0], q[1]-p[1]) || 1, s = orient(r);
    const nx = s * (q[1]-p[1]) / l, ny = -s * (q[0]-p[0]) / l;
    // A mapped place sits on its wall where the point is (usually the entrance), not at the wall's midpoint.
    let mx = (p[0]+q[0]) / 2, my = (p[1]+q[1]) / 2;
    if (b.place) {const wx = q[0]-p[0], wy = q[1]-p[1], t = Math.max(.1, Math.min(.9, ((b.place.x-p[0])*wx + (b.place.y-p[1])*wy) / (l*l))); mx = p[0] + t*wx; my = p[1] + t*wy;}
    // v0.1.45: a plain label is not tied to the street wall. `walls` lists the building's longest outer walls
    // ([ax, ay, bx, by, nx, ny], the street wall first) and the pill goes on whichever one you are looking at.
    const walls = [[p[0], p[1], q[0], q[1], nx, ny]];
    if (!special) {
      const edges = r.map((u, k) => {const w = r[(k + 1) % r.length]; return {k, u, w, l: Math.hypot(w[0]-u[0], w[1]-u[1])};}).filter(e => e.k !== i && e.l >= LABELS.minWall).sort((a, c) => c.l - a.l).slice(0, LABELS.walls - 1);
      for (const e of edges) walls.push([e.u[0], e.u[1], e.w[0], e.w[1], s * (e.w[1]-e.u[1]) / e.l, -s * (e.w[0]-e.u[0]) / e.l]);
    }
    // `px, py`: a point 2 m inside the wall, for the online lookup of this building.
    out.push({id: b.id, buildingId: b.id, walls, infoId: b.place?.id || b.id, special, ...label, info: true, px: mx - nx * 2, py: my - ny * 2, x: mx + nx * LABELS.offset, y: my + ny * LABELS.offset, z: Math.max(LABELS.minLift, Math.min(LABELS.lift, b.height * .45)), nx, ny, wall: [p[0], p[1], q[0], q[1]], height: b.height});
  }
  return out;
}
// Simplified outer rings of nearby buildings, for a 2D line-of-sight test on the main thread.
export function occluders(buildings, x, y, radius = LABELS.occluderRadius) {
  const out = [];
  for (const b of buildings) {
    const [a0, c0, a1, c1] = b.bounds;
    if (b.height < 2.5 || Math.hypot(Math.max(a0 - x, 0, x - a1), Math.max(c0 - y, 0, y - c1)) > radius) continue;
    out.push({id: b.id, ring: simplifyRing(b.rings[0], 1, 12)});
  }
  return out;
}
const crosses = (ax, ay, bx, by, p, q) => {
  const d = (bx-ax) * (q[1]-p[1]) - (by-ay) * (q[0]-p[0]); if (Math.abs(d) < 1e-9) return false;
  const t = ((p[0]-ax) * (q[1]-p[1]) - (p[1]-ay) * (q[0]-p[0])) / d, u = ((p[0]-ax) * (by-ay) - (p[1]-ay) * (bx-ax)) / d;
  return t > 0 && t < 1 && u >= 0 && u <= 1;
};
const ringDistance = (ring, x, y) => {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], dx = b[0]-a[0], dy = b[1]-a[1], l = dx*dx + dy*dy || 1, t = Math.max(0, Math.min(1, ((x-a[0])*dx + (y-a[1])*dy) / l));
    best = Math.min(best, Math.hypot(x-a[0]-t*dx, y-a[1]-t*dy));
    if ((a[1] > y) !== (b[1] > y) && x < dx * (y-a[1]) / (dy || 1e-12) + a[0]) inside = !inside;
  }
  return inside ? 0 : best;
};
// Which anchors to show from (x, y) looking along `heading`: every label in front of the camera whose wall faces you
// and is not behind another footprint, out to its tier's reach, best first, at most `shown` plain ones plus
// `LABELS.special` food places and landmarks. Line of sight is tested lazily, best candidate first, so the cost is
// bounded by what is shown rather than by how many buildings are near.
export function visibleLabels(anchors, blockers, {x, y, heading}, shown = LABELS.shown) {
  const h = heading * Math.PI / 180, fx = Math.sin(h), fy = Math.cos(h), plain = [], far = [];
  const blocked = (a, px, py) => blockers.some(o => o.id !== a.id && o.ring.some((p, i) => crosses(x, y, px, py, p, o.ring[(i + 1) % o.ring.length])));
  for (const a of anchors) {
    // Food places and landmarks: named from up to 120 m, on their street wall at the wall's own anchor, but only when
    // that whole name area is in clear view — its centre and 2 m either side along the wall all have line of sight.
    if (a.special) {
      const dx = a.x - x, dy = a.y - y, d = Math.hypot(dx, dy);
      if (d > (a.special === 'food' ? LABELS.foodDistance : LABELS.specialDistance) || dx * fx + dy * fy < 2 || dx * a.nx + dy * a.ny > 0) continue;
      const tx = -a.ny * 2, ty = a.nx * 2;
      if ([[a.x, a.y], [a.x + tx, a.y + ty], [a.x - tx, a.y - ty]].some(([px, py]) => blocked(a, px, py))) continue;
      far.push({...a, d, near: d});
      continue;
    }
    // A tall building fills the view from further off, so its reach grows with height: ×1 up to 15 m, ×2 from 30 m.
    const tier = a.tier || 'name', reach = (LABELS.reach[tier] ?? LABELS.reach.name) * Math.max(1, Math.min(LABELS.tall, (a.height || 0) / LABELS.tallPer));
    if (Math.hypot(a.x - x, a.y - y) > reach + 120) continue;
    const own = blockers.find(o => o.id === a.id), dist = own ? ringDistance(own.ring, x, y) : Math.hypot(a.x - x, a.y - y), near = dist <= LABELS.nearMax;
    if (dist > reach) continue;
    // The pill goes on the wall you are looking at: of the building's long outer walls that face you, the one whose
    // label point is closest to the centre of view. On that wall it sits where your line of sight meets it; on a wall
    // you are walking alongside (no meeting point) it sits far enough ahead to be about 15° off centre, so it is on
    // screen rather than beside your shoulder (v0.1.46). 0.6 m outside the wall either way.
    const spots = [];
    for (const [ax, ay, bx, by, nx, ny] of a.walls || [[...a.wall, a.nx, a.ny]]) {
      if ((x - ax) * nx + (y - ay) * ny < .3) continue;
      const wx = bx-ax, wy = by-ay, l = wx*wx + wy*wy || 1, perp = (x - ax) * nx + (y - ay) * ny, ahead = Math.max(4, Math.min(reach * .9, perp / Math.max(LABELS.aim, -(fx * nx + fy * ny)))), tx = x + fx * ahead, ty = y + fy * ahead;
      const t = Math.max(.08, Math.min(.92, ((tx-ax)*wx + (ty-ay)*wy) / l)), px = ax + t*wx + nx * LABELS.offset, py = ay + t*wy + ny * LABELS.offset;
      const dx = px - x, dy = py - y, d = Math.hypot(dx, dy), front = dx * fx + dy * fy;
      // Only spots inside the view cone (about 39° off centre; 60° up close) count: one beside your shoulder would
      // take a slot and never be on screen.
      if (d > reach || front < (near ? .5 : 2) || front / d < (near ? LABELS.nearCone : LABELS.cone)) continue;
      spots.push({px, py, d, off: d / Math.max(.2, front / d)});
    }
    if (!spots.length) continue;
    spots.sort((p, q) => p.off - q.off);
    plain.push({...a, spots, close: near, near: dist, d: spots[0].d, score: Math.min(...spots.map(p => p.d)) + (LABELS.penalty[tier] ?? 0)});
  }
  plain.sort((a, b) => a.score - b.score || a.d - b.d);
  const picked = [];
  // Best wall first; if another footprint hides that spot, the next wall that faces you is tried.
  for (const {spots, close, ...v} of plain) {
    if (picked.length >= shown) break;
    const spot = spots.find(p => !blocked(v, p.px, p.py));
    if (!spot) continue;
    // Up close the pill drops to a little below eye level so it is not overhead.
    picked.push({...v, x: spot.px, y: spot.py, d: spot.d, z: close ? Math.min(v.z, 1.35 + .08 * spot.d, Math.max(2, (v.height || 6) - .5)) : v.z});
  }
  // Landmarks before food at equal footing, then nearest; never more than LABELS.special.
  const specials = far.sort((a, b) => (a.special === 'landmark' ? 0 : 1) - (b.special === 'landmark' ? 0 : 1) || a.d - b.d).slice(0, LABELS.special);
  return [...specials, ...picked];
}
// Card rows in order of usefulness; the card shows six, the rest behind "More".
const LABEL_NAMES = {'cuisine':'Cuisine','opening_hours':'Hours','website':'Website','amenity':'Amenity','shop':'Shop','tourism':'Tourism','building':'Building type','building:use':'Use','start_date':'Built','building:levels':'Floors','height':'Height','architect':'Architect','heritage':'Heritage level','operator':'Operator','office':'Office','addr:housename':'House name','addr:block':'Block','addr:block_number':'Block','denomination':'Denomination','religion':'Religion','description':'Description','wikipedia':'Wikipedia','wikidata':'Wikidata','addr:housenumber':'Number','addr:street':'Street','addr:city':'City'};
const pretty = v => String(v).replace(/_/g, ' ');
// Rows [label, value, href?] for the pop-up, from the element's tags. Address parts are joined.
export function infoRows(tags) {
  const rows = [], num = tags['addr:housenumber'], street = tags['addr:street'];
  if (num || street) rows.push(['Address', [num, street].filter(Boolean).join(' ') + (tags['addr:city'] ? `, ${tags['addr:city']}` : '')]);
  for (const [k, label] of Object.entries(LABEL_NAMES)) {
    if (['addr:housenumber','addr:street','addr:city'].includes(k) || !tags[k]) continue;
    if (k === 'building' && ['yes','building'].includes(tags[k])) continue;
    const v = String(tags[k]).slice(0, 300);
    if (k === 'website') rows.push([label, v, /^https?:\/\//.test(v) ? v : null]);
    else if (k === 'wikipedia') {const [lang, title] = v.includes(':') ? v.split(/:(.+)/) : ['en', v]; rows.push([label, title, `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`]);}
    else if (k === 'wikidata') rows.push([label, v, /^Q\d+$/.test(v) ? `https://www.wikidata.org/wiki/${v}` : null]);
    else rows.push([label, k === 'height' ? `${pretty(v)} m` : k === 'cuisine' ? v.split(';').map(pretty).join(', ') : k === 'opening_hours' ? v.replace(/;\s*/g, ' · ') : pretty(v)]);
  }
  return rows;
}
export async function fetchInfo(id, signal, fetcher = fetch) {
  const [type, ref] = String(id).split('/');
  if (!['way', 'relation', 'node'].includes(type) || !/^\d+$/.test(ref)) throw new Error('Not an OSM element.');
  const response = await fetcher(`${LABELS.api}/${type}/${ref}.json`, {signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'});
  if (!response.ok) throw new Error(`OpenStreetMap returned ${response.status}.`);
  const element = (await response.json()).elements?.[0];
  return {tags: element?.tags || {}, url: `https://www.openstreetmap.org/${type}/${ref}`};
}
