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
export const ARRIVAL = Object.freeze({ms: 3000, height: 150, back: 150, swing: 32});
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
