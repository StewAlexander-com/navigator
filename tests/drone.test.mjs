import test from 'node:test';
import assert from 'node:assert/strict';
import {DRONE, streetSpots, droneSpeed, droneStep, droneHeight, droneWant, skylineNear, avoid, droneFly, droneEye, droneFocus, riseView, streetTags, landmarkTags, screenAngle, separate} from '../src/drone.js';

test('the drone flies level at 15 mph and turns as on the ground', () => {
  let d = {x: 0, y: 0, heading: 90, height: 130};
  for (let i = 0; i < 60; i++) d = droneStep(d, {f: 1, dt: 1 / 60});
  assert.ok(Math.abs(d.x - 6.7) < 1e-9 && Math.abs(d.y) < 1e-9, 'one second forward, heading east: 6.7 m east'); assert.equal(d.height, 130, 'no up or down');
  assert.ok(Math.abs(6.7 * 2.23694 - 15) < .05, '6.7 m/s is 15 mph');
  const diag = droneStep({x: 0, y: 0, heading: 0, height: 130}, {f: 1, s: 1, dt: 1}); assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 6.7) < 1e-9, 'no faster on the diagonal');
  assert.equal(droneStep({x: 0, y: 0, heading: 350, height: 1}, {turn: 1, dt: 1}).heading, 55);
  const back = droneStep({x: 0, y: 0, heading: 0, height: 1}, {f: -1, dt: 1}); assert.ok(Math.abs(back.y + 6.7) < 1e-9);
});
test('it flies above the general skyline, eased, and never above the ceiling; a lone tower does not lift it', () => {
  assert.equal(droneWant(0), DRONE.height); assert.equal(droneWant(150), 190); assert.equal(droneWant(900), DRONE.ceiling);
  assert.equal(droneHeight(null, 150, 0), 190, 'starts at the right height'); const h = droneHeight(130, 150, .1); assert.ok(h > 130 && h < 190, 'eases toward it');
  const low = Array.from({length: 19}, (_, i) => ({ring: [[i * 10, 10]], height: 12})), town = [...low, {ring: [[50, 50]], height: 300}, {ring: [[900, 0]], height: 400}];
  assert.equal(skylineNear(town, 0, 0), 12, 'one tower among nineteen houses: the skyline is the houses'); assert.equal(skylineNear([], 0, 0), 0);
  const e = droneEye({x: 0, y: 0, heading: 0, height: 100}); assert.ok(Math.abs(e.y + 125) < 1e-9 && e.z === 100 && Math.abs(e.x) < 1e-9, 'the camera is behind the point looked at');
  const f = droneFocus(e, 0, 100); assert.ok(Math.abs(f.x) < 1e-9 && Math.abs(f.y) < 1e-9, 'and the point looked at follows from the camera');
});
test('collision avoidance: the drone stays out of anything that reaches its height, and slides round it', () => {
  const tower = {ring: [[-20, 40], [20, 40], [20, 80], [-20, 80]], height: 300}, house = {ring: [[-20, -80], [20, -80], [20, -40], [-20, -40]], height: 9}, solids = [tower, house];
  assert.equal(avoid({x: 0, y: -60}, solids, 130).moved, false, 'over a house: nothing to avoid');
  assert.equal(avoid({x: 0, y: 0}, solids, 130).moved, false, 'clear of the tower');
  const near = avoid({x: 0, y: 30}, solids, 130); assert.ok(near.moved && Math.abs(near.y - (40 - DRONE.margin)) < .1, `held ${DRONE.margin} m off the wall (${near.y.toFixed(1)})`);
  const inside = avoid({x: 15, y: 60}, solids, 130); assert.ok(inside.moved && inside.x >= 20 + DRONE.margin - .1, 'from inside, out through the nearest wall');
  assert.equal(avoid({x: 0, y: 60}, [{...tower, height: 100}], 130).moved, false, 'a building well below the drone is flown over');
  assert.equal(avoid({x: 0, y: 60}, [{...tower, height: 120}], 130).moved, true, 'one within 15 m of its height is not');
  // Flying north straight at the tower, slightly right of its centre: never inside the margin, and it gets past.
  let d = {x: 5, y: -150, heading: 0, height: 130}, closest = Infinity;
  for (let i = 0; i < 60 * 120 && d.y < 420; i++) {
    d = droneFly(d, {f: 1, dt: 1 / 60}, solids, 130);
    const e = droneEye(d), dx = Math.max(-20 - e.x, 0, e.x - 20), dy = Math.max(40 - e.y, 0, e.y - 80); closest = Math.min(closest, Math.hypot(dx, dy));
  }
  assert.ok(closest >= DRONE.margin - .2, `never closer than the margin (${closest.toFixed(1)} m)`); assert.ok(droneEye(d).y > 80, `and past the tower (${droneEye(d).y.toFixed(0)})`);
  // The climb column: any building counts, with a small margin.
  const up = avoid({x: 0, y: -60}, solids, -Infinity, DRONE.column); assert.ok(up.moved && Math.abs(up.y) > 80 || Math.abs(up.x) > 20, 'standing inside a house, the climb starts just outside it');
});
test('the climb into drone view goes from your eyes to the drone, smoothly', () => {
  const from = {eye: {x: 0, y: 0, z: 1.65}, look: {x: 0, y: 20, z: 1.65}}, to = {eye: {x: 0, y: 0, z: 130}, look: {x: 0, y: 110, z: 0}};
  const a = riseView(0, from, to), m = riseView(.5, from, to), z = riseView(1, from, to);
  assert.deepEqual(a.eye, from.eye); assert.equal(a.done, false); assert.deepEqual(z.eye, to.eye); assert.deepEqual(z.look, to.look); assert.equal(z.done, true);
  assert.ok(m.eye.x === 0 && m.eye.y === 0 && m.eye.z > 60 && m.eye.z < 70, 'straight up: no sideways movement when nothing is in the way');
  assert.ok(riseView(.1, from, to).eye.z - 1.65 < 5, 'a gentle start');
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
  const spots = streetSpots(roads, 0, 0).filter(t => t.name === 'Main Street'); assert.ok(spots.length > main.length && spots.length <= DRONE.spots, `more places offered for the page to choose from (${spots.length})`);
});
test('landmark tags: landmarks first, a few other names, never addresses, food places or duplicates', () => {
  const anchors = [
    {id: 1, buildingId: 1, name: 'City Hall', sub: 'Town hall', special: 'landmark', tier: 'name', x: 100, y: 0, height: 30},
    {id: 2, buildingId: 1, name: 'City Hall', special: 'landmark', tier: 'name', x: 110, y: 0, height: 30},
    {id: 3, buildingId: 3, name: 'Acme Building', tier: 'name', x: 10, y: 0, height: 12},
    {id: 4, buildingId: 4, name: '104 Elm Lane', tier: 'address', x: 5, y: 0}, {id: 5, buildingId: 5, name: 'Corner Cafe', special: 'food', tier: 'name', x: 5, y: 5},
    {id: 6, buildingId: 6, name: 'Old Mill', special: 'landmark', tier: 'name', x: 5000, y: 0},
    {id: 7, buildingId: 7, name: 'Universal Jewelers', nameBasis: 'A place mapped inside this building; the building itself has no name in OpenStreetMap.', tier: 'name', x: 8, y: 0}
  ];
  const tags = landmarkTags(anchors, 0, 0); assert.deepEqual(tags.map(t => t.name), ['City Hall', 'Acme Building']); assert.equal(tags[0].major, true); assert.equal(tags[0].z, 34, 'above the roof'); assert.equal(tags[0].sub, 'Town hall');
});
test('a street tag is turned to lie along its street but never upside down; overlapping tags give way', () => {
  assert.equal(screenAngle({x: 0, y: 0}, {x: 10, y: 0}), 0); assert.equal(Math.round(screenAngle({x: 0, y: 0}, {x: -10, y: -10})), 45); assert.equal(Math.round(screenAngle({x: 0, y: 0}, {x: 0, y: -10})), 90); assert.equal(Math.round(screenAngle({x: 0, y: 0}, {x: -10, y: 1})), -6);
  assert.deepEqual(separate([{x: 0, y: 0, w: 100, h: 20}, {x: 50, y: 5, w: 100, h: 20}, {x: 0, y: 40, w: 100, h: 20}, {x: 300, y: 0, w: 100, h: 20}]), [0, 2, 3]);
});

