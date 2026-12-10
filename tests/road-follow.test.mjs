import test from 'node:test';
import assert from 'node:assert/strict';
import {roadAt, followStep, FOLLOW, streetTowards, streetNamed, PICK} from '../src/road-follow.js';

// A street running north that bends 45° to the north-east at y = 100, and a cross street at y = 40.
const roads = [{name: 'Main Street', highway: 'residential', width: 8, points: [[0, 0], [0, 100], [100, 200]]}, {name: 'Cross Street', highway: 'residential', width: 8, points: [[-80, 40], [80, 40]]}];
const walk = (state, pose, seconds, {speed = 2.5, turning = false, dt = 1 / 30, forward = true} = {}) => {
  let p = {...pose}, asked = null, rejoined = null;
  for (let t = 0; t < seconds && !asked; t += dt) {
    const h = p.heading * Math.PI / 180, r = followStep(state, roads, p, {x: p.x + Math.sin(h) * speed * dt, y: p.y + Math.cos(h) * speed * dt}, {forward, turning, dt});
    p = {x: r.x, y: r.y, heading: r.heading}; asked = r.ask || null; rejoined = r.rejoined || rejoined;
  }
  return {p, asked, rejoined};
};
test('the road under a point: the one you face along where two cross, the nearest when off every surface', () => {
  assert.equal(roadAt(roads, 1, 40, 5).road.name, 'Main Street'); assert.equal(roadAt(roads, 1, 40, 95).road.name, 'Cross Street');
  const off = roadAt(roads, 20, 70, 0); assert.equal(off.on, false); assert.equal(off.road.name, 'Main Street'); assert.ok(Math.abs(off.over - (20 - 4 - FOLLOW.margin)) < 1e-9);
  assert.equal(roadAt(roads, 0, 10, 170).along, 180, 'the road direction nearest the heading'); assert.equal(roadAt([], 0, 0), null);
});
test('going forward follows the road round a bend and settles on the centre line', () => {
  // Start 2.5 m right of centre, heading 12° off the road: the old behaviour walked off the kerb within 12 m.
  const state = {off: false}, {p, asked} = walk(state, {x: 2.5, y: 5, heading: 12}, 70);
  assert.equal(asked, null, 'never asked to leave'); assert.equal(state.off, false);
  assert.ok(p.y > 150 && p.x > 50, `carried round the bend to ${p.x.toFixed(0)}, ${p.y.toFixed(0)}`);
  const at = roadAt(roads, p.x, p.y, p.heading); assert.ok(at.on && at.d < .6, `on the centre line (${at.d.toFixed(2)} m)`); assert.ok(Math.abs(p.heading - 45) < 3, `facing along it (${p.heading.toFixed(1)}°)`);
});
test('a step off the road asks first; no puts you back on the centre line, yes lets you go until you step on a road again', () => {
  // Facing 80° from the road (too far for the assist), walking toward the kerb.
  const state = {off: false}, {p, asked} = walk(state, {x: 0, y: 70, heading: 88}, 10);
  assert.ok(asked, 'asked at the edge'); assert.ok(Math.abs(p.x - (4 + FOLLOW.margin)) < .2, `stopped at the edge, x = ${p.x.toFixed(2)}`);
  assert.deepEqual([Math.round(asked.x), Math.round(asked.y), asked.heading], [0, Math.round(p.y), 0], 'no: the centre line, facing along the road');
  assert.ok(walk(state, p, 1).asked, 'asked again while still on the road');
  // Yes.
  state.off = true; const out = walk(state, p, 6); assert.equal(out.asked, null); assert.ok(out.p.x > 15, 'walks freely'); assert.equal(state.off, true);
  // Turn round and walk back: following resumes on the surface.
  const back = walk(state, {...out.p, heading: 260}, 12); assert.equal(state.off, false); assert.equal(back.rejoined.name, 'Main Street');
});
test('turning onto a cross street is not leaving the road; a start off every road is free; turn keys suspend the steering', () => {
  const state = {off: false}, turned = walk(state, {x: 0, y: 40, heading: 90}, 20); assert.equal(turned.asked, null); assert.ok(turned.p.x > 40 && Math.abs(turned.p.y - 40) < .6, 'along Cross Street');
  const park = {off: false}, r = walk(park, {x: 60, y: 80, heading: 0}, 1); assert.equal(r.asked, null); assert.equal(park.off, true);
  const held = walk({off: false}, {x: 0, y: 5, heading: 20}, .5, {turning: true}); assert.equal(held.p.heading, 20);
  const strafe = walk({off: false}, {x: 0, y: 5, heading: 20}, .5, {forward: false}); assert.equal(strafe.p.heading, 20, 'only plain forward steers');
});

