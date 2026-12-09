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
  assert.ok(ARRIVAL.ms >= 1500 && ARRIVAL.ms <= 3500, 'short'); assert.equal(arrivalView(7).height, 1.65); assert.equal(arrivalView(-1).height, ARRIVAL.height);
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
