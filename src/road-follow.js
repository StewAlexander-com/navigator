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
  assist: 55,     // degrees: follow the road while the heading is within this of its direction. (75 until v0.1.87: a view turned a quarter turn on a bend was still swung back onto the road; the audit caught it at Ottawa and Paris.)
  look: 6,        // metres ahead on the curve that the heading aims at
  turn: 6,        // per second: how fast the heading closes on that aim (1 - e^(-turn·dt) each step)
  settle: .6,     // seconds: time constant of the sideways drift to the centre line
  join: 1.5,      // metres: how close another road's centre line must pass to the end of this one to continue onto it (or within its half width)
  bend: 120,      // degrees: the sharpest turn taken onto a continuing road
  gap: 30,        // metres: the widest break bridged between two pieces of the same named street
  margin: .5,     // metres beyond the half width that still count as the road
  rearm: .3,      // metres inside the surface before an off-road walker counts as back on a road
  peek: 4,        // metres looked down a road before it is taken up (short, so a tight mini-roundabout is still followed)
  swing: 70,      // degrees: a road is not taken up if, a few metres on, it would have turned you more than this from where you face
  reaim: 2,       // degrees the view may differ from where following left it before the remembered place is dropped
  faced: Object.freeze({near: 10, along: 30, better: 15}),   // another road counts as the one you face: metres to its line, degrees off it, and how much better than your own
  intent: Object.freeze({seconds: 30, metres: 80, byHand: 40, lean: 18, sight: 60})   // how long a tapped turn is remembered; how far a hand turn cancels it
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
// The road, other than `except`, that the view is turned along: its centre line within `faced.near` metres of
// (x, y) and its direction within `faced.along` degrees of `heading`. Same fields as roadAt, or null.
function faced(roads, x, y, heading, except) {
  let best = null;
  for (const road of roads || []) {
    const p = road.points; if (road === except || !p || p.length < 2) continue;
    const l = locate(road, x, y); if (!l || l.d > FOLLOW.faced.near) continue;
    const fwd = bearing(p[l.i], p[l.i + 1]), turn = Math.abs(delta(heading, fwd)), dir = turn <= 90 ? 1 : -1, off = Math.min(turn, 180 - turn);
    if (off > FOLLOW.faced.along) continue;
    // The road must lead on from there the way you look, not end at that point behind you.
    const room = (dir > 0 ? 1 - l.t : l.t) * Math.hypot(p[l.i + 1][0] - p[l.i][0], p[l.i + 1][1] - p[l.i][1]); if (room < 1) continue;
    if (!best || off < best.off - 1e-9 || (off === best.off && l.d < best.d)) best = {on: true, d: l.d, half: halfOf(road), px: l.px, py: l.py, along: dir > 0 ? fwd : (fwd + 180) % 360, off, over: 0, road, i: l.i, t: l.t, dir};
  }
  return best;
}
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
// Where this road leads at its end: the road whose centre line passes within `join` metres of `end`, taken in the
// direction with the smallest turn from `heading` (a street split into several ways, a side street meeting a main
// one, an approach meeting a roundabout). The same name counts for 25°. v0.1.70: the join is found on the other
// road's line, not only at its vertices, so a junction needs no shared point in the page's road data.
function continuation(roads, from, end, heading) {
  let best = null;
  for (const road of roads || []) {
    const p = road.points; if (road === from || !p || p.length < 2) continue;
    const l = locate(road, end[0], end[1]); if (!l) continue;
    if (l.d > Math.max(FOLLOW.join, (road.width || 6) / 2)) {
      // The same street carried on in another piece, with a gap between the pieces: roads loaded by map tile are cut
      // at tile edges, and the cut ends do not meet. Bridge up to `gap` metres when the piece lies ahead.
      if (!road.name || road.name !== from.name) continue;
      for (const [k, i, t, dir] of [[0, 0, 0, 1], [p.length - 1, p.length - 2, 1, -1]]) {
        const d = Math.hypot(p[k][0] - end[0], p[k][1] - end[1]); if (d > FOLLOW.gap || d < 1e-6) continue;
        const reach = Math.abs(delta(heading, bearing(end, p[k]))), turn = Math.abs(delta(heading, dir > 0 ? bearing(p[i], p[i + 1]) : bearing(p[i + 1], p[i])));
        if (reach > 60 || turn > FOLLOW.bend) continue;
        const score = turn + d - 25; if (!best || score < best.score) best = {score, road, i, t, dir};
      }
      continue;
    }
    const a = p[l.i], b = p[l.i + 1];
    for (const [dir, room] of [[1, 1 - l.t], [-1, l.t]]) {
      // Leaving along this segment, or from its far vertex when the join is at the segment's very end.
      let i = l.i, t = l.t;
      if (room < 1e-6) {i += dir; t = dir > 0 ? 0 : 1; if (i < 0 || i >= p.length - 1) continue;}
      const turn = Math.abs(delta(heading, dir > 0 ? bearing(p[i], p[i + 1]) : bearing(p[i + 1], p[i]))); if (turn > FOLLOW.bend) continue;
      const score = turn - (road.name && road.name === from.name ? 25 : 0);
      if (!best || score < best.score) best = {score, road, i, t, dir};
    }
  }
  return best;
}
// Move `dist` metres along the centre line from {road, i, t, dir}: across vertices, round a closed way, and onto
// the continuing road at an end. Returns the new place with its point and direction; `ended` at a dead end.
// A side road leaving `at` (a point on the road you are following) on the side asked for: -1 left, +1 right of
// `heading`, your direction of travel. Of the roads whose centre lines pass through the point, the one whose way out
// is nearest a square turn to that side (between 25 and 155 degrees). Null when there is none: not a junction.
function branch(roads, from, at, heading, side) {
  let best = null;
  for (const road of roads || []) {
    const p = road.points; if (road === from || !p || p.length < 2) continue;
    const l = locate(road, at[0], at[1]); if (!l || l.d > FOLLOW.join) continue;
    for (const [dir, room] of [[1, 1 - l.t], [-1, l.t]]) {
      let i = l.i, t = l.t;
      if (room < 1e-6) {i += dir; t = dir > 0 ? 0 : 1; if (i < 0 || i >= p.length - 1) continue;}
      const turn = delta(heading, dir > 0 ? bearing(p[i], p[i + 1]) : bearing(p[i + 1], p[i])) * side;
      if (turn < 25 || turn > 155) continue;
      const score = Math.abs(turn - 90); if (!best || score < best.score) best = {score, road, i, t, dir};
    }
  }
  return best;
}
function travel(roads, from, dist, side = 0) {
  let {road, i, t, dir} = from, left = Math.max(0, dist), ended = false, turned = false;
  for (let guard = 0; guard < 400 && left > 1e-9; guard++) {
    const p = road.points, a = p[i], b = p[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]), room = (dir > 0 ? 1 - t : t) * len;
    if (left <= room && len > 0) {t += dir * left / len; left = 0; break;}
    left -= room;
    // At a corner point of the road, with a turn asked for: take the side road there, if there is one.
    if (side && !turned) {const next = branch(roads, road, dir > 0 ? b : a, dir > 0 ? bearing(a, b) : bearing(b, a), side); if (next) {({road, i, t, dir} = next); turned = true; continue;}}
    const ni = i + dir;
    if (ni >= 0 && ni < p.length - 1) {i = ni; t = dir > 0 ? 0 : 1; continue;}
    if (closed(road)) {i = dir > 0 ? 0 : p.length - 2; t = dir > 0 ? 0 : 1; continue;}
    const end = dir > 0 ? b : a, next = continuation(roads, road, end, dir > 0 ? bearing(a, b) : bearing(b, a));
    if (!next) {t = dir > 0 ? 1 : 0; ended = true; break;}
    ({road, i, t, dir} = next);
  }
  const a = road.points[i], b = road.points[i + 1];
  return {road, i, t, dir, x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, along: dir > 0 ? bearing(a, b) : bearing(b, a), ended, turned};
}
// One movement step. `state` ({off, road, pos, lateral}) is kept by the page. `from` is where you stand ({x, y, heading}), `to`
// where the keys would take you ({x, y}); `forward`: moving forward with no sideways input; `turning`: a turn key
// is held or the view is being dragged. Returns {x, y, heading} to apply, plus `ask: {x, y, heading}` (where "No"
// puts you) when the step would leave the road, or `rejoined: road` when an off-road walker steps back onto one.
// `turn` is -1 or +1 while the left or right turn key is held (0 otherwise).
//
// TURNING AT A JUNCTION (v0.1.78). A tap on a turn key while you walk a road means "take the next left / right":
// it is remembered for `intent.seconds` or `intent.metres`, whichever ends first, and the next junction with a road
// on that side is taken; the view swings into it as you go round. Until v0.1.78 a tap only nudged the view, the
// road pulled it straight again, and you were carried through the junction: turning needed the key held through
// nearly a quarter turn, by which time the junction was behind you. Holding the key still steers by hand as
// before (and cancels the remembered turn once you have turned `intent.byHand` degrees yourself).
// Turning the view toward a side street that is in sight ahead, by key or by dragging, and then walking forward
// also takes that street (see `intent.lean`, `intent.sight`). With no side street in sight the road carries on.
export function followStep(state, roads, from, to, {forward = false, turning = false, turn = 0, dt = 0} = {}) {
  const free = {x: to.x, y: to.y, heading: from.heading}, step = Math.hypot(to.x - from.x, to.y - from.y);
  if (turn) {state.swung = (state.swung || 0) + Math.abs(delta(state.lastHeading ?? from.heading, from.heading)); state.intent = state.swung > FOLLOW.intent.byHand ? null : {side: turn, seconds: FOLLOW.intent.seconds, metres: FOLLOW.intent.metres};}
  else state.swung = 0;
  if (!turn && state.intent) {state.intent.seconds -= dt; state.intent.metres -= step; if (state.intent.seconds <= 0 || state.intent.metres <= 0) state.intent = null;}
  state.lastHeading = from.heading;
  if (state.off) {
    const at = roadAt(roads, to.x, to.y, from.heading);
    if (at?.on && at.d <= at.half - FOLLOW.rearm) {state.off = false; state.road = at.road; state.pos = null; return {...free, rejoined: at.road};}
    return free;
  }
  const rad = Math.PI / 180, pointOf = q => {const a = q.road.points[q.i], b = q.road.points[q.i + 1]; return {x: a[0] + (b[0] - a[0]) * q.t, y: a[1] + (b[1] - a[1]) * q.t, along: q.dir > 0 ? bearing(a, b) : bearing(b, a)};};
  // Any input that is not plain "forward" is the walker steering: it releases the road (see below).
  if (!forward || turning) state.pos = null;
  if (forward && !turning) {
    // v0.1.69: your place on the curve (which way, which segment, how far along it, which direction) is REMEMBERED
    // from step to step. v0.1.68 re-derived it from the heading every step; on Lombard Street's switchbacks the
    // heading lags the road by more than 90° at each reversal, so the direction of travel flipped back and forth and
    // you stood still, shuffling. Once on a road you now stay on that curve, in that direction, until you steer.
    // v0.1.80: the remembered place on the road is only good while the view is where following left it. Turning
    // while standing still (no step is taken, so nothing else notices) means you have chosen a new direction.
    if (state.pos && state.heading != null && Math.abs(delta(state.heading, from.heading)) > FOLLOW.reaim) state.pos = null;
    let pos = state.pos, lateral = state.lateral || 0;
    if (pos) {const c = pointOf(pos), ex = c.x + Math.cos(c.along * rad) * lateral, ey = c.y - Math.sin(c.along * rad) * lateral; if (Math.hypot(from.x - ex, from.y - ey) > 2.5) pos = null;}   // moved by something else (a wall, a jump)
    if (!pos) {
      let here = roadAt(roads, from.x, from.y, from.heading);
      if (!here?.on) {state.off = true; state.road = null; state.pos = null; return free;}
      // Turned away from the road you stand on, toward another that starts or passes close by and runs the way you
      // look: that is the one you mean. You slide across onto it as the sideways offset decays.
      if (here.off > FOLLOW.intent.lean) {const other = faced(roads, from.x, from.y, from.heading, here.road); if (other && other.off < here.off - FOLLOW.faced.better) here = other;}
      // v0.1.90: a road is only taken up if following it keeps you going roughly the way you face. Found at the Arc de
      // Triomphe: turned to face the middle of the Place, you stood on the last 3 m of Avenue Carnot, which runs that
      // way; it was taken up, ended at once, and the ring it joins swung you a quarter turn back. So look a few
      // metres down the road before taking it: if it would turn you more than `swing` degrees, it is not the way you mean.
      const onward = here.off <= FOLLOW.assist ? travel(roads, {road: here.road, i: here.i, t: here.t, dir: here.dir}, FOLLOW.peek) : null;
      if (onward && Math.abs(delta(from.heading, onward.along)) <= FOLLOW.swing) {
        pos = {road: here.road, i: here.i, t: here.t, dir: here.dir};
        lateral = (from.x - here.px) * Math.cos(here.along * rad) - (from.y - here.py) * Math.sin(here.along * rad);   // signed, to the right of travel
        // Looking toward a side street (by key or by dragging the view) and walking forward takes it: the view is
        // turned `intent.lean` degrees or more off the road, and a road leaves on that side within `intent.sight`.
        const lean = delta(here.along, from.heading), side = Math.sign(lean);
        if (Math.abs(lean) >= FOLLOW.intent.lean && travel(roads, pos, FOLLOW.intent.sight, side).turned) state.intent = {side, seconds: FOLLOW.intent.seconds, metres: FOLLOW.intent.sight + 5};
      }
    }
    if (pos) {
      // Along the curve by the distance the step covers; the sideways offset decays and is carried round the bend.
      const next = travel(roads, pos, step, state.intent?.side || 0); if (next.turned) state.intent = null;
      lateral *= Math.exp(-dt / FOLLOW.settle);
      const x = next.x + Math.cos(next.along * rad) * lateral, y = next.y - Math.sin(next.along * rad) * lateral;
      // Heading: toward a point a few metres further along the curve.
      const ahead = travel(roads, next, FOLLOW.look), far = Math.hypot(ahead.x - x, ahead.y - y), want = far > .5 ? bearing([x, y], [ahead.x, ahead.y]) : next.along;
      // A true dead end: the curve has run out. Let go, so forward walks on as you look (and the edge asks), and
      // you are never left standing with the key held down.
      if (next.ended && Math.hypot(next.x - pointOf(pos).x, next.y - pointOf(pos).y) < 1e-6) {state.pos = null; return followStep(state, roads, from, to, {forward, turning: true, dt});}
      state.pos = {road: next.road, i: next.i, t: next.t, dir: next.dir}; state.lateral = lateral; state.road = next.road;
      state.heading = from.heading + delta(from.heading, want) * (1 - Math.exp(-dt * FOLLOW.turn));
      return {x, y, heading: state.heading, ...(next.ended ? {ended: true} : {})};
    }
  }
  const here = roadAt(roads, from.x, from.y, from.heading);
  // Not on a road to begin with (a start in a park, a place with no roads): nothing to stay on.
  if (!here?.on) {state.off = true; state.road = null; return free;}
  state.road = here.road;
  const next = roadAt(roads, to.x, to.y, from.heading);
  if (!next?.on) return {x: from.x, y: from.y, heading: from.heading, ask: {x: here.px, y: here.py, heading: here.along}};
  return free;
}

