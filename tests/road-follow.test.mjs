import test from 'node:test';
import assert from 'node:assert/strict';
import {roadAt, followStep, FOLLOW} from '../src/road-follow.js';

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
  const state = {off: false}, {p, asked} = walk(state, {x: 0, y: 70, heading: 80}, 10);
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
