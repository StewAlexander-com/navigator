// Measured building facts (v0.1.58). OpenStreetMap seldom says how tall a building is or what it is: in Mebane, NC
// every outline is `building=yes` with no levels. Overture Maps publishes the same OSM outlines joined with a roof
// height estimated from aerial imagery (and a floor count, where anyone recorded one), keyed by the OSM way id, so a
// building here can be matched exactly, with no guessing by position. Heights are estimates, not surveys.
export const MEASURED = Object.freeze({
  timeoutMs: 3000,                 // the scene is not held longer than this for them
  min: 2, max: 400,                // metres; anything outside is ignored
  // An untyped, detached footprint this small and this low, in a square of mostly small footprints, is a house.
  home: Object.freeze({area: 300, height: 9, gap: 1}),
  // Smaller and lower than this, it is a shed or garage, and does not make the house beside it one of a row.
  outbuilding: Object.freeze({area: 50, height: 4.5}),
  roofAllowance: 1.2, storey: 2.9, otherStorey: 3.6,
  // A house's walls per storey (v0.1.59): its measured height includes the roof, which is drawn on top of the walls.
  wall: Object.freeze([2.6, 3.1]),
  // A building with no measurement takes after its measured neighbours: the nearest `k` within `reach` metres, when
  // at least `enough` of them were measured and `share` of those are houses.
  neighbours: Object.freeze({k: 6, reach: 150, enough: 4, share: .66})
});
// Storeys for a measured height: a house's height includes its roof.
export const storeys = (height, home) => Math.max(1, Math.round((height - (home ? MEASURED.roofAllowance : 0)) / (home ? MEASURED.storey : MEASURED.otherStorey)));
// True when no other building (sheds aside) comes within `gap` metres of this one's outline: a free-standing
// building, not one of a row. Bounding boxes only rule pairs out; streets are rarely square to the grid, and the
// boxes of two separate houses on a slanted street overlap, so near pairs are settled outline to outline.
const segPoint = (p, a, b) => {const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);};
const ringGap = (r, s) => {let d = Infinity; for (const [u, v] of [[r, s], [s, r]]) for (const p of u) for (let i = 0; i < v.length; i++) d = Math.min(d, segPoint(p, v[i], v[(i + 1) % v.length])); return d;};
function detached(b, all, gap) {
  const [a0, c0, a1, c1] = b.bounds;
  for (const o of all) {
    if (o === b || o.part || (o.area ?? Infinity) < MEASURED.outbuilding.area) continue;
    const [x0, y0, x1, y1] = o.bounds;
    if (x0 - a1 < gap && a0 - x1 < gap && y0 - c1 < gap && c0 - y1 < gap && (!b.rings?.[0] || !o.rings?.[0] || ringGap(b.rings[0], o.rings[0]) < gap)) return false;
  }
  return true;
}
// Applies facts ({id → {height, floors}}) to parsed buildings, before anything is drawn. Only untagged values change:
// a height or type OpenStreetMap states always wins. Returns counts for the diagnostics.
export function applyMeasured(buildings, facts, {prior = false} = {}) {
  const out = {buildings: buildings.length, matched: 0, heights: 0, homes: 0, outbuildings: 0, neighbours: 0};
  for (const b of buildings) {
    const f = facts.get(b.id); if (!f || b.part) continue;
    out.matched++;
    const h = Number(f.height), known = Number.isFinite(h) && h >= MEASURED.min && h <= MEASURED.max;
    if (!b.heightDefault || !known || b.hasParts) continue;
    b.height = Math.round(h * 10) / 10; b.heightDefault = false; b.measured = true; out.heights++;
    const style = b.style || {}, open = style.open && !style.kind;
    if (open && prior && (b.area ?? Infinity) < MEASURED.outbuilding.area && h <= MEASURED.outbuilding.height) {style.kind = 5; style.evidence = 'measured height'; out.outbuildings++;}
    else if (open && prior && (b.area ?? Infinity) <= MEASURED.home.area && h <= MEASURED.home.height && detached(b, buildings, MEASURED.home.gap)) {style.kind = 1; style.evidence = 'measured height'; out.homes++;}
    const floors = Number(f.floors) >= 1 ? Math.round(f.floors) : storeys(h, style.kind === 1);
    // A house is drawn as walls with a roof on top, so its walls stop a roof's height below the measurement and
    // each storey is an ordinary one: before, a 5.2 m bungalow was one 5.2 m storey with stretched windows.
    if (style.kind === 1 && !style.shape) b.height = Math.round(Math.max(floors * MEASURED.wall[0], Math.min(floors * MEASURED.wall[1], h - MEASURED.roofAllowance)) * 10) / 10;
    style.floorHeight = Math.max(2.4, Math.min(6, Math.round(b.height / floors * 10) / 10)); if (style.shape) style.tagged = true;
    b.style = style;
  }
  // The imagery misses some buildings (104 West Graham Street in Mebane is one). A small, free-standing, untyped
  // building left without a measurement, among measured houses, is drawn as one of them at their median height.
  const N = MEASURED.neighbours, centre = b => [(b.bounds[0] + b.bounds[2]) / 2, (b.bounds[1] + b.bounds[3]) / 2], known = buildings.filter(b => b.measured).map(b => ({b, c: centre(b)}));
  if (prior && known.length >= N.enough) for (const b of buildings) {
    if (b.measured || !b.heightDefault || b.part || b.hasParts || !b.style?.open || b.style.kind || (b.area ?? Infinity) > MEASURED.home.area) continue;
    const c = centre(b), near = known.map(k => ({k, d: Math.hypot(k.c[0] - c[0], k.c[1] - c[1])})).filter(n => n.d <= N.reach).sort((p, q) => p.d - q.d).slice(0, N.k);
    const homes = near.filter(n => n.k.b.style?.kind === 1);
    if (near.length < N.enough || homes.length / near.length < N.share || !detached(b, buildings, MEASURED.home.gap)) continue;
    const like = homes.map(n => n.k.b).sort((p, q) => p.height - q.height)[homes.length >> 1];
    b.height = like.height; b.heightDefault = false; b.style.kind = 1; b.style.evidence = 'measured neighbours'; b.style.floorHeight = like.style.floorHeight; out.neighbours++;
  }
  return out;
}
