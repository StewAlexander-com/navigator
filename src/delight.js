// Small pleasures (v0.1.71), kept pure so they can be tested: the arrival fly-in's camera path, the footstep
// rhythm, and the passport of stamps. None adds a control; each rides on something the walker already does.
// v0.1.72, after watching v0.1.71 frame by frame: it began looking straight down from 190 m, which reads as a
// flat plan of grey roofs with no horizon, and its cubic ease barely moved for the first third. It now begins as an
// aerial view: high and well behind the spot, looking down at about 45 degrees so the neighbourhood is seen in
// perspective, turned a little to one side, and it comes round and down in one continuous sweep.
// v0.1.73: the last stretch flew through the building behind you, because "behind" was taken from the way you face,
// and you face the place you asked for, usually across the street. The approach now comes in ALONG THE ROAD you land
// on (`approach`, chosen by the page), where there is open air down to street level, and turns to your heading as it
// lands. With no road under you it falls back to the side-on swing.
export const ARRIVAL = Object.freeze({ms: 4400, height: 150, back: 150, swing: 32});   // v0.1.76: 4.4 s, was 3.0 s
const ease = u => .5 - Math.cos(Math.PI * u) / 2;   // moving from the first frame, gentle at both ends
// The camera during an arrival, u from 0 (aerial) to 1 (standing in the street). Returns how high the eye is, how
// far behind the landing spot it hangs, how far its bearing is swung to the side (degrees, added to the heading for
// the camera's position only), and where it looks: at the landing spot from the air, lifting to the street ahead as
// it comes down. The height falls a little faster than the distance closes, so the last moments run along the
// street, not down onto it. `eye` is the standing eye height in metres.
export function arrivalView(u, eye = 1.65) {
  const c = Math.max(0, Math.min(1, u)), k = ease(c), drop = Math.pow(1 - k, 1.5);
  // `ahead` only sets the direction of view (the page looks from the camera toward a point that far along your
  // heading), so it grows in step with `back` shrinking and the view turns evenly to face the way you will walk.
  return {height: eye + (ARRIVAL.height - eye) * drop, back: ARRIVAL.back * (1 - k), swing: ARRIVAL.swing * (1 - k), ahead: ARRIVAL.back * k, lookHeight: eye * k, done: u >= 1};
}
// Footsteps: a rise and fall of the eye of two centimetres, one per step, with the cadence capped so a run does not
// rattle. `phase` advances with distance walked; `level` eases in when moving and out when still.
export const STEP = Object.freeze({rise: .02, stride: .75, cadence: 2.2});
export function footstep(state, metres, dt) {
  const moving = metres > 1e-4, steps = Math.min(metres / STEP.stride, STEP.cadence * dt);
  state.phase = ((state.phase || 0) + steps * Math.PI) % (Math.PI * 2);
  state.level = Math.max(0, Math.min(1, (state.level || 0) + (moving ? dt * 4 : -dt * 3)));
  return Math.abs(Math.sin(state.phase)) * STEP.rise * state.level;
}
// The passport: one stamp per named place, the first time its card is opened. Kept on this device only.
export const PASSPORT = Object.freeze({key: 'navigator-passport', max: 400});
export function readPassport(storage) {
  try {const list = JSON.parse(storage?.getItem(PASSPORT.key) || '[]'); return Array.isArray(list) ? list.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string').slice(0, PASSPORT.max) : [];} catch {return [];}
}
// Adds a stamp unless the place already has one. Returns {stamps, stamp, fresh}: `fresh` is true the first time.
export function stampPassport(storage, {id, name, place = '', lat = null, lng = null}, now = new Date()) {
  const stamps = readPassport(storage), had = stamps.find(s => s.id === id);
  if (had) return {stamps, stamp: had, fresh: false};
  const round = v => Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null;
  const stamp = {id: String(id), name: String(name).slice(0, 80), place: String(place).slice(0, 60), lat: round(lat), lng: round(lng), date: now.toISOString().slice(0, 10)};
  const next = [stamp, ...stamps].slice(0, PASSPORT.max);
  try {storage?.setItem(PASSPORT.key, JSON.stringify(next));} catch {/* Private mode or a full store: the stamp shows now and is not kept. */}
  return {stamps: next, stamp, fresh: true};
}
// The bearing the fly-in comes in on, in degrees: along the road you land on, in whichever of its two directions
// is nearer the way you face (so the turn at the end is the smaller one); null with no road, for the swing above.
export function approachBearing(roadAlong, heading) {
  if (!Number.isFinite(roadAlong)) return null;
  const turn = Math.abs(((roadAlong - heading + 540) % 360) - 180);
  return turn <= 90 ? roadAlong : (roadAlong + 180) % 360;
}
// A stamp's tilt, the same every time for the same place: between -9 and 9 degrees.
export const stampTilt = id => {let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 19) - 9;};

