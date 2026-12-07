import test from 'node:test';
import assert from 'node:assert/strict';
import {applyMeasured, storeys, MEASURED} from '../src/measured.js';
import {buildingStyle} from '../src/building-style.js';

const box = (id, x, y, w, d, extra = {}) => ({id, bounds: [x, y, x + w, y + d], rings: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d]]], area: w * d, height: 10.4, heightDefault: true, style: buildingStyle({building: 'yes'}, {area: w * d, heightDefault: true}), ...extra});
test('a bare building=yes is open to measurement; a typed or used one is not', () => {
  assert.equal(buildingStyle({building: 'yes'}).open, true);
  for (const tags of [{building: 'house'}, {building: 'yes', shop: 'bakery'}, {building: 'yes', office: 'company'}, {building: 'yes', amenity: 'bank'}, {building: 'commercial'}]) assert.equal(buildingStyle(tags).open, undefined, JSON.stringify(tags));
});
test('measured heights replace defaults, and a small, low, free-standing untyped building becomes a house', () => {
  // The live case: 104 West Graham Street, Mebane. building=yes on a through street, so no rule called it a home and
  // it stood as a 10 m glazed block. Overture's height for it is under 5 m.
  const house = box('way/1', 0, 0, 12, 10), row1 = box('way/2', 40, 0, 8, 12), row2 = box('way/3', 48.5, 0, 8, 12), big = box('way/4', 0, 40, 30, 20), tagged = box('way/5', 80, 0, 10, 10, {heightDefault: false, height: 21}), none = box('way/6', 120, 0, 10, 10);
  const facts = new Map([['way/1', {height: 4.78}], ['way/2', {height: 5}], ['way/3', {height: 5}], ['way/4', {height: 6.2}], ['way/5', {height: 4}], ['way/9', {height: 3}]]);
  const got = applyMeasured([house, row1, row2, big, tagged, none], facts, {prior: true});
  assert.deepEqual(got, {buildings: 6, matched: 5, heights: 4, homes: 1, outbuildings: 0, neighbours: 0});
  assert.equal(house.height, 3.1, 'walls: the 4.8 m measured includes the roof'); assert.equal(house.style.kind, 1); assert.equal(house.style.evidence, 'measured height'); assert.equal(house.style.floorHeight, 3.1, 'one ordinary storey, not one 4.8 m storey');
  assert.equal(row1.style.kind, 0, 'a building in a row is not called a house'); assert.equal(row1.height, 5);
  assert.equal(big.style.kind, 0, 'nor a large one'); assert.equal(big.height, 6.2); assert.equal(big.style.floorHeight, 3.1, 'two storeys');
  assert.equal(tagged.height, 21, 'a height OpenStreetMap states wins'); assert.equal(none.height, 10.4, 'no measurement, no change');
  const lone = box('way/1', 0, 0, 12, 10); applyMeasured([lone], facts, {prior: false}); assert.equal(lone.style.kind, 0, 'not in a square that is not mostly small footprints'); assert.equal(lone.height, 4.8);
  const tall = box('way/1', 0, 0, 12, 10); applyMeasured([tall], new Map([['way/1', {height: 14}]]), {prior: true}); assert.equal(tall.style.kind, 0); assert.equal(tall.style.floorHeight, 3.5);
  const counted = box('way/1', 0, 0, 12, 10); applyMeasured([counted], new Map([['way/1', {height: 9, floors: 3}]]), {prior: true}); assert.equal(counted.height, 7.8); assert.equal(counted.style.floorHeight, 2.6, 'a recorded floor count is used: three storeys');
  const two = box('way/1', 0, 0, 12, 10); applyMeasured([two], new Map([['way/1', {height: 7.7}]]), {prior: true}); assert.equal(two.height, 6.2); assert.equal(two.style.floorHeight, 3.1, 'two storeys');
  const bad = box('way/1', 0, 0, 12, 10); applyMeasured([bad], new Map([['way/1', {height: 0.4}]]), {prior: true}); assert.equal(bad.height, 10.4);
});
test('storeys from a height: a house includes its roof', () => {
  assert.deepEqual([3, 4.8, 5.5, 7.7, 9].map(h => storeys(h, true)), [1, 1, 1, 2, 3]);
  assert.deepEqual([4, 7, 12, 30].map(h => storeys(h, false)), [1, 2, 3, 8]);
  assert.ok(MEASURED.timeoutMs <= 3000);
});
test('a small free-standing building with no measurement takes after its measured neighbours', () => {
  // 104 West Graham Street: 269 m², no height in Overture; the houses around it are measured at 4 to 6 m.
  const street = [0, 1, 2, 3, 4].map(i => box(`way/${i + 1}`, i * 25, 0, 12, 10)), missed = box('way/104', 50, 30, 18, 15), shop = box('way/200', 0, 60, 18, 15, {style: buildingStyle({building: 'yes', shop: 'bakery'}, {})}), far = box('way/300', 900, 0, 12, 10);
  const facts = new Map(street.map((b, i) => [b.id, {height: [4.2, 4.8, 5.5, 4.4, 6][i]}]));
  const got = applyMeasured([...street, missed, shop, far], facts, {prior: true});
  assert.equal(got.homes, 5); assert.equal(got.neighbours, 1);
  assert.equal(missed.style.kind, 1); assert.equal(missed.style.evidence, 'measured neighbours'); assert.equal(missed.height, 3.1, 'like the median house'); assert.equal(missed.style.floorHeight, 3.1);
  assert.notEqual(shop.style.kind, 1, 'a shop stays a shop'); assert.equal(shop.height, 10.4);
  assert.equal(far.style.kind, 0, 'no measured neighbours within reach'); assert.equal(far.height, 10.4);
});
test('a shed is a shed, and does not turn the house beside it into a row building', () => {
  const house = box('way/1', 0, 0, 12, 10), shed = box('way/2', 12.3, 0, 5, 6);
  const got = applyMeasured([house, shed], new Map([['way/1', {height: 5}], ['way/2', {height: 3}]]), {prior: true});
  assert.equal(got.homes, 1); assert.equal(got.outbuildings, 1); assert.equal(house.style.kind, 1); assert.equal(shed.style.kind, 5); assert.equal(shed.height, 3, 'a shed keeps its measured height');
});
test('two separate houses on a slanted street are both free-standing, though their bounding boxes overlap', () => {
  const turn = (pts, a) => pts.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]), a = Math.PI / 4;
  const mk = (id, x) => {const ring = turn([[x, 0], [x + 12, 0], [x + 12, 10], [x, 10]], a), xs = ring.map(p => p[0]), ys = ring.map(p => p[1]); return {...box(id, 0, 0, 12, 10), rings: [ring], bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]};};
  const one = mk('way/1', 0), two = mk('way/2', 16), joined = mk('way/3', 28.4);
  applyMeasured([one, two, joined], new Map([['way/1', {height: 4}], ['way/2', {height: 4}], ['way/3', {height: 4}]]), {prior: true});
  assert.equal(one.style.kind, 1, '4 m from its neighbour'); assert.equal(two.style.kind, 0, '0.4 m from the next: a row'); assert.equal(joined.style.kind, 0);
});
