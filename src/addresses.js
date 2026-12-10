// Building labels beyond names (v0.1.44): what OSM says a building is, its street address, and, only under strict
// rules, an address or street inferred from its neighbours. Everything here is pure and offline; the online
// cross-check at the bottom runs only when a label is opened and keeps nothing.
//
// Label tiers, best first: an OSM name (or brand/operator), an OSM address (the building's own tags, or address nodes
// inside its footprint), an inferred house number, a building type, and last an inferred street with no number.
// Inferred labels are always marked as inferred and say what they were inferred from.
export const ADDRESS = Object.freeze({
  nodeReach: 2,        // an address node counts for a footprint that contains it or whose outline is within 2 m
  roadReach: 40,       // a building "fronts" the named street nearest its outline, within 40 m…
  clearBy: 20,         // …only when the next differently named street is at least 20 m further from the outline…
  clearRatio: 1.6,     // …and at least 1.6× as far (corner lots and block-filling buildings stay unlabelled)…
  outline: 48,         // …measured from up to 48 outline corners; a named service alley is never the address street
  rowReach: 60,        // buildings within 60 m of a street are in that street's row
  minArea: 30,         // sheds and garages are not addressable
  maxGap: 60,          // an inferred number sits within 60 m of each numbered neighbour…
  gapRatio: 2.5,       // …and its two gaps differ by at most this factor
  maxStep: 50,
  // Which inferences are shown. The 98 % bar is about the inference given the data that is available: when OSM
  // holds the run of neighbours the rule needs, the missing number follows from it. Whether OSM's own numbers are
  // right is not this rule's question; the online check on tap is where that gets tested. Both are on, and every
  // inferred label is marked. scripts/address-check.mjs measures both on any saved square.
  infer: Object.freeze({numbers: true, streets: true}),
  // Address registers (v0.1.50, via overture.js). A register point inside a footprint gives that building its
  // number. A point outside every footprint goes to one building only under the two rules in attachRegister
  // (`frontReach`, `nearReach`, `nearClear`), and is marked approximate.
  // A dataset is used in a square only if it passes there: with at least `minOverlap` buildings that OpenStreetMap
  // also numbers, it must agree on `agree` of them; with fewer, datasets known to be badly placed (`distrust`,
  // measured: under 35 % agreement in Toronto, São Paulo and Mexico City) are refused and others need `insideShare`
  // of their points to sit on a footprint.
  nearReach: 30, nearClear: 1.5, frontReach: 8, minOverlap: 12, agree: .6, insideShare: .5, distrust: /^(ca\/countrywide|br\/|mx\/)/i,
  // Datasets measured at 90 % agreement or better where they could be checked (Mebane, Utrecht, Sydney, Paris):
  // their points on a footprint count as that building's even in a square with too little OSM to check.
  trust: /^(National Address Database$|BAG|au\/|fr\/)/i,
  // Fetch a register for a square only when fewer than this share of its addressable buildings have a number.
  enough: .9,
  // Weakness of a building by what is known of its number: 0 a number from OSM or a register point on the building,
  // up to 1 for nothing at all. An area's score is the mean, as a percentage; lower is better.
  weakness: Object.freeze({osm: 0, node: 0, register: 0, near: .25, inferred: .4, street: .8, none: 1}),
  nominatim: 'https://nominatim.openstreetmap.org/reverse',
  timeoutMs: 8000,
  extract: 220
});
const FOOT = new Set(['footway', 'path', 'steps', 'cycleway', 'bridleway', 'pedestrian', 'track', 'corridor', 'platform']);
const SHORT = {st: 'street', str: 'street', ave: 'avenue', av: 'avenue', blvd: 'boulevard', rd: 'road', dr: 'drive', ln: 'lane', ct: 'court', pl: 'place', hwy: 'highway', pkwy: 'parkway', cir: 'circle', ter: 'terrace', sq: 'square', trl: 'trail', n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest'};
// Street names compare by their words, with common abbreviations spelled out: "S. Main St." equals "South Main Street".
export const normStreet = name => String(name || '').toLowerCase().replace(/[.,']/g, '').split(/[\s-]+/).filter(Boolean).map(w => SHORT[w] || w).join(' ');
const pretty = v => {const s = String(v).split(';')[0].replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1);};
const clip = (v, n = 80) => String(v).trim().slice(0, n);
// A number with no street in OSM reads "No. 200", not a bare "200".
// Registers often shout street names ("ELIZABETH Lane"); a word in capitals is put in title case.
export const tidyStreet = s => String(s || '').split(' ').map(w => w.length > 2 && w === w.toUpperCase() && /[A-Z]/.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : w).join(' ');
// Several unrelated numbers on one building read "261 High Street +5", the count after the street.
export const addressText = a => {if (!a) return ''; const m = String(a.num).match(/^(.*) \+(\d+)$/), num = m ? m[1] : a.num, more = m ? ` +${m[2]}` : ''; return num && !a.street ? `No. ${num}${more}` : [num, a.street].filter(Boolean).join(' ') + more;};

// A building's own address tags. A street with no house number is not an address.
export function buildingAddress(tags) {
  const num = clip(tags['addr:housenumber'] || '', 24);
  return num ? {num, street: clip(tags['addr:street'] || tags['addr:place'] || ''), src: 'osm'} : null;
}
// What OSM says the building is when it has no name: {title} from a brand or operator, {type} from its use or type.
const GENERIC = new Set(['yes', 'building', 'no', 'unclassified', 'roof', 'part']);
export function describeTags(tags) {
  const title = clip(tags.brand || tags.operator || '');
  let type = '';
  for (const [key, suffix] of [['amenity', ''], ['shop', ' shop'], ['office', ' office'], ['tourism', ''], ['leisure', ''], ['craft', ''], ['healthcare', ''], ['man_made', '']]) {
    const v = tags[key];
    if (!v || v === 'no') continue;
    type = v === 'yes' ? pretty(key) : pretty(v) + suffix; break;
  }
  if (!type && tags.building && !GENERIC.has(String(tags.building).toLowerCase())) type = pretty(tags.building);
  return title || type ? {...(title ? {title} : {}), ...(type ? {type: clip(type, 40)} : {})} : null;
}
// Address nodes ({x, y, num, street}) from GeoJSON features, or straight from a raw Overpass/OSM response.
export function addressPoints(features, local) {
  const out = [];
  for (const f of features) {
    if (f.geometry?.type !== 'Point' || !f.properties?.['addr:housenumber']) continue;
    const [x, y] = local(f.geometry.coordinates), a = buildingAddress(f.properties);
    if (a && Number.isFinite(x) && Number.isFinite(y)) out.push({x, y, num: a.num, street: a.street});
  }
  return out;
}
export const addressPointsRaw = (raw, local) => addressPoints((raw?.elements || []).filter(e => e.type === 'node' && e.tags && Number.isFinite(e.lat) && Number.isFinite(e.lon)).map(e => ({geometry: {type: 'Point', coordinates: [e.lon, e.lat]}, properties: e.tags})), local);

const inRing = (r, x, y) => {let inside = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {const a = r[j], b = r[i]; if ((a[1] > y) !== (b[1] > y) && x < (b[0]-a[0]) * (y-a[1]) / (b[1]-a[1]) + a[0]) inside = !inside;} return inside;};
const segDist = (p, q, x, y) => {const dx = q[0]-p[0], dy = q[1]-p[1], l = dx*dx + dy*dy || 1, t = Math.max(0, Math.min(1, ((x-p[0])*dx + (y-p[1])*dy) / l)); return Math.hypot(x-p[0]-t*dx, y-p[1]-t*dy);};
const areaOf = r => Math.abs(r.reduce((s, a, i) => {const b = r[(i + 1) % r.length]; return s + a[0]*b[1] - b[0]*a[1];}, 0)) / 2;
const whole = n => /^\d{1,6}$/.test(n) ? Number(n) : null;

// Which footprint each point sits on: Map(building → points); points on none get `loose = true`.
function pointsOnFootprints(buildings, points, reach = ADDRESS.nodeReach) {
  const cell = 64, grid = new Map(), key = (i, j) => `${i}:${j}`, found = new Map();
  for (const b of buildings) for (let i = Math.floor((b.bounds[0] - ADDRESS.nodeReach) / cell); i <= Math.floor((b.bounds[2] + ADDRESS.nodeReach) / cell); i++) for (let j = Math.floor((b.bounds[1] - ADDRESS.nodeReach) / cell); j <= Math.floor((b.bounds[3] + ADDRESS.nodeReach) / cell); j++) {const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b);}
  for (const p of points) {
    let best = null, bd = reach;
    for (const b of grid.get(key(Math.floor(p.x / cell), Math.floor(p.y / cell))) || []) {
      const [a0, c0, a1, c1] = b.bounds;
      if (p.x < a0 - bd || p.x > a1 + bd || p.y < c0 - bd || p.y > c1 + bd) continue;
      const r = b.rings[0];
      if (inRing(r, p.x, p.y)) {best = b; break;}
      for (let k = 0; k < r.length; k++) {const d = segDist(r[k], r[(k + 1) % r.length], p.x, p.y); if (d < bd) {bd = d; best = b;}}
    }
    p.loose = !best;
    if (best) {if (!found.has(best)) found.set(best, []); found.get(best).push(p);}
  }
  return found;
}
// One address from the points on a building. One number: that number. Several on one street: the range
// ("101–109"); otherwise the first and a count.
function addressFrom(list, src) {
  const distinct = [...new Map(list.map(p => [`${p.num}|${normStreet(p.street)}`, p])).values()];
  const first = distinct[0], sameStreet = distinct.every(p => normStreet(p.street) === normStreet(first.street)), nums = distinct.map(p => whole(p.num));
  let num = first.num;
  if (distinct.length > 1) num = sameStreet && nums.every(v => v !== null) ? `${Math.min(...nums)}–${Math.max(...nums)}` : `${first.num} +${distinct.length - 1}`;
  // `all` keeps every number behind a range or a count, for comparing sources.
  return {num, street: first.street, src, ...(distinct.length > 1 ? {count: distinct.length, all: distinct.map(p => p.num)} : {})};
}
// OSM address nodes onto footprints. A building's own tags always win.
function attachNodes(buildings, points) {
  if (!points.length) return 0;
  let n = 0;
  for (const [b, list] of pointsOnFootprints(buildings, points)) {
    if (b.addr && b.addr.src === 'osm') continue;
    b.addr = addressFrom(list, 'node'); n++;
  }
  return n;
}
// Distance from a point to a footprint, and whether the nearest outline point lies along a wall (`inner`) rather
// than at a corner: a point in front of a house projects onto its front wall, and onto its neighbour's corner.
const frontage = (b, x, y) => {
  const r = b.rings[0];
  if (inRing(r, x, y)) return {d: 0, inner: true};
  let d = Infinity, inner = false;
  for (let k = 0; k < r.length; k++) {
    const p = r[k], q = r[(k + 1) % r.length], dx = q[0]-p[0], dy = q[1]-p[1], l = dx*dx + dy*dy || 1, u = ((x-p[0])*dx + (y-p[1])*dy) / l, t = Math.max(0, Math.min(1, u)), e = Math.hypot(x-p[0]-t*dx, y-p[1]-t*dy);
    if (e < d) {d = e; inner = u > .08 && u < .92;}
  }
  return {d, inner};
};
// Do a building's OSM address and the register points on it name the same number? Numbers compare without case or
// spaces ("12 bis" is "12bis"); a building with several numbers matches on any of them, or on a range that holds one.
const squash = v => String(v).toLowerCase().replace(/\s+/g, '');
const sameNumber = (addr, list) => {
  const mine = (addr.all || String(addr.num).split(/[;,]/)).map(squash), theirs = list.map(p => squash(p.num));
  if (mine.some(v => theirs.includes(v))) return true;
  const ints = theirs.map(whole).filter(v => v !== null), span = v => {const m = String(v).match(/^(\d+)[-–](\d+)$/); return m ? [+m[1], +m[2]] : whole(v) !== null ? [whole(v), whole(v)] : null;};
  const spans = mine.map(span).filter(Boolean);
  if (spans.some(([lo, hi]) => ints.some(v => v >= lo && v <= hi))) return true;
  return ints.length > 1 && spans.some(([lo, hi]) => lo >= Math.min(...ints) && hi <= Math.max(...ints));
};
// Register points onto footprints. OSM's own numbers are never replaced; they are the yardstick each dataset is
// checked against in this square, separately for points on a building and for points beside one. Returns
// [{dataset, points, used, why, agree, overlap, inside, near, nearAgree, nearOverlap}] for the card and diagnostics.
//
// A point strictly inside a footprint is that building's. A point outside every footprint belongs to a building
// only when one of these holds, and is then marked approximate:
//   - it is within `frontReach` of the building, in front of one of its walls rather than off a corner, and no other
//     footprint has it in front of a wall within a metre of that distance (a door point on a terraced street);
//   - it is within `nearReach` and no other footprint is within 1.5× that distance or 3 m more (a parcel or drive
//     point on a detached lot).
function attachRegister(buildings, points) {
  const report = [];
  if (!points.length) return report;
  const byDataset = new Map(), cell = 64, grid = new Map(), key = (i, j) => `${i}:${j}`, reach = ADDRESS.nearReach;
  for (const p of points) {const k = p.dataset || 'unnamed'; if (!byDataset.has(k)) byDataset.set(k, []); byDataset.get(k).push(p);}
  for (const b of buildings) for (let i = Math.floor((b.bounds[0] - reach) / cell); i <= Math.floor((b.bounds[2] + reach) / cell); i++) for (let j = Math.floor((b.bounds[1] - reach) / cell); j <= Math.floor((b.bounds[3] + reach) / cell); j++) {const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b);}
  const owner = p => {
    const near = [];
    for (const b of grid.get(key(Math.floor(p.x / cell), Math.floor(p.y / cell))) || []) {
      if (p.x < b.bounds[0] - reach || p.x > b.bounds[2] + reach || p.y < b.bounds[1] - reach || p.y > b.bounds[3] + reach) continue;
      const f = frontage(b, p.x, p.y); if (f.d <= reach) near.push({b, ...f});
    }
    if (!near.length) return null;
    near.sort((a, c) => a.d - c.d);
    const [first, ...rest] = near;
    if (first.d <= ADDRESS.frontReach && first.inner && !rest.some(o => o.inner && o.d <= first.d + 1)) return first;
    const clear = Math.max(first.d * ADDRESS.nearClear, first.d + 3);
    return rest.some(o => o.d <= clear) ? null : first;
  };
  const known = b => b.addr && ['osm', 'node'].includes(b.addr.src) && b.addr.num, addressable = b => (b.area ?? areaOf(b.rings[0])) >= ADDRESS.minArea && b.style?.kind !== 5;
  for (const [dataset, list] of byDataset) {
    const on = pointsOnFootprints(buildings, list, 0), entry = {dataset, points: list.length, used: false, why: '', agree: 0, overlap: 0, inside: 0, near: 0, nearAgree: 0, nearOverlap: 0};
    report.push(entry);
    for (const [b, pts] of on) if (known(b)) {entry.overlap++; if (sameNumber(b.addr, pts)) entry.agree++;}
    // Points beside a building: the closest owned point per building.
    const beside = new Map();
    for (const p of list) {if (!p.loose) continue; const o = owner(p); if (o && addressable(o.b) && !on.has(o.b) && (!beside.has(o.b) || o.d < beside.get(o.b).d)) beside.set(o.b, {p, d: o.d});}
    for (const [b, {p}] of beside) if (known(b)) {entry.nearOverlap++; if (sameNumber(b.addr, [p])) entry.nearAgree++;}
    const share = list.filter(p => !p.loose).length / list.length;
    if (entry.overlap >= ADDRESS.minOverlap) {
      if (entry.agree / entry.overlap < ADDRESS.agree) {entry.why = `agrees with OpenStreetMap on only ${entry.agree} of ${entry.overlap} buildings here`; continue;}
    } else if (ADDRESS.distrust.test(dataset)) {entry.why = 'known to be loosely placed, and too few OpenStreetMap numbers here to check it'; continue;}
    else if (share < ADDRESS.insideShare && !ADDRESS.trust.test(dataset)) entry.loose = true;
    entry.used = true;
    const about = p => ({dataset, ...(p.postcode ? {postcode: p.postcode} : {}), ...(p.city ? {city: p.city} : {})});
    // Points on a footprint. When most of a dataset's points miss the footprints (parcel or kerb points) and there
    // is too little OSM here to check it, even the ones that land on a building are only approximate.
    for (const [b, pts] of on) {
      if (b.addr) continue;
      b.addr = {...addressFrom(pts.map(p => ({...p, street: tidyStreet(p.street)})), entry.loose ? 'near' : 'register'), ...about(pts[0]), ...(entry.loose ? {metres: 0} : {})};
      entry.inside++;
    }
    // Points beside a building, unless this dataset's beside-points are measurably wrong here.
    if (entry.nearOverlap >= ADDRESS.minOverlap && entry.nearAgree / entry.nearOverlap < ADDRESS.agree) {entry.nearWhy = `points beside buildings agree with OpenStreetMap on only ${entry.nearAgree} of ${entry.nearOverlap} here`; continue;}
    for (const [b, {p, d}] of beside) {
      if (b.addr) continue;
      b.addr = {num: p.num, street: tidyStreet(p.street), src: 'near', metres: Math.round(d), ...about(p)};
      entry.near++;
    }
  }
  return report;
}
// How well an area's buildings are numbered: {buildings, numbered, share, weakness (0–100, lower is better), by}.
// Sheds, garages and anything under 30 m² are not counted: they have no address to find.
export function addressScore(buildings) {
  const by = {osm: 0, node: 0, register: 0, near: 0, inferred: 0, street: 0, none: 0}; let total = 0, sum = 0;
  for (const b of buildings) {
    if ((b.area ?? areaOf(b.rings[0])) < ADDRESS.minArea || b.style?.kind === 5) continue;
    const k = b.addr ? b.addr.src : 'none'; by[k] = (by[k] || 0) + 1; total++; sum += ADDRESS.weakness[k] ?? 1;
  }
  const numbered = by.osm + by.node + by.register + by.near + by.inferred;
  return {buildings: total, numbered, share: total ? numbered / total : 1, weakness: total ? Math.round(1000 * sum / total) / 10 : 0, by};
}
// Ways that share a name and meet end to end become one street, so a block split at a junction still orders its row.
function chains(roads) {
  const named = roads.filter(r => r.name && !FOOT.has(r.highway) && r.points?.length > 1).map(r => ({name: r.name, norm: normStreet(r.name), points: r.points.slice(), service: r.highway === 'service'}));
  const same = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1]) < .6;
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) {
      const a = named[i], b = named[j];
      if (a.norm !== b.norm) continue;
      const a0 = a.points[0], a1 = a.points.at(-1), b0 = b.points[0], b1 = b.points.at(-1);
      let pts = null;
      if (same(a1, b0)) pts = a.points.concat(b.points.slice(1));
      else if (same(a1, b1)) pts = a.points.concat(b.points.slice(0, -1).reverse());
      else if (same(a0, b1)) pts = b.points.concat(a.points.slice(1));
      else if (same(a0, b0)) pts = b.points.slice().reverse().concat(a.points.slice(1));
      if (!pts) continue;
      a.points = pts; a.service = a.service && b.service; named.splice(j, 1); merged = true; break outer;
    }
  }
  for (const c of named) {
    const xs = c.points.map(p => p[0]), ys = c.points.map(p => p[1]);
    c.bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    c.along = [0]; for (let i = 1; i < c.points.length; i++) c.along.push(c.along[i - 1] + Math.hypot(c.points[i][0]-c.points[i-1][0], c.points[i][1]-c.points[i-1][1]));
  }
  return named;
}
// Nearest point of a street to (x, y): {d, t (metres along), side (±1)}; null beyond `reach`.
function project(c, x, y, reach) {
  const [a0, c0, a1, c1] = c.bounds;
  if (x < a0 - reach || x > a1 + reach || y < c0 - reach || y > c1 + reach) return null;
  let best = null;
  for (let i = 1; i < c.points.length; i++) {
    const p = c.points[i - 1], q = c.points[i], dx = q[0]-p[0], dy = q[1]-p[1], l = dx*dx + dy*dy;
    if (!l) continue;
    const u = Math.max(0, Math.min(1, ((x-p[0])*dx + (y-p[1])*dy) / l)), d = Math.hypot(x-p[0]-u*dx, y-p[1]-u*dy);
    if (d <= reach && (!best || d < best.d)) best = {d, t: c.along[i - 1] + u * Math.sqrt(l), side: Math.sign(dx * (y-p[1]) - dy * (x-p[0])) || 1};
  }
  return best;
}
// The street a building fronts: {chain, d, t, side, clear, hits}. Distance is from the building's outline, so a
// block-filling building that touches three streets fronts none of them clearly; position along the street and the
// side come from the building's centre. `clear` is false on corner lots and wherever a second, differently named
// street is nearly as close; only clear fronts are ever used for an inferred label.
function frontOf(b, streets) {
  const x = (b.bounds[0] + b.bounds[2]) / 2, y = (b.bounds[1] + b.bounds[3]) / 2, r = b.rings[0], every = Math.max(1, Math.ceil(r.length / ADDRESS.outline));
  let best = null, other = Infinity;
  const hits = [];
  for (const c of streets) {
    const h = project(c, x, y, ADDRESS.rowReach + Math.max(b.bounds[2] - b.bounds[0], b.bounds[3] - b.bounds[1]));
    if (!h) continue;
    let d = h.d;
    for (let i = 0; i < r.length; i += every) {const e = project(c, r[i][0], r[i][1], d); if (e && e.d < d) d = e.d;}
    if (d <= ADDRESS.rowReach) hits.push({chain: c, d, t: h.t, side: h.side});
  }
  for (const h of hits) if (!best || h.d < best.d) best = h;
  if (!best) return null;
  for (const h of hits) if (h.chain.norm !== best.chain.norm && h.d < other) other = h.d;
  return {...best, hits, clear: !best.chain.service && best.d <= ADDRESS.roadReach && other >= best.d + ADDRESS.clearBy && other >= best.d * ADDRESS.clearRatio};
}
// Addresses for every building that can honestly have one. Safe to call again when more address nodes arrive:
// earlier inferences are dropped and redone. Returns counts by source.
//
// A house number is inferred only when all of this holds: the building clearly fronts one named street; the buildings
// on either side of it in that street's row (same side, in order along the street, sheds and garages not counted, corner
// buildings counted so they block) both carry whole-number OSM addresses on that same street; those two numbers
// differ by exactly two steps; a third numbered neighbour next along confirms the step; the spacing is regular; and
// neither that number nor a loose address node is already nearby. The number is then the one missing from the run.
export function attachAddresses(buildings, points = [], roads = [], {numbers = ADDRESS.infer.numbers, streets: streetOnly = ADDRESS.infer.streets, register = []} = {}) {
  for (const b of buildings) if (b.addr && !['osm', 'node'].includes(b.addr.src)) delete b.addr;
  for (const b of buildings) b.area ??= areaOf(b.rings[0]);
  const stats = {tagged: 0, nodes: attachNodes(buildings, points), inferred: 0, streets: 0};
  for (const b of buildings) if (b.addr?.src === 'osm') stats.tagged++;
  stats.register = attachRegister(buildings, register);
  if (!numbers && !streetOnly) {stats.score = addressScore(buildings); return stats;}
  const streets = chains(roads), rows = new Map(), taken = new Set();
  for (const b of buildings) {
    if (b.addr && whole(b.addr.num) !== null) taken.add(`${whole(b.addr.num)}|${normStreet(b.addr.street)}`);
    b.area ??= areaOf(b.rings[0]);
    const front = frontOf(b, streets);
    if (!front || b.area < ADDRESS.minArea || b.style?.kind === 5) continue;
    b.front = front;
    // In the row of its own street, and of any other street nearly as close (so a corner building blocks both rows).
    for (const h of front.hits) {
      if (h.d > front.d + ADDRESS.clearBy) continue;
      const k = `${streets.indexOf(h.chain)}:${h.side}`;
      if (!rows.has(k)) rows.set(k, []);
      rows.get(k).push({b, t: h.t, own: h.chain === front.chain && front.clear});
    }
  }
  for (const p of points) if (whole(p.num) !== null) taken.add(`${whole(p.num)}|${normStreet(p.street)}`);
  const loose = points.filter(p => p.loose);
  const numbered = (e, norm) => e && e.b.addr && ['osm', 'node', 'register'].includes(e.b.addr.src) && normStreet(e.b.addr.street) === norm ? whole(e.b.addr.num) : null;
  for (const [k, row] of numbers ? rows : []) {
    const chain = streets[Number(k.split(':')[0])];
    row.sort((a, b) => a.t - b.t);
    for (let i = 1; i < row.length - 1; i++) {
      const u = row[i];
      if (u.b.addr || !u.own) continue;
      const a = numbered(row[i - 1], chain.norm), c = numbered(row[i + 1], chain.norm);
      if (a === null || c === null || (c - a) % 2 || c === a) continue;
      const step = (c - a) / 2, ga = u.t - row[i - 1].t, gc = row[i + 1].t - u.t;
      if (Math.abs(step) > ADDRESS.maxStep || ga > ADDRESS.maxGap || gc > ADDRESS.maxGap || Math.max(ga, gc) > ADDRESS.gapRatio * Math.max(1, Math.min(ga, gc))) continue;
      const before = numbered(row[i - 2], chain.norm), after = numbered(row[i + 2], chain.norm);
      if (!(before !== null && a - before === step) && !(after !== null && after - c === step)) continue;
      const num = a + step, x = (u.b.bounds[0] + u.b.bounds[2]) / 2, y = (u.b.bounds[1] + u.b.bounds[3]) / 2;
      if (num <= 0 || taken.has(`${num}|${chain.norm}`) || loose.some(p => Math.hypot(p.x - x, p.y - y) < 30)) continue;
      u.b.addr = {num: String(num), street: row[i - 1].b.addr.street || chain.name, src: 'inferred', basis: [String(a), String(c)]};
      taken.add(`${num}|${chain.norm}`); stats.inferred++;
    }
  }
  // Street only: a building with no address that clearly fronts one named street.
  for (const b of buildings) {
    if (streetOnly && b.front?.clear && !b.addr) {b.addr = {num: '', street: b.front.chain.name, src: 'street'}; stats.streets++;}
    delete b.front;
  }
  stats.score = addressScore(buildings);
  return stats;
}
// Names a building can borrow when it has none of its own (v0.1.50). A type is an attribute, never a name: a
// building tagged only building=school is an unnamed school. But OSM often holds the name one step away: on a place
// mapped as a point inside the building (a shop, a clinic), or on the grounds the building stands in (a school or
// hospital site). `namedThings` collects both from GeoJSON features or raw OSM elements; `attachNames` gives each
// unnamed building `poi` ({name, count, type}) or `site` ({name, type}).
const POI_KEYS = ['amenity', 'shop', 'office', 'tourism', 'craft', 'healthcare'], NOT_A_PLACE = /^(parking|parking_space|parking_entrance|bicycle_parking|motorcycle_parking|bench|waste_basket|recycling|vending_machine|atm|toilets|post_box|telephone|fountain|drinking_water|shelter|bicycle_rental|charging_station|taxi|information|artwork|viewpoint|picnic_site|clock)$/;
const SITE = /^(school|university|college|kindergarten|hospital|clinic|place_of_worship|monastery|library|townhall|courthouse|police|fire_station|prison|community_centre|social_facility|research_institute|marketplace|museum|hotel|zoo|theme_park|mall|stadium|sports_centre)$/;
const placeType = t => {for (const k of [...POI_KEYS, 'leisure']) if (t[k] && t[k] !== 'yes' && t[k] !== 'no') return pretty(t[k]); return '';};
export function namedThings(items) {
  const pois = [], sites = [];
  for (const {point, ring, tags} of items) {
    const name = clip(tags?.name || ''); if (!name) continue;
    if (point) {if (POI_KEYS.some(k => tags[k] && !NOT_A_PLACE.test(tags[k])) && pois.length < 3000) pois.push({x: point[0], y: point[1], name, type: placeType(tags)});}
    else if (ring && ring.length > 2 && !tags.building && [...POI_KEYS, 'leisure'].some(k => SITE.test(tags[k] || '')) && sites.length < 400) {
      const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
      sites.push({ring, bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], area: areaOf(ring), name, type: placeType(tags)});
    }
  }
  return {pois, sites};
}
export const namedThingsFromFeatures = (features, local) => namedThings(features.map(f => f.geometry?.type === 'Point' ? {point: local(f.geometry.coordinates), tags: f.properties} : f.geometry?.type === 'Polygon' ? {ring: f.geometry.coordinates[0].slice(0, -1).map(local), tags: f.properties} : f.geometry?.type === 'MultiPolygon' ? {ring: f.geometry.coordinates[0][0].slice(0, -1).map(local), tags: f.properties} : null).filter(Boolean));
export const namedThingsRaw = (raw, local) => namedThings((raw?.elements || []).map(e => !e.tags ? null : e.type === 'node' && Number.isFinite(e.lat) ? {point: local([e.lon, e.lat]), tags: e.tags} : e.type === 'way' && e.geometry?.length > 3 ? {ring: e.geometry.filter(Boolean).slice(0, -1).map(p => local([p.lon, p.lat])), tags: e.tags} : null).filter(Boolean));
export function attachNames(buildings, {pois = [], sites = []} = {}) {
  let named = 0;
  for (const b of buildings) {delete b.poi; delete b.site;}
  for (const [b, list] of pointsOnFootprints(buildings, pois.map(p => ({...p})), 0)) {
    if (b.name || b.place) continue;
    const distinct = [...new Map(list.map(p => [p.name, p])).values()];
    b.poi = {name: distinct[0].name, count: distinct.length, type: distinct.length === 1 ? distinct[0].type : ''}; named++;
  }
  const bySize = sites.slice().sort((a, c) => a.area - c.area);
  for (const b of buildings) {
    if (b.name || b.place || b.poi) continue;
    const x = (b.bounds[0] + b.bounds[2]) / 2, y = (b.bounds[1] + b.bounds[3]) / 2;
    const site = bySize.find(s => x >= s.bounds[0] && x <= s.bounds[2] && y >= s.bounds[1] && y <= s.bounds[3] && inRing(s.ring, x, y));
    if (site) {b.site = {name: site.name, type: site.type}; named++;}
  }
  return named;
}
const guess0 = a => a.src === 'inferred' || a.src === 'near';
// The label for a building, or null when nothing is known: {name, sub, tier, title, address, basis, nameBasis, type}. `tier` is one of
// name, address, near (an address point beside the building), inferred, type, street.
// The town or district a point is in, for the header when you arrive by coordinates (v0.1.88). One reverse lookup,
// at district zoom; '' when it fails or says nothing.
export const localityOf = a => a ? (a.city || a.town || a.village || a.hamlet || a.municipality || a.suburb || a.neighbourhood || a.city_district || a.county || a.state_district || a.state || '') : '';
export async function localityAt(lat, lng, fetcher = fetch) {
  try {const r = await fetcher(`${ADDRESS.nominatim}?format=jsonv2&addressdetails=1&zoom=14&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`, {signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer'}); return r.ok ? localityOf((await r.json()).address) : '';}
  catch {return '';}
}
export function buildingLabel(b) {
  const a = b.addr, address = a && a.src !== 'street' ? addressText(a) : '', type = b.what?.type || '';
  const own = b.place?.name || b.name || '', borrowed = own ? '' : b.poi ? b.poi.name + (b.poi.count > 1 ? ` +${b.poi.count - 1}` : '') : b.site?.name || '', named = own || borrowed || b.what?.title || '';
  // Where a borrowed name came from; a brand or operator standing in for a name says so too.
  const nameBasis = own ? '' : b.poi ? (b.poi.count > 1 ? `${b.poi.count} places mapped inside this building; the building itself has no name in OpenStreetMap.` : 'A place mapped inside this building; the building itself has no name in OpenStreetMap.') : b.site ? `The ${(b.site.type || 'site').toLowerCase()} grounds this building stands in; the building itself has no name in OpenStreetMap.` : named ? 'The brand or operator tagged on this building; it has no name in OpenStreetMap.' : '';
  const via = a?.dataset ? `${a.dataset}, via Overture Maps` : 'an address register';
  const basis = a?.src === 'register' ? (a.count ? `${a.count} address points inside this building, from ${via}. OpenStreetMap has no number for it.` : `An address point inside this building, from ${via}. OpenStreetMap has no number for it.`) : a?.src === 'near' ? `Approximate: the nearest address point${a.metres ? `, ${a.metres} m from this building` : ''} (${via}). It may belong to a neighbour.` : a?.src === 'inferred' ? `Inferred from its neighbours, numbers ${a.basis[0]} and ${a.basis[1]} on the same side of the street. Not in OpenStreetMap.` : a?.src === 'street' ? 'Inferred: the only named street this building fronts. OpenStreetMap has no house number for it.' : a?.src === 'node' ? (a.count ? `${a.count} OpenStreetMap address points inside this building.` : 'An OpenStreetMap address point inside this building.') : '';
  // `title` heads the card. Only a name or an address goes there: a type or a street is an attribute of an unnamed building.
  const shared = {title: named || (a && a.src !== 'street' ? (guess0(a) ? `≈ ${address}` : address) : type ? `Unnamed ${type.charAt(0).toLowerCase()}${type.slice(1)}` : 'Unnamed building'), nameBasis, address: a ? addressText(a) : '', src: a?.src || null, basis, type, ...(a ? {num: a.num, street: a.street, ...(a.all ? {all: a.all} : {})} : {}), ...(a?.postcode || a?.city ? {postal: [a.city, a.postcode].filter(Boolean).join(' ')} : {})};
  const guess = a?.src === 'inferred' || a?.src === 'near';
  if (named) return {name: named, sub: guess ? `≈ ${address}` : address || type || b.poi?.type || b.site?.type || '', tier: 'name', ...shared};
  if (guess) return {name: `≈ ${address}`, sub: type, tier: a.src === 'near' ? 'near' : 'inferred', ...shared};
  if (address) return {name: address, sub: type, tier: 'address', ...shared};
  if (type) return {name: type, sub: a?.src === 'street' ? a.street : '', tier: 'type', ...shared};
  if (a?.src === 'street') return {name: a.street, sub: '', tier: 'street', ...shared};
  return null;
}

// ---- Online cross-check, on demand only. Nothing here caches: results live in the open card and go with it.
// One reverse lookup at the building. Nominatim answers with the nearest mapped object, which may be a neighbour or
// the street, so the result carries how far away it is and which OSM element it is.
export async function reverseLookup([lng, lat], signal, fetcher = fetch) {
  if (![lng, lat].every(Number.isFinite)) throw new Error('No position for this building.');
  const url = `${ADDRESS.nominatim}?format=jsonv2&addressdetails=1&zoom=18&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}`;
  const response = await fetcher(url, {signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', headers: {'Accept-Language': globalThis.navigator?.language || 'en'}});
  if (!response.ok) throw new Error(`Nominatim returned ${response.status}.`);
  const hit = await response.json(), a = hit?.address;
  if (!a) return null;
  const street = a.road || a.pedestrian || a.footway || a.path || '', M = 111319.49;
  const metres = Number.isFinite(+hit.lat) && Number.isFinite(+hit.lon) ? Math.hypot((+hit.lon - lng) * M * Math.cos(lat * Math.PI / 180), (+hit.lat - lat) * M) : null;
  return {num: clip(a.house_number || '', 24), street: clip(street), name: clip(hit.name || ''), kind: [hit.category, hit.type].filter(v => v && v !== 'yes').map(pretty).join(' · '),
    place: clip([a.city || a.town || a.village || a.hamlet || a.municipality, a.state, a.postcode].filter(Boolean).join(', '), 120), element: hit.osm_type && hit.osm_id ? `${hit.osm_type}/${hit.osm_id}` : null, metres,
    // Nominatim's bounding box for the object ([south, north, west, east]) holding the point means it is this building, however far its centre is.
    inside: Array.isArray(hit.boundingbox) && hit.boundingbox.length === 4 && lat >= +hit.boundingbox[0] && lat <= +hit.boundingbox[1] && lng >= +hit.boundingbox[2] && lng <= +hit.boundingbox[3] && ['building', 'amenity', 'shop', 'office', 'tourism', 'leisure', 'place'].includes(hit.category)};
}
// How the online answer bears on the label: {verdict, text}. verdict: confirmed, street (street agrees, no number to
// compare), differs, nearby (Nominatim only knows a neighbour), found (the label had no address to check), none.
export function compareAddress(label, found, ids = null) {
  if (!found || (!found.num && !found.street)) return {verdict: 'none', text: 'Nominatim has no address at this spot.'};
  // "This building" is claimed only when Nominatim names the same map element. A bounding box that holds the point
  // (`inside`) only means the answer is not a neighbour: no claim and no warning.
  const theirs = [found.num, found.street].filter(Boolean).join(' '), same = [].concat(ids || []).includes(found.element), close = same || found.inside === true || found.metres === null || found.metres <= 12;
  const where = same ? ' (this building)' : '';
  const mine = label?.street ? normStreet(label.street) : '', streetOk = !!mine && mine === normStreet(found.street);
  // A building with several numbers ("261 +5", "209–213") is confirmed by any one of them.
  const squash = v => String(v).toLowerCase().replace(/\s+/g, ''), n = whole(found.num), [lo, hi] = String(label?.num || '').split('–').map(v => whole(v.trim()));
  const numOk = !!label?.num && !!found.num && (squash(label.num) === squash(found.num) || (label.all || []).some(v => squash(v) === squash(found.num)) || (lo !== null && hi !== null && hi !== undefined && n !== null && n >= lo && n <= hi));
  if (!label?.address) return {verdict: 'found', text: `Nominatim reports ${theirs}${where}${close ? '' : `, about ${Math.round(found.metres)} m away`}.`};
  if (numOk && (streetOk || !mine)) return {verdict: 'confirmed', text: `Confirmed: Nominatim also reports ${theirs}${where}.`};
  // Something else some metres off (a neighbour, or the road itself) is not a disagreement about this building:
  // Nominatim has nothing for it, and the card says what is nearest.
  if (!close) return streetOk && !label.num ? {verdict: 'street', text: found.num ? `Street confirmed. The nearest number Nominatim knows is ${found.num}, about ${Math.round(found.metres)} m away; it may be a neighbour's.` : `Street confirmed: ${found.street}. Nominatim has no house number here either.`}
    : {verdict: 'nearby', text: `Nominatim has no address for this building. The nearest it knows is ${theirs}${/^Highway/.test(found.kind || '') ? ' (a road)' : ''}, about ${Math.round(found.metres)} m away.`};
  if (label.num && found.num) return {verdict: 'differs', text: `Differs: Nominatim reports ${theirs}${where}.`};
  if (streetOk) return {verdict: 'street', text: found.num ? `Street confirmed. Nominatim gives the number as ${found.num}${where}.` : `Street confirmed: ${found.street}. Nominatim has no house number here either.`};
  return {verdict: 'differs', text: `Differs: Nominatim reports ${theirs}${where}.`};
}
// A short Wikipedia summary for an OSM `wikipedia` tag ("en:Title"): {text, url}, or null.
export async function wikiSummary(tag, signal, fetcher = fetch) {
  const [lang, title] = String(tag || '').includes(':') ? String(tag).split(/:(.+)/) : ['en', String(tag || '')];
  if (!/^[a-z]{2,3}(-[a-z]{2,8})?$/.test(lang) || !title) return null;
  const response = await fetcher(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, {signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'});
  if (!response.ok) return null;
  const page = await response.json(), text = String(page.description || '').trim();
  return text ? {text: clip(text.charAt(0).toUpperCase() + text.slice(1), ADDRESS.extract), url: page.content_urls?.desktop?.page || null} : null;
}