// PICKING A STREET (v0.1.79). Two ways to say "take me down that one", neither depending on steering:
// a tap on a street's name on a signpost (`streetNamed`), and a button that appears on the street the view is turned
// toward (`streetTowards`), which is how a street with no name is offered. Both return where to put you:
// {road, i, t, dir (a position `followStep` can carry on from), x, y, heading, name, highway, distance}.
export const PICK = Object.freeze({
  reach: 70,     // metres along the view searched for another street
  from: 4,       // metres: the search starts this far in front of you
  step: 2,       // metres between samples along the view
  lean: 15,      // degrees the view must be turned off your own road before another is offered
  apart: 25,     // degrees a street must run off your own road's direction (a sidewalk beside it is not another street)
  prefer: 12,    // metres: a named street this close behind a nameless path along the view wins (the sidewalk in front of a street)
  sign: 40       // metres around a signpost searched for the street it names
});
function entry(road, x, y, heading, from) {
  const l = locate(road, x, y); if (!l) return null;
  const p = road.points, fwd = bearing(p[l.i], p[l.i + 1]), dir = Math.abs(delta(heading, fwd)) <= 90 ? 1 : -1;
  return {road, i: l.i, t: l.t, dir, x: l.px, y: l.py, heading: dir > 0 ? fwd : (fwd + 180) % 360, name: road.name || '', highway: road.highway || '', distance: from ? Math.hypot(l.px - from.x, l.py - from.y) : 0};
}
// The first other street along the view from `pose` ({x, y, heading}), or null: nothing within reach, or you are
// looking down your own road. "Other" means not the street you stand on (by name; a nameless one by direction).
export function streetTowards(roads, pose, {reach = PICK.reach} = {}) {
  const here = roadAt(roads, pose.x, pose.y, pose.heading), mine = here?.on ? here.road : null;
  if (mine && here.off < PICK.lean) return null;
  const mineWay = mine ? bearing(mine.points[here.i], mine.points[here.i + 1]) : 0;
  const near = []; for (const road of roads || []) {if (!road.points || road.points.length < 2) continue; const l = locate(road, pose.x, pose.y); if (l && l.d <= reach + halfOf(road)) near.push(road);}
  const h = pose.heading * Math.PI / 180, sx = Math.sin(h), sy = Math.cos(h); let found = null;
  for (let d = PICK.from; d <= reach && (!found || d <= found.d + PICK.prefer); d += PICK.step) {
    const x = pose.x + sx * d, y = pose.y + sy * d; let own = false, hit = null;
    for (const road of near) {
      const l = locate(road, x, y); if (!l || l.d > halfOf(road)) continue;
      const way = bearing(road.points[l.i], road.points[l.i + 1]), across = mine ? Math.abs(delta(mineWay, way)) : 90, apart = Math.min(across, 180 - across);
      if (mine && (road === mine || (mine.name && road.name === mine.name) || apart < PICK.apart)) {if (road === mine || road.name === mine.name) own = true; continue;}
      if (!hit || (!!road.name) > (!!hit.road.name) || ((!!road.name) === (!!hit.road.name) && l.d < hit.l.d)) hit = {road, l};
    }
    if (own || !hit) continue;
    if (!found) {found = {d, x, y, road: hit.road}; if (hit.road.name) break;}
    else if (hit.road.name) {found = {d, x, y, road: hit.road}; break;}
  }
  return found ? entry(found.road, found.x, found.y, pose.heading, pose) : null;
}
// The street called `name` nearest `point` ([x, y], a signpost), entered in the direction nearer `heading`.
export function streetNamed(roads, name, point, heading, from = null) {
  let best = null;
  for (const road of roads || []) {if (road.name !== name || !road.points || road.points.length < 2) continue; const l = locate(road, point[0], point[1]); if (l && l.d <= PICK.sign && (!best || l.d < best.d)) best = {d: l.d, road};}
  return best ? entry(best.road, point[0], point[1], heading, from) : null;
}
