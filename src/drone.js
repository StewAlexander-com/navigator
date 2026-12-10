// DRONE VIEW (v0.1.84). A look from above at wherever you are, as an aid to finding your way and to seeing how a
// place is laid out. The drone is a second viewpoint: moving it never moves you on the ground, and leaving the view
// puts you back in first person exactly where you stood. It flies level (there is no up or down), at a fixed speed.
// Everything here is pure; main.js owns the camera, the buttons and the tags' DOM.
export const DRONE = Object.freeze({
  speed: 6.7,        // m/s: 15 mph
  turn: 65,          // degrees a second while a turn key is held, as on the ground
  height: 130,       // metres above the ground, at least; higher where buildings are tall (see droneHeight)
  clearance: 50,     // metres above the tallest building nearby
  ceiling: 420,      // metres: never higher than this
  back: .85,         // the camera sits this many heights behind the point it looks at, so the view is oblique (about 50 degrees down)
  ease: 1.2,         // seconds for the height to settle when the skyline changes
  reach: 320,        // metres from the point looked at within which streets and landmarks are tagged
  streets: 22,       // street tags on screen at most
  perStreet: 3,      // tags for one street at most
  repeat: 170,       // metres between two tags of the same street
  landmarks: 8,      // landmark tags at most
  names: 4           // other named buildings, when there is room
});
const RANK = {motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 4, living_street: 5, pedestrian: 5, service: 7};
// One step of level flight. `f` forward/back and `s` right/left are -1..1; `turn` is -1, 0 or 1.
export function droneStep(d, {f = 0, s = 0, turn = 0, dt = 0} = {}) {
  const heading = (((d.heading + turn * DRONE.turn * dt) % 360) + 360) % 360, h = heading * Math.PI / 180, n = Math.hypot(f, s), k = n > 1 ? 1 / n : 1;
  return {...d, heading, x: d.x + (Math.sin(h) * f + Math.cos(h) * s) * k * DRONE.speed * dt, y: d.y + (Math.cos(h) * f - Math.sin(h) * s) * k * DRONE.speed * dt};
}
// How high to fly: clear of the tallest building within reach, eased so the picture does not jump.
export const droneWant = tallest => Math.min(DRONE.ceiling, Math.max(DRONE.height, (tallest || 0) + DRONE.clearance));
export function droneHeight(current, tallest, dt) {
  const want = droneWant(tallest);
  return current == null ? want : want + (current - want) * Math.exp(-dt / DRONE.ease);
}
export const tallestNear = (solids, x, y, reach = 200) => {let top = 0; for (const b of solids || []) {const p = b.ring?.[0] || b.points?.[0]; if (p && Math.hypot(p[0] - x, p[1] - y) <= reach + 80) top = Math.max(top, b.height || b.top || 0);} return top;};
// Where the camera is: behind the point looked at, on the reverse of the heading.
export function droneEye(d) {const h = d.heading * Math.PI / 180, back = d.height * DRONE.back; return {x: d.x - Math.sin(h) * back, y: d.y - Math.cos(h) * back, z: d.height};}
// Street tags: for each named street within reach of (x, y), up to `perStreet` points along it at least `repeat`
// apart, each with the street's direction there so the tag can lie along it. Bigger roads first, then nearer.
export function streetTags(roads, x, y, {reach = DRONE.reach, max = DRONE.streets} = {}) {
  const byName = new Map();
  for (const road of roads || []) {
    const p = road.points; if (!road.name || !p || p.length < 2 || !(road.highway in RANK)) continue;
    for (let i = 0; i < p.length - 1; i++) {
      const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2, d = Math.hypot(mx - x, my - y), len = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
      if (d > reach || len < 4) continue;
      let list = byName.get(road.name); if (!list) byName.set(road.name, list = []);
      list.push({name: road.name, x: mx, y: my, dx: (p[i + 1][0] - p[i][0]) / len, dy: (p[i + 1][1] - p[i][1]) / len, d, rank: RANK[road.highway]});
    }
  }
  const out = [];
  for (const list of byName.values()) {
    list.sort((a, b) => a.d - b.d); const kept = [];
    for (const c of list) {if (kept.length >= DRONE.perStreet) break; if (kept.every(k => Math.hypot(k.x - c.x, k.y - c.y) >= DRONE.repeat)) kept.push(c);}
    const rank = Math.min(...list.map(c => c.rank)); kept.forEach((c, n) => out.push({...c, rank, order: n}));
  }
  return out.sort((a, b) => a.order - b.order || a.rank - b.rank || a.d - b.d).slice(0, max);
}
// Landmark tags from the building labels around the point: landmarks first (a public venue or notable sight), then
// a few other named buildings. Addresses and types are not names and are left out.
export function landmarkTags(anchors, x, y, {reach = DRONE.reach} = {}) {
  const seen = new Set(), major = [], named = [];
  for (const a of anchors || []) {
    const name = a.title || a.name; if (!name || (a.tier && a.tier !== 'name') || a.special === 'food') continue;
    const key = a.buildingId ?? a.id ?? name; if (seen.has(key) || seen.has(name)) continue;
    const d = Math.hypot(a.x - x, a.y - y); if (d > reach) continue; seen.add(key); seen.add(name);
    (a.special === 'landmark' ? major : named).push({id: key, name, sub: a.sub || '', x: a.x, y: a.y, z: (a.height || a.z || 6) + 4, d, major: a.special === 'landmark'});
  }
  const near = (a, b) => a.d - b.d;
  return [...major.sort(near).slice(0, DRONE.landmarks), ...named.sort(near).slice(0, DRONE.names)];
}
// The angle, in degrees, at which a tag lies along its street on screen, kept upright: between -90 and 90.
export function screenAngle(a, b) {let t = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; if (t > 90) t -= 180; if (t <= -90) t += 180; return t;}
// Keep the tags that do not overlap one already kept. Each is its bounding box on screen {x, y, w, h} (centre and
// size); order is priority. Returns the kept indexes.
export function separate(boxes, pad = 6) {
  const kept = [];
  boxes.forEach((b, i) => {if (kept.every(k => {const o = boxes[k]; return Math.abs(o.x - b.x) >= (o.w + b.w) / 2 + pad || Math.abs(o.y - b.y) >= (o.h + b.h) / 2 + pad;})) kept.push(i);});
  return kept;
}