test('v0.1.100: holding forward for three seconds speeds the drone up, smoothly, to twice its starting speed', () => {
  assert.equal(droneSpeed(0), 6.7); assert.equal(droneSpeed(3), 6.7, 'nothing for the first three seconds'); assert.ok(Math.abs(droneSpeed(8) - 13.4) < 1e-9, 'twice the speed five seconds later'); assert.equal(droneSpeed(60), 13.4, 'and no faster');
  let last = 6.7; for (let h = 3; h <= 8; h += .1) {const v = droneSpeed(h); assert.ok(v >= last - 1e-9 && v - last < .35, 'rises without a jump'); last = v;}
  assert.ok(droneSpeed(3.5) - 6.7 < .25, 'a gentle start');
  // Flown: 3 s at the starting speed, then gathering.
  let d = {x: 0, y: 0, heading: 0, height: 130}; const dt = 1 / 60; for (let i = 0; i < 180; i++) d = droneStep(d, {f: 1, dt});
  assert.ok(Math.abs(d.y - 20.1) < .05, `20.1 m in the first three seconds (${d.y.toFixed(2)})`); assert.ok(Math.abs(d.speed - 6.7) < .01);
  for (let i = 0; i < 360; i++) d = droneStep(d, {f: 1, dt}); assert.ok(Math.abs(d.speed - 13.4) < .01, `at top speed after nine seconds (${d.speed.toFixed(2)})`);
  // Letting go, flying backward or only sideways resets it; turning while flying forward does not.
  assert.equal(droneStep(d, {f: 0, dt}).held, 0); assert.equal(droneStep(d, {f: -1, dt}).held, 0); assert.equal(droneStep(d, {s: 1, dt}).held, 0); assert.ok(droneStep(d, {f: 1, turn: 1, dt}).held > 9);
  const again = droneStep(droneStep(d, {f: 0, dt}), {f: 1, dt}); assert.ok(Math.abs(again.speed - 6.7) < .01, 'back to the starting speed after letting go');
  assert.equal(droneStep(d, {f: 0, s: 0, dt}).speed, 0, 'no speed when nothing is held');
});
