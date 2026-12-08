// Staying on the road (v0.1.62). In manual mode a walker used to drift off the carriageway at every bend, because
// "forward" meant "along the camera heading" and nothing else. Now, while you are on a road:
//  - going forward steers gently along the road and eases you toward its centre line, so it carries you round bends;
//  - a step that would take you off every road surface is not taken: the page asks first ("Go off road?").
//    Yes: you walk freely until you step back onto a road. No: you are put back on the centre line, facing along it.
// Pure: the page passes its roads and the move it wants to make.
export const FOLLOW = Object.freeze({
  assist: 55,     // degrees: steer only while the heading is within this of the road's direction
  steer: 50,      // degrees per second of steering
  centre: 1.1,    // metres per second of drift toward the centre line while going forward
  margin: .5,     // metres beyond the half width that still count as the road
  rearm: .3       // metres inside the surface before an off-road walker counts as back on a road
});
const delta = (a, b) => ((b - a + 540) % 360) - 180;
// The road under (x, y): among the surfaces that hold the point, the one running closest to `heading`; with none,
// the nearest surface. {on, d (metres from the centre line), half, px, py (centre-line point), along (the road's
// direction nearest the heading, degrees), over (metres past the surface), road} or null with no roads.
export function roadAt(roads, x, y, heading = 0) {
  let best = null;
  for (const road of roads || []) {
    const p = road.points, half = (road.width || 6) / 2 + FOLLOW.margin; if (!p || p.length < 2) continue;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; if (!l) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)), px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(x - px, y - py), over = Math.max(0, d - half);
      if (best && over > best.over + 1e-9) continue;
      const fwd = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360, turn = Math.abs(delta(heading, fwd)), along = turn <= 90 ? fwd : (fwd + 180) % 360, off = Math.min(turn, 180 - turn);
      // On a surface: prefer the road you are facing along, then the nearer centre line. Off every surface: the nearest.
      if (!best || over < best.over - 1e-9 || (over === 0 ? off < best.off - 1e-9 || (off === best.off && d < best.d) : d < best.d)) best = {on: over === 0, d, half, px, py, along, off, over, road};
    }
  }
  return best;
}
// One movement step. `state` ({off}) is kept by the page. `from` is where you stand ({x, y, heading}), `to` where the
// keys would take you ({x, y}); `forward`: moving forward with no sideways input; `turning`: a turn key is held.
// Returns {x, y, heading} to apply, plus `ask: {x, y, heading}` (where "No" puts you) when the step would leave the
// road, or `rejoined: road` when an off-road walker steps back onto one.
export function followStep(state, roads, from, to, {forward = false, turning = false, dt = 0} = {}) {
  const free = {x: to.x, y: to.y, heading: from.heading};
  if (state.off) {
    const at = roadAt(roads, to.x, to.y, from.heading);
    if (at?.on && at.d <= at.half - FOLLOW.rearm) {state.off = false; return {...free, rejoined: at.road};}
    return free;
  }
  const here = roadAt(roads, from.x, from.y, from.heading);
  // Not on a road to begin with (a start in a park, a place with no roads): nothing to stay on.
  if (!here?.on) {state.off = true; return free;}
  const next = roadAt(roads, to.x, to.y, from.heading);
  if (!next?.on) return {x: from.x, y: from.y, heading: from.heading, ask: {x: here.px, y: here.py, heading: here.along}};
  let {x, y} = to, heading = from.heading;
  if (forward && !turning && next.off <= FOLLOW.assist) {
    const turn = delta(heading, next.along), limit = FOLLOW.steer * dt; heading += Math.max(-limit, Math.min(limit, turn));
    const pull = Math.min(FOLLOW.centre * dt, next.d); if (next.d > 1e-6) {x += (next.px - x) / next.d * pull; y += (next.py - y) / next.d * pull;}
  }
  return {x, y, heading};
}
