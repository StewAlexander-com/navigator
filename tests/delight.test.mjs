import test from 'node:test';
import assert from 'node:assert/strict';
import {ARRIVAL, arrivalView, approachBearing, footstep, STEP, readPassport, stampPassport, stampTilt, PASSPORT} from '../src/delight.js';

test('the arrival starts as an aerial view behind and to one side of the spot and ends standing in the street', () => {
  const a = arrivalView(0), z = arrivalView(1);
  assert.equal(a.height, ARRIVAL.height); assert.equal(a.back, ARRIVAL.back); assert.equal(a.swing, ARRIVAL.swing); assert.equal(a.lookHeight, 0, 'looking at the landing spot');
  const down = Math.atan2(a.height, a.back) * 180 / Math.PI; assert.ok(down > 35 && down < 55, `an aerial view, not a plan: ${down.toFixed(0)} degrees down`);
  assert.deepEqual([z.height, z.back, z.swing, z.lookHeight, z.done], [1.65, 0, 0, 1.65, true], 'exactly the ordinary street view: at your eye, looking level along your heading'); assert.ok(z.ahead > 0);
  // The view turns evenly from 'at the spot' to 'along your heading': half way through, half turned.
  const mid = arrivalView(.5); assert.ok(Math.abs(mid.ahead - mid.back) < 1e-9);
  let last = arrivalView(0), still = 0; for (let u = .05; u <= 1.0001; u += .05) {const v = arrivalView(u); assert.ok(v.height <= last.height + 1e-9 && v.back <= last.back + 1e-9, 'only ever comes down and closer'); if (last.height - v.height < .2 && u < .9) still++; last = v;}
  assert.equal(still, 0, 'no dead stretch');
  assert.ok(arrivalView(.1).height < ARRIVAL.height - 3, 'moving from the start: v0.1.71 had fallen 0.8 m of 190 by now');
  // Near the end it runs along the street: low, with distance still to cover.
  const late = arrivalView(.8); assert.ok(late.height < 8 && late.back > 10, `${late.height.toFixed(1)} m up, ${late.back.toFixed(0)} m back`);
  assert.ok(ARRIVAL.ms >= 3500 && ARRIVAL.ms <= 6000, 'unhurried, but not a wait'); assert.equal(arrivalView(7).height, 1.65); assert.equal(arrivalView(-1).height, ARRIVAL.height);
});
test('footsteps are two centimetres, fade in and out, and do not rattle at a run', () => {
  const s = {}; let max = 0; for (let k = 0; k < 120; k++) max = Math.max(max, footstep(s, 2.5 / 60, 1 / 60));
  assert.ok(max > .015 && max <= STEP.rise + 1e-9, `walking: ${max}`);
  for (let k = 0; k < 60; k++) footstep(s, 0, 1 / 60); assert.equal(footstep(s, 0, 1 / 60), 0, 'still when standing');
  const run = {}; let flips = 0, prev = 0; for (let k = 0; k < 120; k++) {const v = footstep(run, 10 / 60, 1 / 60); if (v < .002 && prev >= .002) flips++; prev = v;}
  assert.ok(flips <= 5, `no more than ${STEP.cadence} steps a second at a run (${flips} in 2 s)`);
});
test('the passport stamps a place once, keeps it, and survives a broken store', () => {
  const store = new Map(), storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
  const first = stampPassport(storage, {id: 'way/94081127', name: "Magellan's Cross Pavilion", place: 'Cebu', lat: 10.2935644, lng: 123.9019563}, new Date('2026-12-09T19:00:00Z'));
  assert.equal(first.fresh, true); assert.deepEqual(first.stamp, {id: 'way/94081127', name: "Magellan's Cross Pavilion", place: 'Cebu', lat: 10.2936, lng: 123.902, date: '2026-12-09'});
  const again = stampPassport(storage, {id: 'way/94081127', name: 'x'}, new Date('2027-01-01T00:00:00Z')); assert.equal(again.fresh, false); assert.equal(again.stamp.date, '2026-12-09', 'the first visit stands');
  stampPassport(storage, {id: 'way/2', name: 'Arc de Triomphe', place: 'Paris'}); assert.deepEqual(readPassport(storage).map(s => s.name), ['Arc de Triomphe', "Magellan's Cross Pavilion"], 'newest first');
  store.set(PASSPORT.key, '{not json'); assert.deepEqual(readPassport(storage), []);
  const full = {getItem: () => null, setItem: () => {throw new Error('quota');}}; assert.equal(stampPassport(full, {id: 'a', name: 'A'}).fresh, true, 'still stamps the card');
  assert.deepEqual(readPassport(null), []);
  for (const id of ['way/1', 'node/99', 'relation/12345']) {assert.ok(Math.abs(stampTilt(id)) <= 9); assert.equal(stampTilt(id), stampTilt(id));}
});

