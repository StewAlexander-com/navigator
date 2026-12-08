import test from 'node:test';
import assert from 'node:assert/strict';
import {landmarkShape, shapeFromEntity, shapeFromText, enrichLandmarks} from '../src/landmarks.js';
import {buildingStyle} from '../src/building-style.js';
import {miniLabels, MINI} from '../src/minimap.js';

const cross = {building: 'yes', material: 'stone', name: "Magellan's Cross Pavilion", wikidata: 'Q107462441'};
test('a landmark takes its shape from tags, then from a word in its name', () => {
  assert.equal(landmarkShape(cross, 80), 'pavilion', "Magellan's Cross: generic building, notable, named a pavilion");
  assert.equal(buildingStyle(cross, {area: 80, heightDefault: true}).shape, 'pavilion');
  assert.equal(landmarkShape({building: 'yes', name: 'Pavilion Cafe', amenity: 'cafe', wikidata: 'Q1'}, 80), null, 'a cafe called Pavilion is a cafe');
  assert.equal(landmarkShape({building: 'yes', name: 'The Pavilion'}, 80), null, 'a name alone, with nothing marking the place notable, is not enough');
  assert.equal(landmarkShape({building: 'retail', name: 'Lighthouse Mall', wikidata: 'Q1'}, 900), null, 'a typed building keeps its type');
  assert.equal(landmarkShape({building: 'yes', name: 'Castle Pavilion', tourism: 'attraction'}, 9000), null, 'too large for a name word');
  assert.equal(landmarkShape({man_made: 'obelisk'}, 9), 'obelisk');
  assert.equal(landmarkShape({building: 'yes', historic: 'castle'}, 3000), 'fort');
  assert.equal(landmarkShape({building: 'yes', man_made: 'lighthouse'}, 60), 'lighthouse');
  assert.equal(landmarkShape({building: 'triumphal_arch'}, 900), 'arch'); assert.equal(landmarkShape({building: 'yes', historic: 'city_gate'}, 200), 'arch'); assert.equal(landmarkShape({building: 'bell_tower'}, 40), 'tower');
  assert.equal(landmarkShape({building: 'yes', historic: 'monument'}, 20), 'obelisk', 'a small untyped monument is a shaft');
  assert.equal(landmarkShape({building: 'yes', historic: 'monument'}, 150), 'pavilion');
  assert.equal(landmarkShape({building: 'yes', historic: 'monument'}, 2000), null, 'a large one stays a building');
  assert.equal(landmarkShape({building: 'house'}, 100), null);
  assert.equal(shapeFromText('Faro de Punta'), 'lighthouse'); assert.equal(shapeFromText('Arc de Triomphe'), 'arch'); assert.equal(shapeFromText('Office tower'), null);
});
const entity = (classes, description, height) => ({claims: {P31: classes.map(id => ({mainsnak: {datavalue: {value: {id}}}})), ...(height ? {P2048: [{mainsnak: {datavalue: {value: {amount: '+' + height, unit: 'http://www.wikidata.org/entity/Q11573'}}}}]} : {})}, descriptions: {en: {value: description}}});
test('a Wikidata entity gives a shape by class, then by description, and a height in metres', () => {
  assert.deepEqual(shapeFromEntity(entity(['Q276173'], 'stone kiosk in Cebu City'), 80), {shape: 'pavilion', height: null});
  assert.deepEqual(shapeFromEntity(entity(['Q41176'], 'obelisk in Washington, D.C.', 169), 300), {shape: 'obelisk', height: 169});
  assert.equal(shapeFromEntity(entity(['Q41176'], 'office building in Durham'), 900).shape, null);
  assert.equal(shapeFromEntity(undefined, 50).shape, null);
});
test('the lookup is one bounded request and changes only unshaped buildings with an id', async () => {
  const buildings = [{wikidata: 'Q107462441', area: 80, heightDefault: true, height: 12, style: {kind: 0}}, {wikidata: 'Q2', area: 80, style: {kind: 0, shape: 'church'}}, {style: {kind: 0}}, {wikidata: 'Q3', area: 500, heightDefault: true, height: 12, style: {kind: 1}}];
  const urls = [], fetcher = async url => {urls.push(url); return {ok: true, json: async () => ({entities: {Q107462441: entity(['Q276173'], 'stone kiosk'), Q3: entity(['Q41176'], 'office building')}})};};
  assert.equal(await enrichLandmarks(buildings, fetcher), 1);
  assert.equal(urls.length, 1); assert.match(urls[0], /ids=Q107462441\|Q3&/); assert.match(urls[0], /origin=\*/);
  assert.equal(buildings[0].style.shape, 'pavilion'); assert.equal(buildings[1].style.shape, 'church'); assert.equal(buildings[3].style.shape, undefined);
  assert.equal(await enrichLandmarks([{style: {}}], () => {throw new Error('no request without ids');}), 0);
  await assert.rejects(enrichLandmarks([{wikidata: 'Q1', style: {}}], async () => {throw new Error('offline');}), 'the caller catches failures');
});
test('the overview shows few names: the street you are on first, then the nearest, clear of the scale bar', () => {
  const line = (name, a, b, width = 8) => ({name, highway: 'residential', width, points: Array.from({length: 31}, (_, i) => [a[0] + (b[0] - a[0]) * i / 30, a[1] + (b[1] - a[1]) * i / 30])});
  const roads = [line('Own Street', [0, -200], [0, 200], 6), line('Near Avenue', [-200, 40], [200, 40], 6), line('Far Boulevard', [-200, 140], [200, 140], 20), line('Mid Road', [-200, -80], [200, -80], 6), line('Low Lane', [-200, -150], [200, -150], 6), line('West Way', [-110, -200], [-110, 200], 6)];
  const font = 17.6, got = miniLabels(roads, {x: 0, y: 0}, {font, first: 'Own Street'});
  assert.ok(got.length <= MINI.labels && got.length >= 3, `${got.length} names`);
  assert.equal(got[0].text, 'Own St'); assert.equal(got[1].text, 'Near Ave', 'nearest next, not the widest');
  for (const l of got) for (const z of MINI.avoid) assert.ok(Math.hypot(l.x - z.x, l.y - z.y) >= z.r, `${l.text} is clear of the scale and the N`);
  assert.ok(miniLabels(roads, {x: 0, y: 0}, {font: 9.6, first: 'Own Street', max: MINI.big.labels}).length > got.length, 'enlarged, more names fit');
});
import {parseWorld, buildGeometry} from '../src/world.js';
test('v0.1.61: a landmark mapped as 3D parts keeps its parts, as stone and not as glazed walls', () => {
  // The Arc de Triomphe: building=triumphal_arch with sixteen building:part ways. Its parts were drawn with office windows.
  const lat = 48.8738, lon = 2.295, n = (id, dx, dy) => ({type: 'node', id, lat: lat + dy / 110574, lon: lon + dx / 73200});
  const sq = (base, x0, y0, x1, y1) => [n(base, x0, y0), n(base + 1, x1, y0), n(base + 2, x1, y1), n(base + 3, x0, y1)];
  const way = (id, base, tags) => ({type: 'way', id, nodes: [base, base + 1, base + 2, base + 3, base], tags});
  const raw = {elements: [...sq(10, 0, 0, 45, 22), ...sq(20, 0, 0, 12, 22), ...sq(30, 33, 0, 45, 22), ...sq(40, 0, 0, 45, 22),
    way(1, 10, {building: 'triumphal_arch', height: '50', name: 'Arc de Triomphe'}), way(2, 20, {'building:part': 'yes', height: '32'}), way(3, 30, {'building:part': 'yes', height: '32'}), way(4, 40, {'building:part': 'yes', height: '50', min_height: '32'}),
    n(90, -80, -60), n(91, 80, -60), {type: 'way', id: 9, nodes: [90, 91], tags: {highway: 'primary', name: 'Place'}}]};
  const world = parseWorld(raw, [lon, lat]), arc = world.buildings.find(b => b.name === 'Arc de Triomphe');
  assert.equal(arc.style.shape, 'arch'); assert.equal(arc.style.surface, 41); assert.equal(arc.hasParts, true); assert.equal(world.parts.length, 3);
  const g = buildGeometry(world), codes = new Set([...g.style].filter((_, i) => i % 2 === 0));
  assert.deepEqual([...codes], [41], 'every wall and roof of its parts is plain masonry');
  assert.equal(buildingStyleOf({building: 'church'}).surface, 34); assert.equal(buildingStyleOf({building: 'warehouse'}).surface, undefined); assert.equal(buildingStyleOf({building: 'house'}).surface, undefined);
});
import {buildingStyle as buildingStyleOf} from '../src/building-style.js';