// v0.1.68: the road as a curve. Each of these walked the first version off the outside of the bend.
const ring = (r, n = 16) => Array.from({length: n + 1}, (_, i) => [r * Math.sin(i * 2 * Math.PI / n), r * Math.cos(i * 2 * Math.PI / n)]);
const run = (roadSet, pose, seconds, {speed = 2.5, dt = 1 / 30, turning = false} = {}) => {
  const state = {off: false}; let p = {...pose}, worst = 0, asked = null, path = 0, ended = false;
  for (let t = 0; t < seconds && !asked; t += dt) {
    const h = p.heading * Math.PI / 180, r = followStep(state, roadSet, p, {x: p.x + Math.sin(h) * speed * dt, y: p.y + Math.cos(h) * speed * dt}, {forward: true, turning, dt});
    path += Math.hypot(r.x - p.x, r.y - p.y); p = {x: r.x, y: r.y, heading: r.heading}; asked = r.ask || null; ended ||= !!r.ended;
    const at = roadAt(roadSet, p.x, p.y, p.heading); worst = Math.max(worst, at.over);
  }
  return {p, worst, asked, path, state, ended};
};
test('forward goes round a roundabout, lap after lap, at walking and at running speed', () => {
  for (const [r, speed] of [[12, 2.5], [12, 10], [6, 2.5], [6, 10]]) {
    const circle = [{name: 'Roundabout', highway: 'tertiary', width: 7, points: ring(r)}], got = run(circle, {x: 1.5, y: r, heading: 80}, 60, {speed});
    assert.equal(got.asked, null, `r ${r} m at ${speed} m/s: never asked`); assert.equal(got.worst, 0, 'never off the surface');
    assert.ok(got.path > 2 * Math.PI * r * 1.5, `more than a lap and a half (${got.path.toFixed(0)} m)`);
    assert.ok(Math.abs(Math.hypot(got.p.x, got.p.y) - r) < 1, 'on the centre line');
  }
});
test('forward takes a right-angle corner, a hairpin and an S-bend without leaving the surface', () => {
  const shapes = {corner: [[0, 0], [0, 60], [60, 60]], hairpin: [[0, 0], [0, 60], [3, 66], [8, 60], [8, 0]], esses: [[0, 0], [0, 30], [15, 45], [15, 75], [0, 90], [0, 130]], zigzag: [[0, 0], [20, 20], [0, 40], [20, 60], [0, 80]]};
  for (const [name, points] of Object.entries(shapes)) for (const speed of [2.5, 10]) {
    const road = [{name, highway: 'residential', width: 6, points}], last = points.at(-1), got = run(road, {x: .8, y: 2, heading: name === 'zigzag' ? 45 : 0}, 400 / speed, {speed});
    assert.equal(got.worst, 0, `${name} at ${speed} m/s: never off the surface`);
    assert.ok(Math.hypot(got.p.x - last[0], got.p.y - last[1]) < 4.5 && got.asked, `${name}: reached the end of the road, and only there was asked (${got.p.x.toFixed(1)}, ${got.p.y.toFixed(1)})`);
  }
});
test('forward carries on from one way onto the next, and onto a roundabout from its approach', () => {
  // One street mapped as three ways, with a side street at the second join.
  const street = [{name: 'High Street', highway: 'residential', width: 7, points: [[0, 0], [0, 50]]}, {name: 'High Street', highway: 'residential', width: 7, points: [[40, 110], [0, 50]]}, {name: 'High Street', highway: 'residential', width: 7, points: [[40, 110], [40, 200]]}, {name: 'Side Street', highway: 'residential', width: 7, points: [[0, 50], [-60, 60]]}];
  const a = run(street, {x: 0, y: 2, heading: 0}, 120); assert.equal(a.worst, 0); assert.ok(Math.hypot(a.p.x - 40, a.p.y - 200) < 5, 'followed High Street through both joins, one of them reversed');
  // An approach road meeting a roundabout at one of its vertices.
  const circle = ring(12), join = circle[8], roads2 = [{name: 'Approach', highway: 'residential', width: 7, points: [[join[0], join[1] - 60], join]}, {name: '', highway: 'tertiary', width: 7, points: circle}];
  const b = run(roads2, {x: join[0], y: join[1] - 58, heading: 0}, 60); assert.equal(b.asked, null); assert.equal(b.worst, 0); assert.equal(b.state.road.name, '', 'on the roundabout'); assert.ok(b.path > 120);
});
test('you still leave the road when you mean to: a turn key held, or facing across it', () => {
  const circle = [{name: 'Roundabout', highway: 'tertiary', width: 7, points: ring(12)}];
  assert.ok(run(circle, {x: 0, y: 12, heading: 90}, 20, {turning: true}).asked, 'holding a turn key walks straight, to the edge');
  assert.ok(run(circle, {x: 0, y: 12, heading: 0}, 20).asked, 'facing square across the road is deliberate');
});

