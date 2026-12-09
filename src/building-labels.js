// Building pills (v0.1.27; every building that has something to say since v0.1.44). A pill sits on the wall that faces
// the street and carries the best label OSM supports (addresses.js): a name, an address, an inferred address marked
// as such, a building type, or the street it fronts. Tapping a pill opens a card that shows what is already known,
// then checks it online (OSM API, Nominatim, Wikipedia) without blocking; everything fetched is dropped when the card
// closes (✕, or 2.5 m of movement).
import {simplifyRing} from './world.js';
import {buildingLabel} from './addresses.js';
// `shown` plain pills at once, the best first; each tier is readable out to its `reach` (metres) and pays `penalty`
// metres in the ranking, so a name 40 m away beats a bare street label 20 m away.
export const LABELS = Object.freeze({radius: 220, occluderRadius: 220, shown: 10, special: 3, specialDistance: 150, foodDistance: 85, near: 6, nearMax: 9, maxDistance: 120, lift: 5, minLift: 2.4, offset: .6, closeDistance: 2.5, api: 'https://api.openstreetmap.org/api/0.6',
  // v0.1.47: a label is decided in view space. `half` is the default usable half-width of the view in radians (the
  // app passes the real one, from the camera's field of view and the window, less room for the pill itself); a wall
  // earns a label when the part of it inside the view is at least `minAngle[tier]` degrees wide, or you are within
  // `nearMax` of the building. `walls`: at most this many outer walls per building, each at least `minWall` metres.
  // `clear`: how far a sight line must pass above a lower building in front; `top`: how far below its own roofline
  // a raised label stays. `penalty` (degrees) ranks tiers: a name beats a bare street label of the same apparent size.
  // `far`: beyond this many metres a tier is not labelled however large it looks (a bare street name on a house
  // 200 m off says nothing). `tries`/`examine` bound the line-of-sight work per building and per pick.
  far: Object.freeze({name: 220, address: 150, near: 130, inferred: 120, type: 100, street: 60}), tries: 6, examine: 40,
  half: .5, rise: .5, samples: Object.freeze([.5, .3, .7, .14, .86]), walls: 10, minWall: 4, clear: .5, top: 1.2, eye: 1.65,
  minAngle: Object.freeze({name: 1.5, address: 2, near: 2.2, inferred: 2.5, type: 3, street: 3}), penalty: Object.freeze({name: 0, address: 4, near: 6, inferred: 7, type: 11, street: 13})});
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
    // A label is not tied to the street wall (v0.1.45). `walls` lists the outer walls of the simplified footprint
    // ([ax, ay, bx, by, nx, ny], the street wall first, then longest first); the pill goes on whichever is in view.
    const walls = [[p[0], p[1], q[0], q[1], nx, ny]], sr = r.length > 12 ? simplifyRing(r, 1, 12) : r, ss = orient(sr);
    for (const e of sr.map((u, k) => {const w = sr[(k + 1) % sr.length]; return {u, w, l: Math.hypot(w[0]-u[0], w[1]-u[1])};}).filter(e => e.l >= LABELS.minWall && !(e.u === p && e.w === q)).sort((a, c) => c.l - a.l).slice(0, LABELS.walls - 1)) walls.push([e.u[0], e.u[1], e.w[0], e.w[1], ss * (e.w[1]-e.u[1]) / e.l, -ss * (e.w[0]-e.u[0]) / e.l]);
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
    out.push({id: b.id, ring: simplifyRing(b.rings[0], 1, 12), height: b.height});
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
// Which anchors to show from (x, y) looking along `heading` (v0.1.47, decided in view space). `half` is the usable
// half-width of the view in radians. For each building, each outer wall that faces you is clipped to the view; the
// label goes on the wall with the widest visible part, at the middle of that part, so a picked label is on screen
// by construction. A lower building in front does not hide a taller one: the label rises up the wall until the
// sight line clears the roof in between, and only if that would pass the wall's own top is the spot hidden.
// Best first (apparent width in degrees, less the tier's penalty), at most `shown` plus `LABELS.special` food places
// and landmarks. `trace`, when given, receives {id, name, tier, reason} for every anchor that is not shown.
const crossAt = (ax, ay, bx, by, p, q) => {
  const rx = bx-ax, ry = by-ay, sx = q[0]-p[0], sy = q[1]-p[1], den = rx*sy - ry*sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((p[0]-ax)*sy - (p[1]-ay)*sx) / den, u = ((p[0]-ax)*ry - (p[1]-ay)*rx) / den;
  return t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1 ? t : null;
};
export function visibleLabels(anchors, blockers, {x, y, heading, half = LABELS.half, rise = LABELS.rise, eye = LABELS.eye}, shown = LABELS.shown, trace = null) {
  const h = heading * Math.PI / 180, fx = Math.sin(h), fy = Math.cos(h), T = Math.tan(Math.max(.08, Math.min(1.2, half))), plain = [], far = [];
  const why = (a, reason) => trace?.push({id: a.id, name: a.name, tier: a.special || a.tier || 'name', reason});
  // Height a label at (px, py) must reach for the sight line to clear every other footprint in between (0: none).
  const needed = (a, px, py) => {
    let z = 0;
    for (const o of blockers) {
      if (o.id === a.id) continue;
      let first = null;
      for (let i = 0; i < o.ring.length; i++) {const t = crossAt(x, y, px, py, o.ring[i], o.ring[(i + 1) % o.ring.length]); if (t !== null && (first === null || t < first)) first = t;}
      if (first !== null) z = Math.max(z, eye + ((o.height ?? Infinity) + LABELS.clear - eye) / first);
    }
    return z;
  };
  const view = (px, py) => {const dx = px - x, dy = py - y; return [dx * fy - dy * fx, dx * fx + dy * fy];};
  for (const a of anchors) {
    // Food places and landmarks keep their own wall and entrance point when that is in clear view: in front, facing
    // you, inside the view, with its centre and 2 m either side along the wall all unobstructed at label height.
    if (a.special) {
      const [u, v] = view(a.x, a.y), d = Math.hypot(u, v);
      if (d <= (a.special === 'food' ? LABELS.foodDistance : LABELS.specialDistance) && v >= 2 && Math.abs(u) <= v * T && (a.x - x) * a.nx + (a.y - y) * a.ny <= 0) {
        const tx = -a.ny * 2, ty = a.nx * 2;
        if (![[a.x, a.y], [a.x + tx, a.y + ty], [a.x - tx, a.y - ty]].some(([px, py]) => needed(a, px, py) > a.z)) {far.push({...a, d, near: d}); continue;}
      }
      // Otherwise it is named like any other building, on whichever wall is in view (no pavement pin: `fallback`).
    }
    const tier = a.special ? 'name' : a.tier || 'name', min = (LABELS.minAngle[tier] ?? LABELS.minAngle.name) * Math.PI / 180;
    const own = blockers.find(o => o.id === a.id), dist = own ? ringDistance(own.ring, x, y) : Math.hypot(a.x - x, a.y - y), near = dist <= LABELS.nearMax;
    // A café named as an ordinary label (its entrance is not in view) is kept to an address's range.
    if (dist > (a.special === 'food' ? LABELS.far.address : LABELS.far[tier] ?? LABELS.far.name)) {why(a, 'too far for this kind of label'); continue;}
    const spots = []; let reason = 'faces away';
    for (const [ax, ay, bx, by, nx, ny] of a.walls || [[...a.wall, a.nx, a.ny]]) {
      if ((x - ax) * nx + (y - ay) * ny < .3) continue;
      // Clip the wall to the view: in front (v ≥ 1.5 m; 0.5 m up close) and between the left and right edges.
      const [ua, va] = view(ax, ay), [ub, vb] = view(bx, by), du = ub - ua, dv = vb - va; let t0 = .04, t1 = .96;
      for (const [c0, dc] of [[va - (near ? .5 : 1.5), dv], [va * T - ua, dv * T - du], [va * T + ua, dv * T + du]]) {
        if (Math.abs(dc) < 1e-9) {if (c0 < 0) t1 = -1; continue;}
        const t = -c0 / dc; if (dc > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      }
      if (t1 - t0 < 1e-3) {if (reason === 'faces away') reason = 'outside the view'; continue;}
      const th0 = Math.atan2(ua + t0 * du, va + t0 * dv), th1 = Math.atan2(ua + t1 * du, va + t1 * dv), width = Math.abs(th1 - th0);
      if (width < min && !near) {reason = 'too small in the view'; continue;}
      // Candidate points along the visible part, the middle bearing first, then either side of it: part of a wall
      // can be hidden by a building in front while the rest is in plain sight.
      for (const k of LABELS.samples) {
        const tm = Math.tan(th0 + (th1 - th0) * k), den = du - dv * tm, t = Math.max(t0, Math.min(t1, Math.abs(den) < 1e-9 ? t0 + (t1 - t0) * k : (va * tm - ua) / den));
        const px = ax + t * (bx - ax) + nx * LABELS.offset, py = ay + t * (by - ay) + ny * LABELS.offset;
        spots.push({px, py, d: Math.hypot(px - x, py - y), width, k});
      }
    }
    if (!spots.length) {why(a, reason); continue;}
    spots.sort((p, q) => q.width - p.width || Math.abs(p.k - .5) - Math.abs(q.k - .5));
    plain.push({...a, ...(a.special ? {fallback: true} : {}), spots, close: near, near: dist, d: spots[0].d, score: (LABELS.penalty[tier] ?? 0) - Math.min(40, spots[0].width * 180 / Math.PI) - (near ? 40 : 0)});
  }
  plain.sort((a, b) => a.score - b.score || a.d - b.d);
  const picked = []; let examined = 0;
  for (const {spots, close, ...v} of plain) {
    if (picked.length >= shown || examined >= LABELS.examine) {why(v, 'more than ' + shown + ' labels in view'); continue;}
    examined++;
    // Widest wall first; where a roof in between is in the way the label rises, up to 1.2 m below this roofline
    // and no higher than the view shows at that distance (`rise`, the tangent of the highest on-screen sight line).
    let spot = null, z = 0;
    for (const p of spots.slice(0, LABELS.tries)) {const need = needed(v, p.px, p.py), base = close ? Math.min(v.z, 1.35 + .08 * p.d, Math.max(2, (v.height || 6) - .5)) : v.z; if (need <= base) {spot = p; z = base; break;} if (need <= Math.min((v.height || 0) - LABELS.top, eye + p.d * rise)) {spot = p; z = need; break;}}
    if (!spot) {why(v, 'hidden behind another building'); continue;}
    picked.push({...v, x: spot.px, y: spot.py, d: spot.d, z});
  }
  // Landmarks before food at equal footing, then nearest; never more than LABELS.special.
  const ranked = far.sort((a, b) => (a.special === 'landmark' ? 0 : 1) - (b.special === 'landmark' ? 0 : 1) || a.d - b.d);
  for (const v of ranked.slice(LABELS.special)) why(v, 'more than ' + LABELS.special + ' places in view');
  return [...ranked.slice(0, LABELS.special), ...picked];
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

// Every building and building part near (x, y) with its EXACT outline and its height (v0.1.77), for the arrival
// flight's clearance check. `occluders` above is not fit for that: it simplifies each outline to at most twelve
// points, which is fine for deciding whether a label is hidden and can be metres out round a large or complex
// block. Nothing is left out for being low: a kiosk is still something to fly into.
export function solids(buildings, parts, x, y, radius = 260) {
  const out = [];
  for (const b of [...(buildings || []), ...(parts || [])]) {
    const [a0, c0, a1, c1] = b.bounds, ring = b.rings?.[0];
    if (!ring || ring.length < 3 || Math.hypot(Math.max(a0 - x, 0, x - a1), Math.max(c0 - y, 0, y - c1)) > radius) continue;
    out.push({ring, height: b.height || 0});
  }
  return out;
}
