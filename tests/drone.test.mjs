import test from 'node:test';
import assert from 'node:assert/strict';
import {DRONE, droneStep, droneHeight, droneWant, tallestNear, droneEye, streetTags, landmarkTags, screenAngle, separate} from '../src/drone.js';

test('the drone flies level at 15 mph and turns as on the ground', () => {
  let d = {x: 0, y: 0, heading: 90, height: 130};
  for (let i = 0; i < 60; i++) d = droneStep(d, {f: 1, dt: 1 / 60});
  assert.ok(Math.abs(d.x - 6.7) < 1e-9 && Math.abs(d.y) < 1e-9, 'one second forward, heading east: 6.7 m east'); assert.equal(d.height, 130, 'no up or down');
  assert.ok(Math.abs(6.7 * 2.23694 - 15) < .05, '6.7 m/s is 15 mph');
  const diag = droneStep({x: 0, y: 0, heading: 0, height: 130}, {f: 1, s: 1, dt: 1}); assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 6.7) < 1e-9, 'no faster on the diagonal');
  assert.equal(droneStep({x: 0, y: 0, heading: 350, height: 1}, {turn: 1, dt: 1}).heading, 55);
  const back = droneStep({x: 0, y: 0, heading: 0, height: 1}, {f: -1, dt: 1}); assert.ok(Math.abs(back.y + 6.7) < 1e-9);
});
test('it flies clear of the tallest building nearby, eased, and never above the ceiling', () => {
  assert.equal(droneWant(0), DRONE.height); assert.equal(droneWant(200), 250); assert.equal(droneWant(900), DRONE.ceiling);
  assert.equal(droneHeight(null, 200, 0), 250, 'starts at the right height'); const h = droneHeight(130, 200, .1); assert.ok(h > 130 && h < 250, 'eases toward it');
  assert.equal(tallestNear([{ring: [[10, 10]], height: 80}, {ring: [[900, 0]], height: 300}], 0, 0), 80, 'only buildings within reach count');
  const e = droneEye({x: 0, y: 0, heading: 0, height: 100}); assert.ok(Math.abs(e.y + 85) < 1e-9 && e.z === 100 && Math.abs(e.x) < 1e-9, 'the camera is behind the point looked at');
});
test('street tags: named streets within reach, bigger roads first, repeated along a long street, lying along it', () => {
  const roads = [
    {name: 'Main Street', highway: 'primary', points: [[-400, 0], [-200, 0], [0, 0], [200, 0], [400, 0]]},
    {name: 'Elm Lane', highway: 'residential', points: [[50, -60], [50, 60]]},
    {name: '', highway: 'service', points: [[0, 0], [30, 30]]}, {name: 'Canal Path', highway: 'footway', points: [[0, 10], [80, 10]]},
    {name: 'Far Road', highway: 'primary', points: [[2000, 0], [2100, 0]]}
  ];
  const tags = streetTags(roads, 0, 0); const names = tags.map(t => t.name);
  assert.deepEqual([...new Set(names)], ['Main Street', 'Elm Lane'], 'nameless ways, footpaths and far roads are left out; the primary road comes first');
  const main = tags.filter(t => t.name === 'Main Street'); assert.ok(main.length >= 2 && main.length <= DRONE.perStreet, `repeated along its length (${main.length})`);
  assert.ok(main.every(t => Math.abs(Math.abs(t.dx) - 1) < 1e-9 && Math.abs(t.dy) < 1e-9), 'each lies along the street');
  for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) assert.ok(Math.hypot(main[i].x - main[j].x, main[i].y - main[j].y) >= DRONE.repeat);
  assert.ok(streetTags(roads, 0, 0, {max: 1}).length === 1);
});
test('landmark tags: landmarks first, a few other names, never addresses, food places or duplicates', () => {
  const anchors = [
    {id: 1, buildingId: 1, name: 'City Hall', sub: 'Town hall', special: 'landmark', tier: 'name', x: 100, y: 0, height: 30},
    {id: 2, buildingId: 1, name: 'City Hall', special: 'landmark', tier: 'name', x: 110, y: 0, height: 30},
    {id: 3, buildingId: 3, name: 'Acme Building', tier: 'name', x: 10, y: 0, height: 12},
    {id: 4, buildingId: 4, name: '104 Elm Lane', tier: 'address', x: 5, y: 0}, {id: 5, buildingId: 5, name: 'Corner Cafe', special: 'food', tier: 'name', x: 5, y: 5},
    {id: 6, buildingId: 6, name: 'Old Mill', special: 'landmark', tier: 'name', x: 5000, y: 0}
  ];
  const tags = landmarkTags(anchors, 0, 0); assert.deepEqual(tags.map(t => t.name), ['City Hall', 'Acme Building']); assert.equal(tags[0].major, true); assert.equal(tags[0].z, 34, 'above the roof'); assert.equal(tags[0].sub, 'Town hall');
});
test('a street tag is turned to lie along its street but never upside down; overlapping tags give way', () => {
  assert.equal(screenAngle({x: 0, y: 0}, {x: 10, y: 0}), 0); assert.equal(Math.round(screenAngle({x: 0, y: 0}, {x: -10, y: -10})), 45); assert.equal(Math.round(screenAngle({x: 0, y: 0}, {x: 0, y: -10})), 90); assert.equal(Math.round(screenAngle({x: 0, y: 0}, {x: -10, y: 1})), -6);
  assert.deepEqual(separate([{x: 0, y: 0, w: 100, h: 20}, {x: 50, y: 5, w: 100, h: 20}, {x: 0, y: 40, w: 100, h: 20}, {x: 300, y: 0, w: 100, h: 20}]), [0, 2, 3]);
});