test('v0.1.69: switchbacks closer together than the road is wide (Lombard Street) are walked through, not shuffled on', () => {
  // Eight reversals of about 150 degrees, legs 6 m apart, on a road drawn 14 m wide, so the legs' surfaces overlap.
  const points = [[0, 0]]; for (let k = 0; k < 8; k++) points.push([k % 2 ? 0 : 24, 6 * (k + 1)]); points.push([0, 60], [0, 120]);
  const road = [{name: 'Lombard Street', highway: 'residential', width: 14, points}], length = points.slice(1).reduce((sum, p, k) => sum + Math.hypot(p[0] - points[k][0], p[1] - points[k][1]), 0);
  for (const speed of [2.5, 10]) {
    const got = run(road, {x: 1, y: .5, heading: 70}, (length + 30) / speed, {speed});
    assert.ok(got.asked && Math.hypot(got.p.x, got.p.y - 120) < 8, `at ${speed} m/s: reached the far end, asked only there (${got.p.x.toFixed(1)}, ${got.p.y.toFixed(1)})`);
    assert.ok(got.path > length * .9 && got.path < length * 1.1, `walked the road's length once (${got.path.toFixed(0)} of ${length.toFixed(0)} m)`);
  }
});
test('v0.1.69: a turn key releases the road, and forward then follows it the way you now face', () => {
  const road = [{name: 'Main', highway: 'residential', width: 8, points: [[0, 0], [0, 200]]}], state = {off: false}; let p = {x: 0, y: 50, heading: 0};
  const step = (opts, heading = p.heading) => {p.heading = heading; const h = p.heading * Math.PI / 180, r = followStep(state, road, p, {x: p.x + Math.sin(h) * .1, y: p.y + Math.cos(h) * .1}, {forward: true, dt: 1 / 30, ...opts}); p = {x: r.x, y: r.y, heading: r.heading}; return r;};
  for (let k = 0; k < 30; k++) step({}); assert.ok(p.y > 52.9, 'north');
  step({turning: true}, 180); for (let k = 0; k < 60; k++) step({}); assert.ok(p.y < 50, `turned round and went south (${p.y.toFixed(1)})`);
});

test('v0.1.70: a side street joins a main street that has no point at the junction, and a dead end lets go', () => {
  // A side street meets a main street mid-segment: no shared point at the junction.
  const main = {name: 'Lombard Street', highway: 'residential', width: 14, points: [[-100, 0], [100, 0]]}, side = {name: 'Montclair Terrace', highway: 'residential', width: 8, points: [[3, 80], [3, 1]]};
  const got = run([main, side], {x: 3, y: 70, heading: 180}, 40); assert.equal(got.asked, null); assert.equal(got.state.road.name, 'Lombard Street', 'carried onto the main street'); assert.ok(Math.abs(got.p.y) < .5 && Math.abs(got.p.x - 3) > 20, `and along it (${got.p.x.toFixed(0)}, ${got.p.y.toFixed(1)})`);
  // A real dead end: forward does not freeze. You walk on as you look and are asked at the edge.
  const dead = run([{name: 'Close', highway: 'residential', width: 8, points: [[0, 0], [0, 30]]}], {x: 0, y: 2, heading: 0}, 30);
  assert.ok(dead.asked, 'asked at the end of the road'); assert.ok(dead.p.y > 30 && dead.p.y < 30 + 4 + FOLLOW.margin + .2, `just past the end (${dead.p.y.toFixed(1)})`);
});