test('v0.1.73: the fly-in comes in along the road, from the direction nearer the way you face', () => {
  assert.equal(approachBearing(90, 80), 90); assert.equal(approachBearing(90, 250), 270); assert.equal(approachBearing(10, 350), 10); assert.equal(approachBearing(0, 180), 180);
  assert.equal(approachBearing(undefined, 40), null, 'no road: the side-on swing');
});
import {SURVEY, surveyView, surveyHeight, descentView, planDescent, hits, CLEAR} from '../src/delight.js';
const block = (x0, y0, x1, y1, height) => ({ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], height});
const flight = (spot, plan, n = 400) => Array.from({length: n + 1}, (_, i) => {const v = descentView(i / n, plan), b = v.bearing * Math.PI / 180; return {x: spot.x - Math.sin(b) * v.back, y: spot.y - Math.cos(b) * v.back, z: v.height};});
test('v0.1.74: the survey circles the spot slowly, above everything near, until asked to land', () => {
  const a = surveyView(0, 90), b = surveyView(10, 90); assert.deepEqual([a.bearing, a.back, a.height], [90, ARRIVAL.back, ARRIVAL.height]); assert.equal(b.bearing, 90 + SURVEY.rate * 10);
  assert.ok(360 / SURVEY.rate >= 30, 'a full circle takes at least half a minute: a look round, not a spin'); assert.ok(SURVEY.max >= 8 && SURVEY.max <= 20);
  assert.equal(surveyHeight([]), ARRIVAL.height); assert.equal(surveyHeight([block(0, 0, 10, 10, 30)]), ARRIVAL.height); assert.equal(surveyHeight([block(0, 0, 10, 10, 320)]), 320 + SURVEY.clearance, 'over a skyscraper');
});
test('v0.1.74: a point is in a building when inside its outline, or within the margin of it, below its top', () => {
  const b = [block(10, -5, 30, 5, 20)];
  assert.equal(hits({x: 20, y: 0, z: 10}, b), true); assert.equal(hits({x: 20, y: 0, z: 30}, b), false, 'above it'); assert.equal(hits({x: 20, y: 0, z: 21}, b), true, 'within the margin of the roof');
  assert.equal(hits({x: 8.5, y: 0, z: 5}, b), true, 'within the margin of the wall'); assert.equal(hits({x: 0, y: 0, z: 5}, b), false); assert.equal(hits({x: 0, y: 0, z: 5}, []), false);
});
test('v0.1.74: the way down never passes through a building, whatever stands round the spot', () => {
  const spot = {x: 0, y: 0};
  // An open road running north-south with nothing near: the long glide along it, nearer the heading.
  const open = planDescent(spot, {from: 40, heading: 10, road: 0, blockers: []}); assert.deepEqual([open.approach, open.reach, open.clear], [0, 1, true]);
  // A street canyon: 20 m buildings both sides of a 12 m street. Still the glide down the street.
  const canyon = [block(-60, -200, -6, 200, 20), block(6, -200, 60, 200, 20)], c = planDescent(spot, {from: 250, heading: 90, road: 0, blockers: canyon});
  assert.equal(c.clear, true); assert.ok(c.approach === 0 || c.approach === 180, 'down the street'); assert.ok(!flight(spot, c).some(p => hits(p, canyon, CLEAR.margin - 1)), 'checked again at 400 points of the true curve');
  // The street is blocked at one end by a tower: come in from the other end.
  const tower = [...canyon, block(-6, -120, 6, -20, 90)], t = planDescent(spot, {from: 0, heading: 5, road: 0, blockers: tower});
  assert.equal(t.clear, true); assert.ok(!flight(spot, t).some(p => hits(p, tower, CLEAR.margin - 1))); assert.notDeepEqual([t.approach, t.reach], [0, 1], 'not the blocked glide');
  // A courtyard: walls on every side, 6 m from the spot, 25 m tall. Only a steep way in is clear.
  const yard = [block(-80, 6, 80, 80, 25), block(-80, -80, 80, -6, 25), block(-80, -6, -6, 6, 25), block(6, -6, 80, 6, 25)], y = planDescent(spot, {from: 120, heading: 0, road: null, blockers: yard});
  assert.equal(y.clear, true); assert.ok(y.reach < 1, 'steeper'); assert.ok(!flight(spot, y).some(p => hits(p, yard, CLEAR.margin - 1)));
  // Every plan starts where the survey was and ends standing at the spot, looking level.
  for (const plan of [open, c, t, y]) {const a = descentView(0, plan), z = descentView(1, plan); assert.ok(Math.abs(a.bearing - plan.from) < 1e-6 && a.height === plan.height); assert.deepEqual([z.back, z.height, z.lookHeight], [0, 1.65, 1.65]);}
  // Random towns: 300 trials of scattered blocks, never a hit.
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 300; k++) {
    const town = Array.from({length: 40}, () => {const x = rnd() * 400 - 200, y = rnd() * 400 - 200, w = 8 + rnd() * 40, d = 8 + rnd() * 40; return block(x, y, x + w, y + d, 4 + rnd() * 80);}).filter(b => !hits({x: 0, y: 0, z: 0}, [b], 5));
    const plan = planDescent(spot, {from: rnd() * 360, heading: rnd() * 360, road: rnd() < .8 ? rnd() * 360 : null, height: surveyHeight(town), blockers: town});
    assert.equal(plan.clear, true, `trial ${k}`); assert.ok(!flight(spot, plan, 300).some(p => hits(p, town, CLEAR.margin - 1)), `trial ${k}: clear along the whole flight`);
  }
});
