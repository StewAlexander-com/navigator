import test from 'node:test';
import assert from 'node:assert/strict';
import {landmarkShape, shapeFromEntity, shapeFromText, enrichLandmarks, shapeFromPlaces} from '../src/landmarks.js';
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
import {materialSurface} from '../src/landmarks.js';
import {buildImpostors} from '../src/world.js';
const at = (lat, lon) => {const n = (id, dx, dy) => ({type: 'node', id, lat: lat + dy / 110574, lon: lon + dx / (111320 * Math.cos(lat * Math.PI / 180))}); return {n, sq: (base, x0, y0, x1, y1) => [n(base, x0, y0), n(base + 1, x1, y0), n(base + 2, x1, y1), n(base + 3, x0, y1)], way: (id, base, tags) => ({type: 'way', id, nodes: [base, base + 1, base + 2, base + 3, base], tags}), road: [n(90, -300, -200), n(91, 300, -200), {type: 'way', id: 9, nodes: [90, 91], tags: {highway: 'primary', name: 'Road'}}]};};
const tops = g => {let top = 0; const codes = new Set(); for (let i = 0; i < g.position.length / 3; i++) {top = Math.max(top, g.position[i * 3 + 2]); codes.add(g.style[i * 2]);} return {top, codes: [...codes].sort()};};
test('v0.1.61: a building that is all roof is a pyramid from the ground, in its material', () => {
  // The Louvre pyramid: height 21.65, roof:height 21.65, glass. The Great Pyramid: 138.8 / 138, brick-coloured stone.
  for (const [tags, code, h] of [[{building: 'yes', 'building:material': 'glass', height: '21.65', 'roof:height': '21.65', 'roof:material': 'glass', 'roof:shape': 'pyramidal', name: 'Pyramide du Louvre'}, 36, 21.65], [{building: 'yes', height: '138.8', 'roof:height': '138', 'roof:material': 'brick', 'roof:shape': 'pyramidal', historic: 'tomb'}, 41, 138.8]]) {
    const {sq, way, road} = at(30, 31), world = parseWorld({elements: [...sq(10, 0, 0, 34, 34), way(1, 10, tags), ...road]}, [31, 30]), b = world.buildings[0];
    assert.equal(b.roof.shape, 'pyramid'); assert.ok(b.roof.height >= h * .99, 'the roof is not capped at 60 % any more'); assert.equal(b.roof.surface, code);
    const near = buildGeometry(world), n = tops(near); assert.ok(Math.abs(n.top - h) < .01); assert.deepEqual(n.codes, [code], 'no windowed walls');
    // Every face slopes: nothing is vertical except (for the Great Pyramid) under a metre of wall.
    let upright = 0; for (let i = 0; i < near.normal.length / 3; i++) if (Math.abs(near.normal[i * 3 + 2]) < .05 && near.position[i * 3 + 2] > 1) upright++; assert.equal(upright, 0);
    const far = tops(buildImpostors(world)); assert.ok(Math.abs(far.top - h) < .01); assert.deepEqual(far.codes, [code], 'a pyramid from afar too');
  }
});
test('v0.1.61: parts take their stated material, and a dome roof is a dome', () => {
  assert.deepEqual(['steel', 'marble', 'glass', 'copper', 'wood', ''].map(materialSurface), [43, 41, 36, 36, null, null]);
  const {sq, way, road} = at(48.8584, 2.2945);
  // The Eiffel Tower: steel parts with no outline building. The Capitol: a marble drum under a dome.
  const world = parseWorld({elements: [...sq(10, 0, 0, 30, 30), ...sq(20, 100, 0, 130, 30), way(1, 10, {'building:part': 'yes', 'building:material': 'steel', height: '57'}), way(2, 20, {'building:part': 'yes', 'building:material': 'marble', height: '60', min_height: '30', 'roof:shape': 'dome', 'roof:material': 'copper'}), ...road]}, [2.2945, 48.8584]);
  const [steel, drum] = world.parts; assert.equal(steel.style.surface, 43); assert.equal(drum.style.surface, 41); assert.equal(drum.roof.shape, 'dome'); assert.equal(drum.roof.surface, 36);
  const g = buildGeometry(world), t = tops(g); assert.ok(Math.abs(t.top - 60) < .01, `dome top ${t.top}`); assert.deepEqual(t.codes, [36, 41, 43]);
  // A dome: many faces of different slopes at the top, not four.
  const slopes = new Set(); for (let i = 0; i < g.normal.length / 3; i++) if (g.style[i * 2] === 36) slopes.add(Math.round(g.normal[i * 3 + 2] * 10)); assert.ok(slopes.size >= 4, `${slopes.size} slopes`);
});

test('v0.1.82: a point inside a building that names it a stage makes it one; other names and shopfronts are left alone', () => {
  const stage = {area: 239, heightDefault: true, style: {kind: 0}, place: {name: 'Rowena Stage'}}, cafe = {area: 120, style: {kind: 3, storefront: true}, place: {name: 'Main Stage'}}, plain = {area: 100, style: {kind: 0}, place: {name: 'Rowena Bakery'}}, big = {area: 5000, style: {kind: 0}, place: {name: 'City Stage'}}, church = {area: 200, style: {kind: 6, shape: 'church'}, place: {name: 'Chapel Stage'}};
  assert.equal(shapeFromPlaces([stage, cafe, plain, big, church, {area: 50, style: {}}]), 1);
  assert.equal(stage.style.shape, 'stage'); assert.equal(stage.style.tagged, false); assert.equal(cafe.style.shape, undefined); assert.equal(plain.style.shape, undefined); assert.equal(big.style.shape, undefined); assert.equal(church.style.shape, 'church');
});

test('v0.1.83: the name of any single named point inside the building counts, not only a landmark or food place', () => {
  const stage = {area: 239, heightDefault: true, style: {kind: 1}, poi: {name: 'Rowena Stage', count: 1, type: 'stage'}}, several = {area: 239, style: {kind: 0}, poi: {name: 'Rowena Stage', count: 3, type: ''}};
  assert.equal(shapeFromPlaces([stage, several]), 1); assert.equal(stage.style.shape, 'stage'); assert.equal(several.style.shape, undefined, 'one of several tenants does not define the building');
});