test('v0.1.70: a street loaded in pieces with a break between them is followed across the break', () => {
  // Cut at a map-tile edge: the pieces' ends are 12 m apart, and the far piece is stored in the other direction.
  const pieces = [{name: 'Lombard Street', highway: 'residential', width: 8, points: [[0, 0], [0, 40]]}, {name: 'Lombard Street', highway: 'residential', width: 8, points: [[30, 120], [0, 52]]}, {name: 'Other Road', highway: 'residential', width: 8, points: [[0, 46], [60, 46]]}];
  const got = run(pieces, {x: 0, y: 2, heading: 0}, 44); assert.equal(got.asked, null, 'never asked'); assert.ok(got.p.y > 100, `carried on up the street (${got.p.x.toFixed(0)}, ${got.p.y.toFixed(0)})`); assert.equal(got.state.road.name, 'Lombard Street');
});

// v0.1.78: turning at a junction. A crossroads at (0, 100); the street carries on north.
const whole = [{name: 'Main Street', highway: 'residential', width: 12, points: [[0, 0], [0, 100], [0, 200]]}, {name: 'Cross Street', highway: 'residential', width: 12, points: [[-150, 100], [0, 100], [150, 100]]}];
// The same streets as the page holds them: every segment its own two-point road.
const pieces = [[[0, 0], [0, 50]], [[0, 50], [0, 100]], [[0, 100], [0, 150]], [[0, 150], [0, 200]]].map(points => ({name: 'Main Street', highway: 'residential', width: 12, points})).concat([[[-150, 100], [-75, 100]], [[-75, 100], [0, 100]], [[0, 100], [75, 100]], [[75, 100], [150, 100]]].map(points => ({name: 'Cross Street', highway: 'residential', width: 12, points})));
// Walk north from (0, 60), tapping a turn key for `tap` seconds starting at `when`. The page turns the view 66 degrees a second while a key is held.
const drive = (roadSet, {side = 0, when = 2, tap = .15, seconds = 40, speed = 2.5, startY = 60} = {}) => {
  const state = {off: false}; let p = {x: 0, y: startY, heading: 0}, asked = false; const dt = 1 / 30;
  for (let t = 0; t < seconds && !asked; t += dt) {
    const held = side && t >= when && t < when + tap; if (held) p.heading += side * 66 * dt;
    const h = p.heading * Math.PI / 180, r = followStep(state, roadSet, p, {x: p.x + Math.sin(h) * speed * dt, y: p.y + Math.cos(h) * speed * dt}, {forward: true, turning: !!held, turn: held ? side : 0, dt});
    p = {x: r.x, y: r.y, heading: r.heading}; asked = !!r.ask;
  }
  return {p, asked, state};
};
test('v0.1.78: a tap on a turn key takes the next junction that way; without one you go straight on', () => {
  for (const [label, roadSet] of [['whole ways', whole], ['two-point pieces', pieces]]) {
    const straight = drive(roadSet); assert.ok(Math.abs(straight.p.x) < .5 && straight.p.y > 140, `${label}: straight on (${straight.p.x.toFixed(0)}, ${straight.p.y.toFixed(0)})`);
    const right = drive(roadSet, {side: 1}); assert.ok(right.p.x > 30 && Math.abs(right.p.y - 100) < 1, `${label}: right, east along Cross Street (${right.p.x.toFixed(0)}, ${right.p.y.toFixed(0)})`); assert.ok(Math.abs(((right.p.heading % 360) + 360) % 360 - 90) < 4, 'facing east'); assert.equal(right.state.intent, null, 'the turn is used up');
    const left = drive(roadSet, {side: -1}); assert.ok(left.p.x < -30 && Math.abs(left.p.y - 100) < 1, `${label}: left, west (${left.p.x.toFixed(0)}, ${left.p.y.toFixed(0)})`);
    assert.equal(right.asked || left.asked || straight.asked, false, 'never asked');
    // At running speed, tapped a moment before the junction.
    const fast = drive(roadSet, {side: 1, speed: 10, when: 3, seconds: 12}); assert.ok(fast.p.x > 30 && Math.abs(fast.p.y - 100) < 1, `${label}: at a run (${fast.p.x.toFixed(0)}, ${fast.p.y.toFixed(0)})`);
  }
});
test('v0.1.78: a remembered turn runs out, and steering by hand cancels it', () => {
  // Tapped 150 m before any junction: forgotten after 80 m, so the junction is passed straight.
  const long = [{name: 'Long Road', highway: 'residential', width: 12, points: [[0, -200], [0, 100], [0, 200]]}, whole[1]];
  const early = drive(long, {side: 1, when: 0, startY: -150, seconds: 130}); assert.ok(Math.abs(early.p.x) < .5 && early.p.y > 150, `forgotten (${early.p.x.toFixed(0)}, ${early.p.y.toFixed(0)})`);
  // A tap with no road on that side at the next junction: straight on, never asked.
  const tee = [whole[0], {name: 'West Street', highway: 'residential', width: 12, points: [[-150, 100], [0, 100]]}], none = drive(tee, {side: 1}); assert.equal(none.asked, false); assert.ok(Math.abs(none.p.x) < .5 && none.p.y > 140);
  // Holding the key through a hand turn is steering, not a request: nothing is remembered afterwards.
  const state = {off: false}; let p = {x: 0, y: 60, heading: 0};
  for (let k = 0; k < 30; k++) {p.heading += 66 / 30; const h = p.heading * Math.PI / 180, r = followStep(state, whole, p, {x: p.x + Math.sin(h) * .08, y: p.y + Math.cos(h) * .08}, {forward: true, turning: true, turn: 1, dt: 1 / 30}); p = {x: r.x, y: r.y, heading: r.heading};}
  assert.equal(state.intent, null, 'turned 66 degrees by hand');
});

