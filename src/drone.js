// DRONE VIEW (v0.1.84). A look from above at wherever you are, as an aid to finding your way and to seeing how a
// place is laid out. The drone is a second viewpoint: moving it never moves you on the ground, and leaving the view
// puts you back in first person exactly where you stood. It flies level (there is no up or down), at a fixed speed.
// Everything here is pure; main.js owns the camera, the buttons and the tags' DOM.
export const DRONE = Object.freeze({
  speed: 6.7,        // m/s: 15 mph, the speed it starts at
  hold: 3,           // seconds forward is held before it begins to speed up
  ramp: 5,           // seconds it then takes to reach its top speed
  top: 2,            // top speed, as a multiple of the starting speed: 30 mph
  turn: 65,          // degrees a second while a turn key is held, as on the ground
  height: 130,       // metres above the ground, at least; higher where buildings are tall (see droneWant)
  clearance: 40,     // metres above the general skyline nearby (the height 85% of buildings are under)
  ceiling: 260,      // metres: never higher than this; what still stands taller is flown around
  under: 15,         // a building within this many metres of the drone's height, or taller, is an obstacle
  margin: 14,        // metres the drone keeps from an obstacle's outline
  column: 4,         // metres the climb into drone view keeps from any building
  rise: 2400,        // ms for the climb into drone view
  back_ms: 2600,     // ms for the fly-in back to street view
  back: 1.25,        // the camera sits this many heights behind the point it looks at: about 39 degrees down. (.85 until v0.1.86: so steep that only one or two streets were in the picture.)
  ease: 1.2,         // seconds for the height to settle when the skyline changes
  reach: 320,        // metres from the point looked at within which streets and landmarks are tagged
  streets: 22,       // street tags on screen at most
  perStreet: 3,      // tags for one street at most
  repeat: 170,       // metres between two tags of the same street
  spots: 8,          // places along one street offered for its tags; the page uses those that are on screen
  spacing: 45,       // metres between those places
  landmarks: 8,      // landmark tags at most
  names: 4           // other named buildings, when there is room
});
const RANK = {motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 4, living_street: 5, pedestrian: 5, service: 7};
// SPEEDING UP (v0.1.100), as walking does: hold forward for `hold` seconds and the drone gathers speed, smoothly, to
// `top` times its starting speed over the next `ramp` seconds. Letting go of forward, or flying backward or only
// sideways, returns it to the starting speed. `held` is how long forward has been held, in seconds.
export function droneSpeed(held = 0) {
  const t = Math.max(0, Math.min(1, (held - DRONE.hold) / DRONE.ramp)), ease = t * t * (3 - 2 * t);
  return DRONE.speed * (1 + (DRONE.top - 1) * ease);
}
// One step of level flight. `f` forward/back and `s` right/left are -1..1; `turn` is -1, 0 or 1. The step keeps count
// of how long forward has been held (`held`) and flies at the speed that gives.
export function droneStep(d, {f = 0, s = 0, turn = 0, dt = 0} = {}) {
  const held = f > 0 ? (d.held || 0) + dt : 0, speed = droneSpeed(held);
  const heading = (((d.heading + turn * DRONE.turn * dt) % 360) + 360) % 360, h = heading * Math.PI / 180, n = Math.hypot(f, s), k = n > 1 ? 1 / n : 1;
  return {...d, heading, held, speed: n ? speed : 0, x: d.x + (Math.sin(h) * f + Math.cos(h) * s) * k * speed * dt, y: d.y + (Math.cos(h) * f - Math.sin(h) * s) * k * speed * dt};
}
// How high to fly: clear of the tallest building within reach, eased so the picture does not jump.
export const droneWant = skyline => Math.min(DRONE.ceiling, Math.max(DRONE.height, (skyline || 0) + DRONE.clearance));
export function droneHeight(current, tallest, dt) {
  const want = droneWant(tallest);
  return current == null ? want : want + (current - want) * Math.exp(-dt / DRONE.ease);
}
// The general skyline around (x, y): the height 85% of the buildings within reach stand under. A lone tower does not
// lift the drone over itself; it is flown around instead (see `avoid`).
export const skylineNear = (solids, x, y, reach = 280) => {const h = []; for (const b of solids || []) {const p = b.ring?.[0]; if (p && Math.hypot(p[0] - x, p[1] - y) <= reach) h.push(b.height || 0);} if (!h.length) return 0; h.sort((a, b) => a - b); return h[Math.min(h.length - 1, Math.floor(h.length * .85))];};
// COLLISION AVOIDANCE. The drone (the camera, not the point it looks at) never enters a building that reaches its
// height, and keeps `margin` metres from its outline. A point that would be inside or too close is moved to the
// nearest spot on the outline's margin, so a drone pushed against a tower slides round it instead of stopping.
function nearestOnRing(ring, x, y) {
  let best = null, inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0, px = a[0] + dx * t, py = a[1] + dy * t, d = Math.hypot(x - px, y - py);
    if (!best || d < best.d) best = {d, px, py};
    if ((b[1] > y) !== (a[1] > y) && x < (a[0] - b[0]) * (y - b[1]) / (a[1] - b[1]) + b[0]) inside = !inside;
  }
  return best && {...best, inside};
}
export function avoid(point, solids, height, margin = DRONE.margin) {
  let {x, y} = point, moved = false;
  for (let pass = 0; pass < 3; pass++) {
    let pushed = false;
    for (const b of solids || []) {
      if (!b.ring || b.ring.length < 3 || (b.height || 0) < height - DRONE.under) continue;
      const n = nearestOnRing(b.ring, x, y); if (!n || (!n.inside && n.d >= margin)) continue;
      // Out along the line from the outline to the point (or through the outline, from inside).
      let ux = x - n.px, uy = y - n.py; const l = Math.hypot(ux, uy); if (l < 1e-6) {ux = 1; uy = 0;} else {ux /= l; uy /= l;} if (n.inside) {ux = -ux; uy = -uy;}
      x = n.px + ux * (margin + .01); y = n.py + uy * (margin + .01); pushed = moved = true;
    }
    if (!pushed) break;
  }
  return {x, y, moved};
}
// The point the drone looks at, given where the camera is: the inverse of droneEye.
export function droneFocus(eye, heading, height) {const h = heading * Math.PI / 180, back = height * DRONE.back; return {x: eye.x + Math.sin(h) * back, y: eye.y + Math.cos(h) * back};}
// One step of flight with avoidance. Where the step is blocked (the push out of the margin undoes most of it), the
// drone slides along the outline instead, keeping to the side it first took, so it goes round a tower and carries on.
export function droneFly(d, input, solids, height = d.height) {
  const m = droneStep(d, input), e0 = droneEye({...d, height}), e1 = droneEye({...m, height}); let eye = avoid(e1, solids, height);
  if (!eye.moved) return {...m, height, dodging: false, slide: 0};
  const vx = e1.x - e0.x, vy = e1.y - e0.y, want = Math.hypot(vx, vy); let slide = d.slide || 0;
  if (want > 1e-6 && Math.hypot(eye.x - e0.x, eye.y - e0.y) < want * .6) {
    const nx = eye.x - e1.x, ny = eye.y - e1.y, nl = Math.hypot(nx, ny) || 1, tx = -ny / nl, ty = nx / nl, along = tx * vx + ty * vy;
    if (!slide) slide = Math.abs(along) > want * .05 ? Math.sign(along) : 1;
    eye = avoid({x: eye.x + tx * slide * want, y: eye.y + ty * slide * want}, solids, height);
  }
  return {...m, ...droneFocus(eye, m.heading, height), height, dodging: true, slide};
}
// The climb into drone view, 0..1: from your own eyes straight up to the drone's place. `start` and `end` are
// {x, y, z}; so are the two points looked at. Smooth at both ends.
export function riseView(u, from, to) {const t = Math.max(0, Math.min(1, u)), k = t * t * (3 - 2 * t), mix = (a, b) => ({x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k}); return {eye: mix(from.eye, to.eye), look: mix(from.look, to.look), done: t >= 1};}
// Where the camera is: behind the point looked at, on the reverse of the heading.
export function droneEye(d) {const h = d.heading * Math.PI / 180, back = d.height * DRONE.back; return {x: d.x - Math.sin(h) * back, y: d.y - Math.cos(h) * back, z: d.height};}
// Street tags: for each named street within reach of (x, y), up to `per` points along it at least `apart` metres
// from each other, each with the street's direction there so the tag can lie along it. Bigger roads first, then
// nearer. `streetSpots` is the same with more, closer points: candidates, of which the page shows the ones on screen.
export const streetSpots = (roads, x, y) => streetTags(roads, x, y, {max: 400, per: DRONE.spots, apart: DRONE.spacing});
export function streetTags(roads, x, y, {reach = DRONE.reach, max = DRONE.streets, per = DRONE.perStreet, apart = DRONE.repeat} = {}) {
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
    for (const c of list) {if (kept.length >= per) break; if (kept.every(k => Math.hypot(k.x - c.x, k.y - c.y) >= apart)) kept.push(c);}
    const rank = Math.min(...list.map(c => c.rank)); kept.forEach((c, n) => out.push({...c, rank, order: n}));
  }
  return out.sort((a, b) => a.order - b.order || a.rank - b.rank || a.d - b.d).slice(0, max);
}
// Landmark tags from the building labels around the point: landmarks first (a public venue or notable sight), then
// a few other named buildings. Addresses and types are not names and are left out.
export function landmarkTags(anchors, x, y, {reach = DRONE.reach} = {}) {
  const seen = new Set(), major = [], named = [];
  for (const a of anchors || []) {
    // A name borrowed from a shop or office mapped inside (it has a `nameBasis`) is not the building's own.
    const name = a.title || a.name; if (!name || (a.tier && a.tier !== 'name') || a.special === 'food' || (a.special !== 'landmark' && a.nameBasis)) continue;
    const key = a.buildingId ?? a.id ?? name; if (seen.has(key) || seen.has(name)) continue;
    const d = Math.hypot(a.x - x, a.y - y); if (d > reach) continue; seen.add(key); seen.add(name);
    (a.special === 'landmark' ? major : named).push({id: key, name, sub: (a.sub || '').length > 32 ? '' : a.sub || '', x: a.x, y: a.y, z: (a.height || a.z || 6) + 4, d, major: a.special === 'landmark'});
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
