// Staying on the road (v0.1.62; rewritten v0.1.68). In manual mode, while you are on a road:
//  - going forward moves you ALONG THE ROAD, not along the camera: the road's centre line is treated as a curve
//    measured by distance travelled, and each step advances you that distance along it, round any bend, hairpin or
//    roundabout, and on through the join onto the next road. Your sideways offset decays toward the centre line and
//    your heading turns toward a point a few metres ahead on the curve, so the view sweeps round bends smoothly;
//  - a step that would take you off every road surface is not taken: the page asks first ("Go off road?").
//    That only happens when you mean it: a turn key held, a drag, or facing well across the road.
// The first version steered the heading toward the nearest segment at a fixed rate and still moved along the
// camera, so a tight bend or a corner sharper than its 55° limit walked you off the outside of the curve.
// Pure: the page passes its roads and the move it wants to make.
export const FOLLOW = Object.freeze({
  assist: 75,     // degrees: follow the road while the heading is within this of its direction
  look: 6,        // metres ahead on the curve that the heading aims at
  turn: 6,        // per second: how fast the heading closes on that aim (1 - e^(-turn·dt) each step)
  settle: .6,     // seconds: time constant of the sideways drift to the centre line
  join: 1.5,      // metres: how close another road's vertex must be to the end of this one to continue onto it
  bend: 120,      // degrees: the sharpest turn taken onto a continuing road
  margin: .5,     // metres beyond the half width that still count as the road
  rearm: .3       // metres inside the surface before an off-road walker counts as back on a road
});
const delta = (a, b) => ((b - a + 540) % 360) - 180;
const bearing = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360;
const halfOf = road => (road.width || 6) / 2 + FOLLOW.margin;
const closed = road => {const p = road.points; return p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < .5;};
// The nearest point of one road's centre line: {i (segment), t (0-1 along it), px, py, d}.
function locate(road, x, y) {
  let best = null; const p = road.points;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; if (!l) continue;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)), px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(x - px, y - py);
    if (!best || d < best.d) best = {i: i - 1, t, px, py, d};
  }
  return best;
}
// The road under (x, y): among the surfaces that hold the point, the one running closest to `heading`; with none,
// the nearest surface. {on, d (metres from the centre line), half, px, py (centre-line point), along (the road's
// direction nearest the heading, degrees), off (degrees between the heading and the road), over (metres past the
// surface), road, i, t, dir (+1 when `along` runs with the way's point order)} or null with no roads.
export function roadAt(roads, x, y, heading = 0) {
  let best = null;
  for (const road of roads || []) {
    const p = road.points, half = halfOf(road); if (!p || p.length < 2) continue;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; if (!l) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)), px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(x - px, y - py), over = Math.max(0, d - half);
      if (best && over > best.over + 1e-9) continue;
      const fwd = bearing(a, b), turn = Math.abs(delta(heading, fwd)), dir = turn <= 90 ? 1 : -1, along = dir > 0 ? fwd : (fwd + 180) % 360, off = Math.min(turn, 180 - turn);
      // On a surface: prefer the road you are facing along, then the nearer centre line. Off every surface: the nearest.
      if (!best || over < best.over - 1e-9 || (over === 0 ? off < best.off - 1e-9 || (off === best.off && d < best.d) : d < best.d)) best = {on: over === 0, d, half, px, py, along, off, over, road, i: i - 1, t, dir};
    }
  }
  return best;
}
// Where this road leads at its end: the way that leaves a vertex within `join` metres of `end` with the smallest
// turn from `heading` (a street split into several ways, a road meeting a roundabout). The same name counts for 25°.
function continuation(roads, from, end, heading) {
  let best = null;
  for (const road of roads || []) {
    const p = road.points; if (road === from || !p || p.length < 2) continue;
    for (let k = 0; k < p.length; k++) {
      if (Math.hypot(p[k][0] - end[0], p[k][1] - end[1]) > FOLLOW.join) continue;
      for (const [to, i, t, dir] of [[k + 1, k, 0, 1], [k - 1, k - 1, 1, -1]]) {
        if (to < 0 || to >= p.length) continue;
        const turn = Math.abs(delta(heading, bearing(p[k], p[to]))); if (turn > FOLLOW.bend) continue;
        const score = turn - (road.name && road.name === from.name ? 25 : 0);
        if (!best || score < best.score) best = {score, road, i, t, dir};
      }
    }
  }
  return best;
}
// Move `dist` metres along the centre line from {road, i, t, dir}: across vertices, round a closed way, and onto
// the continuing road at an end. Returns the new place with its point and direction; `ended` at a dead end.
function travel(roads, from, dist) {
  let {road, i, t, dir} = from, left = Math.max(0, dist), ended = false;
  for (let guard = 0; guard < 400 && left > 1e-9; guard++) {
    const p = road.points, a = p[i], b = p[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]), room = (dir > 0 ? 1 - t : t) * len;
    if (left <= room && len > 0) {t += dir * left / len; left = 0; break;}
    left -= room;
    const ni = i + dir;
    if (ni >= 0 && ni < p.length - 1) {i = ni; t = dir > 0 ? 0 : 1; continue;}
    if (closed(road)) {i = dir > 0 ? 0 : p.length - 2; t = dir > 0 ? 0 : 1; continue;}
    const end = dir > 0 ? b : a, next = continuation(roads, road, end, dir > 0 ? bearing(a, b) : bearing(b, a));
    if (!next) {t = dir > 0 ? 1 : 0; ended = true; break;}
    ({road, i, t, dir} = next);
  }
  const a = road.points[i], b = road.points[i + 1];
  return {road, i, t, dir, x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, along: dir > 0 ? bearing(a, b) : bearing(b, a), ended};
}
// One movement step. `state` ({off, road}) is kept by the page. `from` is where you stand ({x, y, heading}), `to`
// where the keys would take you ({x, y}); `forward`: moving forward with no sideways input; `turning`: a turn key
// is held or the view is being dragged. Returns {x, y, heading} to apply, plus `ask: {x, y, heading}` (where "No"
// puts you) when the step would leave the road, or `rejoined: road` when an off-road walker steps back onto one.
export function followStep(state, roads, from, to, {forward = false, turning = false, dt = 0} = {}) {
  const free = {x: to.x, y: to.y, heading: from.heading};
  if (state.off) {
    const at = roadAt(roads, to.x, to.y, from.heading);
    if (at?.on && at.d <= at.half - FOLLOW.rearm) {state.off = false; state.road = at.road; return {...free, rejoined: at.road};}
    return free;
  }
  // The road you are following keeps you while you are still on it and facing along it: a side street leaving at a
  // shallow angle does not capture you. Otherwise, the road under you that you face along.
  let here = null;
  if (state.road?.points?.length > 1) {
    const l = locate(state.road, from.x, from.y), half = halfOf(state.road);
    if (l && l.d <= half) {
      const a = state.road.points[l.i], b = state.road.points[l.i + 1], fwd = bearing(a, b), turn = Math.abs(delta(from.heading, fwd)), dir = turn <= 90 ? 1 : -1, off = Math.min(turn, 180 - turn);
      if (off <= FOLLOW.assist) here = {on: true, d: l.d, half, px: l.px, py: l.py, along: dir > 0 ? fwd : (fwd + 180) % 360, off, over: 0, road: state.road, i: l.i, t: l.t, dir};
    }
  }
  here ||= roadAt(roads, from.x, from.y, from.heading);
  // Not on a road to begin with (a start in a park, a place with no roads): nothing to stay on.
  if (!here?.on) {state.off = true; state.road = null; return free;}
  state.road = here.road;
  if (forward && !turning && here.off <= FOLLOW.assist) {
    // Along the curve by the distance the step covers.
    const pos = travel(roads, here, Math.hypot(to.x - from.x, to.y - from.y)), rad = Math.PI / 180;
    // Sideways offset, signed to the right of travel, decaying toward the centre line and carried round the bend.
    const lateral = ((from.x - here.px) * Math.cos(here.along * rad) - (from.y - here.py) * Math.sin(here.along * rad)) * Math.exp(-dt / FOLLOW.settle);
    const x = pos.x + Math.cos(pos.along * rad) * lateral, y = pos.y - Math.sin(pos.along * rad) * lateral;
    // Heading: toward a point a few metres further along the curve.
    const ahead = travel(roads, pos, FOLLOW.look), far = Math.hypot(ahead.x - x, ahead.y - y), want = far > .5 ? bearing([x, y], [ahead.x, ahead.y]) : pos.along;
    state.road = pos.road;
    return {x, y, heading: from.heading + delta(from.heading, want) * (1 - Math.exp(-dt * FOLLOW.turn)), ...(pos.ended ? {ended: true} : {})};
  }
  const next = roadAt(roads, to.x, to.y, from.heading);
  if (!next?.on) return {x: from.x, y: from.y, heading: from.heading, ask: {x: here.px, y: here.py, heading: here.along}};
  return free;
}