test('v0.1.78: looking toward a side street in sight and walking forward takes it; with none in sight the road carries on', () => {
  const walk = (roadSet, start, seconds) => {const state = {off: false}; let p = {...start}, asked = false; for (let t = 0; t < seconds && !asked; t += 1 / 30) {const h = p.heading * Math.PI / 180, r = followStep(state, roadSet, p, {x: p.x + Math.sin(h) * 2.5 / 30, y: p.y + Math.cos(h) * 2.5 / 30}, {forward: true, turning: false, turn: 0, dt: 1 / 30}); p = {x: r.x, y: r.y, heading: r.heading}; asked = !!r.ask;} return {p, asked};};
  for (const [label, roadSet] of [['whole ways', whole], ['two-point pieces', pieces]]) {
    // The view was dragged 40 degrees to the right, 30 m short of the crossroads.
    const right = walk(roadSet, {x: 0, y: 70, heading: 40}, 30); assert.ok(right.p.x > 30 && Math.abs(right.p.y - 100) < 1 && !right.asked, `${label}: right (${right.p.x.toFixed(0)}, ${right.p.y.toFixed(0)})`);
    const left = walk(roadSet, {x: 0, y: 70, heading: -40}, 30); assert.ok(left.p.x < -30 && Math.abs(left.p.y - 100) < 1, `${label}: left (${left.p.x.toFixed(0)}, ${left.p.y.toFixed(0)})`);
    const slight = walk(roadSet, {x: 0, y: 70, heading: 10}, 30); assert.ok(Math.abs(slight.p.x) < .5 && slight.p.y > 130, `${label}: a glance is not a turn`);
  }
  // Looking aside in the middle of a long block: no side street within sight, so nothing is remembered.
  const long = [{name: 'Long Road', highway: 'residential', width: 12, points: [[0, -200], [0, 100], [0, 200]]}, whole[1]];
  const far = walk(long, {x: 0, y: -150, heading: 40}, 130); assert.ok(Math.abs(far.p.x) < .5 && far.p.y > 150, `straight on (${far.p.x.toFixed(0)}, ${far.p.y.toFixed(0)})`);
});

