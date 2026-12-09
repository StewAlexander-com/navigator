// Small pleasures (v0.1.71), kept pure so they can be tested: the arrival fly-in's camera path, the footstep
// rhythm, and the passport of stamps. None adds a control; each rides on something the walker already does.
export const ARRIVAL = Object.freeze({ms: 2600, height: 190, back: 60});
const ease = u => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;   // slow, fast, slow
// The camera during an arrival, u from 0 (bird's eye) to 1 (standing in the street). Returns how high the eye is,
// how far behind the landing spot it hangs, and where it looks: at the spot itself from above, swinging up to the
// street ahead as it comes down. `eye` is the standing eye height in metres.
export function arrivalView(u, eye = 1.65) {
  const k = ease(Math.max(0, Math.min(1, u)));
  return {height: eye + (ARRIVAL.height - eye) * (1 - k), back: ARRIVAL.back * (1 - k), ahead: 20 * k, lookHeight: eye * k, done: u >= 1};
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
// A stamp's tilt, the same every time for the same place: between -9 and 9 degrees.
export const stampTilt = id => {let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 19) - 9;};
