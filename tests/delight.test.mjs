import test from 'node:test';
import assert from 'node:assert/strict';
import {ARRIVAL, arrivalView, footstep, STEP, readPassport, stampPassport, stampTilt, PASSPORT} from '../src/delight.js';

test('the arrival starts as a bird\'s eye behind the spot and ends standing in the street', () => {
  const a = arrivalView(0), z = arrivalView(1), mid = arrivalView(.5);
  assert.equal(a.height, ARRIVAL.height); assert.equal(a.back, ARRIVAL.back); assert.equal(a.ahead, 0); assert.equal(a.lookHeight, 0, 'looking down at the landing spot');
  assert.deepEqual([z.height, z.back, z.ahead, z.lookHeight, z.done], [1.65, 0, 20, 1.65, true], 'exactly the ordinary street view');
  let last = Infinity; for (let u = 0; u <= 1.0001; u += .05) {const v = arrivalView(u); assert.ok(v.height <= last + 1e-9, 'only ever descends'); last = v.height;}
  assert.ok(mid.height > 60 && mid.height < 130); assert.ok(ARRIVAL.ms >= 1500 && ARRIVAL.ms <= 3500, 'short');
  assert.equal(arrivalView(7).height, 1.65); assert.equal(arrivalView(-1).height, ARRIVAL.height);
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