// v0.1.79: picking a street. The crossroads above, plus a sidewalk beside Main Street and one in front of Cross Street.
test('v0.1.79: the street the view is turned toward is offered; your own road, and the sidewalk beside it, are not', () => {
  for (const [label, roadSet] of [['whole ways', whole], ['two-point pieces', pieces]]) {
    assert.equal(streetTowards(roadSet, {x: 0, y: 60, heading: 0}), null, `${label}: looking down your own road`);
    assert.equal(streetTowards(roadSet, {x: 0, y: 60, heading: 8}), null, `${label}: a glance`);
    const right = streetTowards(roadSet, {x: 0, y: 60, heading: 35}); assert.equal(right?.name, 'Cross Street', label); assert.ok(Math.abs(right.y - 100) < .01 && right.x > 10 && Math.abs(right.heading - 90) < .01, `${label}: entered heading east at (${right.x.toFixed(0)}, ${right.y.toFixed(0)})`);
    const left = streetTowards(roadSet, {x: 0, y: 60, heading: -35}); assert.ok(left.x < -10 && Math.abs(left.heading - 270) < .01, `${label}: west`);
    assert.equal(streetTowards(roadSet, {x: 0, y: -40, heading: 35})?.name, undefined, `${label}: out of reach`);
    // The result is a position followStep carries on from.
    assert.ok(right.road.points[right.i + 1] && right.t >= 0 && right.t <= 1 && (right.dir === 1 || right.dir === -1));
  }
  const walks = [...whole, {name: '', highway: 'footway', width: 2, points: [[9, 0], [9, 90]]}, {name: '', highway: 'footway', width: 2, points: [[9, 92], [150, 92]]}];
  const got = streetTowards(walks, {x: 0, y: 60, heading: 35}); assert.equal(got.name, 'Cross Street', 'the street behind its sidewalk, and not the sidewalk beside your own road');
  // A nameless path with no named street behind it is offered as it is; off every road, the first road in view is.
  const lane = [whole[0], {name: '', highway: 'footway', width: 2, points: [[0, 100], [80, 140]]}], path = streetTowards(lane, {x: 0, y: 70, heading: 40}); assert.equal(path?.highway, 'footway'); assert.equal(path.name, '');
  assert.equal(streetTowards(whole, {x: 60, y: 60, heading: 0})?.name, 'Cross Street', 'from off the road');
});
test('v0.1.79: a signpost name leads onto that street, toward the side the sign stands on', () => {
  for (const roadSet of [whole, pieces]) {
    const east = streetNamed(roadSet, 'Cross Street', [8.4, 91.6], 20, {x: 0, y: 60}); assert.ok(Math.abs(east.y - 100) < .01 && Math.abs(east.heading - 90) < .01 && east.distance > 30, 'sign on the right: east');
    const west = streetNamed(roadSet, 'Cross Street', [-8.4, 91.6], -20); assert.ok(Math.abs(west.heading - 270) < .01, 'sign on the left: west');
    assert.equal(streetNamed(roadSet, 'Elm Street', [8.4, 91.6], 0), null); assert.equal(streetNamed(roadSet, 'Cross Street', [8.4, 91.6 - PICK.sign - 20], 0), null, 'too far from the sign');
  }
});