// v0.1.74: a survey before landing, and a flight that never passes through a building.
//
// SURVEY. The arrival now holds in the air first, circling the landing spot slowly at the aerial distance, so the
// area can be looked over: its streets, open ground, and what stands where. Any key or a tap starts the landing;
// left alone it lands by itself after `max` seconds.
export const SURVEY = Object.freeze({rate: 9, max: 14, clearance: 40});
// The camera while surveying, `seconds` in: on a circle of radius ARRIVAL.back round the spot, `height` up, looking
// at the spot. `bearing` is the direction from the camera to the spot, in degrees.
export const surveyView = (seconds, from = 0, height = ARRIVAL.height) => ({bearing: (from + SURVEY.rate * Math.max(0, seconds)) % 360, back: ARRIVAL.back, height});
// How high to survey from: the usual height, or `clearance` metres above the tallest building near the spot.
export const surveyHeight = blockers => Math.max(ARRIVAL.height, ...(blockers || []).map(b => (b.height || 0) + SURVEY.clearance));

// CLEARANCE. The page knows the outline and height of every building near the spot. A flight is a list of camera
// positions; it is clear when none is inside an outline (or within `margin` of one) below that building's top
// plus `margin`.
export const CLEAR = Object.freeze({margin: 2.5, samples: 120, step: 1});
const inside = (ring, x, y) => {let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;} return c;};
const near = (ring, x, y, d) => {for (let i = 0; i < ring.length; i++) {const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy))); if (Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) < d) return true;} return false;};
export const hits = (point, blockers, margin = CLEAR.margin) => (blockers || []).some(b => point.z < (b.height || 0) + margin && b.ring?.length > 2 && (inside(b.ring, point.x, point.y) || near(b.ring, point.x, point.y, margin)));
// The camera on the way down: u from 0 (where the survey left it: `from` bearing, `height`) to 1 (standing at the
// spot). It swings round to the `approach` bearing early, so the low part of the flight is straight along it, and
// `reach` (0-1) shortens how far back it hangs: 1 is the long glide, 0 comes straight down.
export function descentView(u, {from = 0, approach = 0, height = ARRIVAL.height, reach = 1} = {}, eye = 1.65) {
  const v = arrivalView(u, eye), k = 1 - v.back / ARRIVAL.back, turn = ((from - approach + 540) % 360) - 180;
  return {...v, height: eye + (height - eye) * Math.pow(1 - k, 1.5), back: v.back * (reach + (1 - reach) * Math.pow(1 - k, 4)), bearing: (approach + turn * Math.pow(1 - k, 2) + 360) % 360};
}
// The flight as points no more than `step` metres apart: the curve is sampled, and each stretch between samples
// is filled in, so nothing thinner than the margin can slip between two checks.
const pathOf = (spot, plan, eye) => {
  const at = i => {const v = descentView(i / CLEAR.samples, plan, eye), b = v.bearing * Math.PI / 180; return {x: spot.x - Math.sin(b) * v.back, y: spot.y - Math.cos(b) * v.back, z: v.height};}, out = [at(0)];
  for (let i = 1; i <= CLEAR.samples; i++) {const p = out[out.length - 1], q = at(i), n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / CLEAR.step)); for (let k = 1; k <= n; k++) out.push({x: p.x + (q.x - p.x) * k / n, y: p.y + (q.y - p.y) * k / n, z: p.z + (q.z - p.z) * k / n});}
  return out;
};
// Chooses the way down from where the survey is (`from` bearing, `height`) to `spot`: the first of these that is
// clear of every building, in order of how good it looks: along the road you land on (the direction nearer your
// heading, then the other), then every 30 degrees round, each as a long glide; then the same again coming in
// steeper; and last, straight down onto the spot, which is a road and so open above. Returns the plan with
// `clear` (false only if even the straight drop is obstructed, which the page then cuts to).
export function planDescent(spot, {from = 0, height = ARRIVAL.height, heading = 0, road = null, blockers = []} = {}, eye = 1.65) {
  const first = approachBearing(road, heading), bearings = [];
  if (first !== null) bearings.push(first, (first + 180) % 360);
  for (let k = 0; k < 12; k++) bearings.push((heading + 180 + k * 30) % 360);
  for (const reach of [1, .55, .25]) for (const approach of bearings) {
    const plan = {from, approach, height, reach};
    if (!pathOf(spot, plan, eye).some(p => hits(p, blockers))) return {...plan, clear: true};
  }
  const drop = {from, approach: first ?? heading, height, reach: 0};
  return {...drop, clear: !pathOf(spot, drop, eye).some(p => hits(p, blockers))};
}