// v0.1.80: the place in Ottawa where this failed. A driveway runs north-north-west; a parking aisle leaves it to the
// east-north-east at (-2, 2). Both are 5 m wide.
test('v0.1.80: turning while standing still, then walking forward, goes the way you turned', () => {
  const lot = [{name: '', highway: 'service', width: 5, points: [[15, -32], [11, -21], [9, -15], [-2, 2], [-16, 27], [-43, 72]]}, {name: '', highway: 'service', width: 5, points: [[-2, 2], [59, 38], [41, 61]]}];
  const state = {off: false}; let p = {x: 15, y: -32, heading: 342}, asked = false; const dt = 1 / 30;
  const walk = seconds => {for (let t = 0; t < seconds && !asked; t += dt) {const h = p.heading * Math.PI / 180, r = followStep(state, lot, p, {x: p.x + Math.sin(h) * 3 * dt, y: p.y + Math.cos(h) * 3 * dt}, {forward: true, turning: false, turn: 0, dt}); p = {x: r.x, y: r.y, heading: r.heading}; asked = !!r.ask;}};
  walk(10.5); assert.ok(p.y > -8 && p.y < 0, `stopped just short of the aisle (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
  p.heading = 52;   // turned to look down the aisle, standing still: followStep is not called
  walk(12); assert.equal(asked, false, 'never asked');
  const dx = 61, dy = 36, off = Math.abs((p.x + 2) * dy - (p.y - 2) * dx) / Math.hypot(dx, dy);
  assert.ok(p.x > 20 && off < .5, `down the aisle, on its centre line (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${off.toFixed(2)} m off)`); assert.ok(Math.abs(p.heading - 59.4) < 3, `facing along it (${p.heading.toFixed(0)})`);
  // Turning back the other way while standing still returns you along the aisle, then the driveway is not forced on you.
  p.heading = 240; walk(4); assert.ok(p.x < 30 && !asked, 'walked back toward the driveway');
  // And with no turn at all, the driveway carries straight on past the aisle as before.
  const s2 = {off: false}; let q = {x: 15, y: -32, heading: 342};
  for (let t = 0; t < 25; t += dt) {const h = q.heading * Math.PI / 180, r = followStep(s2, lot, q, {x: q.x + Math.sin(h) * 3 * dt, y: q.y + Math.cos(h) * 3 * dt}, {forward: true, dt}); q = {x: r.x, y: r.y, heading: r.heading};}
  assert.ok(q.y > 20 && q.x < -10, `straight on up the driveway (${q.x.toFixed(0)}, ${q.y.toFixed(0)})`);
});

// v0.1.90: the north-west of Place Charles de Gaulle as mapped (metres), with Avenue Carnot ending on the ring.
test('v0.1.90: a road that ends at once and would swing you round is not taken up (Arc de Triomphe)', () => {
  const ringPts = [[-58.8, 27.4], [-55.2, 33.4], [-51.1, 39.5], [-46.9, 44.9], [-41.5, 49.7], [-35.8, 55.2], [-28.1, 59.7], [-21.2, 63.2], [-15.1, 65.4], [-6.3, 67.3]];
  const ring = ringPts.slice(1).map((p, i) => ({name: 'Place Charles de Gaulle', highway: 'primary', width: 14, points: [ringPts[i], p]})), carnot = {name: 'Avenue Carnot', highway: 'residential', width: 14, points: [[-35.8, 55.2], [-80, 110]]};
  for (const roadSet of [[...ring, carnot], [{name: 'Place Charles de Gaulle', highway: 'primary', width: 14, points: ringPts}, carnot]]) {
    const state = {off: false}; let p = {x: -53.5, y: 36, heading: 38}, asked = false; const dt = 1 / 30;
    const walk = n => {for (let i = 0; i < n && !asked; i++) {const h = p.heading * Math.PI / 180, r = followStep(state, roadSet, p, {x: p.x + Math.sin(h) * 2.5 * dt, y: p.y + Math.cos(h) * 2.5 * dt}, {forward: true, dt}); p = {x: r.x, y: r.y, heading: r.heading}; asked = !!r.ask;}};
    walk(230); assert.ok(!asked && Math.abs(p.heading - 50) < 15, `round the ring first (${p.heading.toFixed(0)})`);
    const turned = p.heading + 82; p.heading = turned; walk(75);
    const swing = Math.abs(((p.heading - turned + 540) % 360) - 180); assert.ok(asked || swing < 15, `kept facing the middle of the Place, or was asked (swung ${swing.toFixed(0)} degrees)`);
    // Turning the other way, up Avenue Carnot itself, takes the avenue.
    const s2 = {off: false}; let q = {x: -37.8, y: 53.3, heading: 320}, ask2 = false;
    for (let i = 0; i < 300 && !ask2; i++) {const h = q.heading * Math.PI / 180, r = followStep(s2, roadSet, q, {x: q.x + Math.sin(h) * 2.5 * dt, y: q.y + Math.cos(h) * 2.5 * dt}, {forward: true, dt}); q = {x: r.x, y: r.y, heading: r.heading}; ask2 = !!r.ask;}
    assert.ok(!ask2 && q.x < -45 && q.y > 65 && Math.abs(q.heading - 321.2) < 3, `up the avenue (${q.x.toFixed(0)}, ${q.y.toFixed(0)}, ${q.heading.toFixed(0)})`);
  }
});
