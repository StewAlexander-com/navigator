import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {TERRAIN, SOURCES, terrarium, decodePng, gridFor, place, heightAt, zoomFor, refuse, settle, compare, probePoints, loadLevel, createTerrainFeed, padMask, reliefAt, airFactor, risesAbove, drape} from '../src/terrain-data.js';
import {toLngLat, buildGeometry, buildImpostors, anchorPoint} from '../src/world.js';

// A PNG as a tile server would send it: 8-bit RGB, each row with the filter asked for (0 none … 4 Paeth).
function png(width, height, rgb, filter = y => y % 5) {
  const crcTable = Array.from({length: 256}, (_, n) => {let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;});
  const crc = b => {let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;};
  const chunk = (name, body) => {const out = Buffer.alloc(12 + body.length); out.writeUInt32BE(body.length, 0); out.write(name, 4, 'ascii'); body.copy(out, 8); out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length); return out;};
  const stride = width * 3, raw = Buffer.alloc((stride + 1) * height), at = (x, y) => x < 0 || y < 0 ? 0 : rgb[y * stride + x];
  for (let y = 0; y < height; y++) {
    const f = filter(y); raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const a = at(x - 3, y), b = at(x, y - 1), c = at(x - 3, y - 1), p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const guess = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      raw[y * (stride + 1) + 1 + x] = (rgb[y * stride + x] - guess) & 255;
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const packed = zlib.deflateSync(raw), half = packed.length >> 1;   // two IDAT chunks, as real files often have
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', packed.subarray(0, half)), chunk('IDAT', packed.subarray(half)), chunk('IEND', Buffer.alloc(0))]));
}
const encode = h => {const v = Math.round((h + 32768) * 256); return [v >> 16 & 255, v >> 8 & 255, v & 255];};
// A world to fetch: `land(lng, lat)` is the height everywhere. Tiles and point replies are made from it on request.
// Rolling country between 0 and 1,400 m: steep by the origin (about 40%), and never below the sea.
const ORIGIN = [11.39, 47.27], hill = (lng, lat) => 700 + 500 * Math.sin((lng - ORIGIN[0]) * 60) + 200 * Math.sin((lat - ORIGIN[1]) * 90);
const tileLngLat = (z, px, py, size) => [px / (2 ** z * size) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * py / (2 ** z * size)))) * 180 / Math.PI];
function world({land = hill, tiles = {}, points = land, down = [], calls = []} = {}) {
  return {calls,
    async bytes(url) {
      calls.push(url); const source = SOURCES.find(s => s.kind === 'tiles' && url.startsWith(s.url(0, 0, 0).split('/0/0/0')[0])), [z, x, y] = url.split('/').slice(-3).map(v => parseInt(v, 10));
      if (down.includes(source.id)) throw new Error('HTTP 503');
      const size = source.tile, f = tiles[source.id] || land, rgb = new Uint8Array(size * size * 3);
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) rgb.set(encode(f(...tileLngLat(z, x * size + i + .5, y * size + j + .5, size))), (j * size + i) * 3);
      return png(size, size, rgb);
    },
    // Stands in for the browser's image decoder (WebP in the page): here every tile is a PNG.
    pixels: async bytes => decodePng(bytes),
    async json(url) {
      calls.push(url); if (down.includes('open-meteo')) throw new Error('HTTP 429');
      const q = new URL(url).searchParams, lats = q.get('latitude').split(',').map(Number), lngs = q.get('longitude').split(',').map(Number);
      return {elevation: lats.map((lat, i) => points(lngs[i], lat))};
    }};
}
const near = () => gridFor('near', ORIGIN, 0, 0);

test('terrarium heights, and a PNG decoded without a canvas, every row filter', async () => {
  assert.equal(terrarium(128, 0, 0), 0); assert.equal(terrarium(130, 88, 128), 600.5); assert.equal(terrarium(0, 0, 0), -32768);
  const rgb = new Uint8Array(40 * 23 * 3); for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 37 + (i >> 3) * 11) & 255;
  const image = await decodePng(png(40, 23, rgb)); assert.equal(image.width, 40); assert.equal(image.height, 23); assert.equal(image.channels, 3); assert.deepEqual(Array.from(image.data), Array.from(rgb));
  await assert.rejects(decodePng(new Uint8Array(64)), /not a PNG/); await assert.rejects(decodePng(png(4, 4, new Uint8Array(48)).subarray(0, 50)), /cut short|short/);
});

test('a grid is centred on a rounded position, so nearby views ask for the same one', () => {
  const a = gridFor('near', ORIGIN, 0, 0), b = gridFor('near', ORIGIN, 300, -200); assert.equal(a.key, b.key, 'same grid 360 m away');
  assert.equal(a.span, 4800); assert.equal(a.n, 256); assert.ok(Math.abs(a.cell - 18.75) < 1e-9);
  assert.ok(Math.abs(a.x0 + a.span / 2) < 600 && Math.abs(a.y0 + a.span / 2) < 600, 'its centre is within the rounding of where you are');
  const moved = place({...a}, [ORIGIN[0] + .01, ORIGIN[1]]); assert.ok(Math.abs(moved.x0 - a.x0 + 755) < 5, 'the same grid, in a re-anchored area\'s metres');
  assert.notEqual(gridFor('near', ORIGIN, 3000, 0).key, a.key); assert.equal(gridFor('far', ORIGIN, 3000, 0).key, gridFor('far', ORIGIN, 0, 0).key, 'the far grid moves by tens of km');
  // One to four tiles for a grid, at any latitude, for either tile size.
  for (const lat of [0, 36, 47, 60, 70]) for (const kind of ['near', 'far']) for (const s of SOURCES.filter(s => s.kind === 'tiles')) {
    const g = gridFor(kind, [10, lat], 0, 0), z = zoomFor(g, s), width = 40075016.686 * Math.cos(g.lat * Math.PI / 180) / 2 ** z;
    assert.ok(z <= s.maxZoom && width >= g.span * .95 || z === s.maxZoom, `${kind} at ${lat}°, ${s.id}: zoom ${z}, tile ${Math.round(width)} m wide`);
  }
});

test('heights land where they belong: a sloping world read back through tiles, to the metre', async () => {
  const r = await loadLevel(near(), world()); assert.equal(r.verdict, 'confirmed'); assert.equal(r.level.source, 'aws'); assert.deepEqual(r.by, ['open-meteo']);
  for (const [x, y] of [[0, 0], [700, -300], [-1500, 1200], [2000, 2000]]) {const [lng, lat] = toLngLat(x, y, ORIGIN); assert.ok(Math.abs(heightAt(r.level, x, y) - hill(lng, lat)) < 1, `at ${x}, ${y}`);}
  assert.ok(r.level.max > r.level.min + 500 && r.level.ref > 400);
  assert.deepEqual(r.log.map(l => [l.source, l.what, l.ok]), [['aws', 'grid', true], ['open-meteo', 'check', true]], 'one grid, one sixteen-point check, no third source needed');
  assert.equal(r.log.length, 2);
});

test('the chain: each source failing in turn, and what is said of the result', async () => {
  // The first source down: the second gives the grid, the third confirms it.
  let r = await loadLevel(near(), world({down: ['aws']})); assert.equal(r.level.source, 'mapterhorn'); assert.equal(r.verdict, 'confirmed'); assert.deepEqual(r.by, ['open-meteo']);
  assert.equal(r.log[0].ok, false); assert.match(r.log[0].why, /503/);
  // The check source down (rate limited): the other tile source confirms instead.
  r = await loadLevel(near(), world({down: ['open-meteo']})); assert.equal(r.level.source, 'aws'); assert.equal(r.verdict, 'confirmed'); assert.deepEqual(r.by, ['mapterhorn']);
  // Only one source at all: used, and said to be unchecked.
  r = await loadLevel(near(), world({down: ['mapterhorn', 'open-meteo']})); assert.equal(r.level.source, 'aws'); assert.equal(r.verdict, 'single');
  // Only the point source: a coarse grid, still the right shape.
  r = await loadLevel(near(), world({down: ['aws', 'mapterhorn']})); assert.equal(r.level.source, 'open-meteo'); assert.equal(r.level.coarse, true); assert.equal(r.verdict, 'single');
  {const [lng, lat] = toLngLat(900, 400, ORIGIN); assert.ok(Math.abs(heightAt(r.level, 900, 400) - hill(lng, lat)) < 8, 'within a few metres, from points 340 m apart');}
  // Nothing answers: no level, and nothing thrown.
  r = await loadLevel(near(), world({down: ['aws', 'mapterhorn', 'open-meteo']})); assert.equal(r.level, null); assert.equal(r.verdict, 'unavailable'); assert.equal(r.log.length, 3);
});

test('validation: a wrong first source is outvoted by the two that agree', async () => {
  const wrong = (lng, lat) => hill(lng, lat) + 400;
  let r = await loadLevel(near(), world({tiles: {aws: wrong}}));
  assert.equal(r.level.source, 'mapterhorn', 'the grid comes from a source the others agree with'); assert.equal(r.verdict, 'confirmed'); assert.deepEqual(r.against, ['aws']); assert.deepEqual(r.by, ['open-meteo']);
  {const [lng, lat] = toLngLat(500, 500, ORIGIN); assert.ok(Math.abs(heightAt(r.level, 500, 500) - hill(lng, lat)) < 1);}
  // The check source is the odd one out: the two tile sources agree, the first is kept and confirmed.
  r = await loadLevel(near(), world({points: wrong})); assert.equal(r.level.source, 'aws'); assert.equal(r.verdict, 'confirmed'); assert.deepEqual(r.by, ['mapterhorn']); assert.deepEqual(r.against, ['open-meteo']);
  // All three differ: the first is used, flagged as disputed.
  r = await loadLevel(near(), world({tiles: {aws: wrong, mapterhorn: (a, b) => hill(a, b) - 400}})); assert.equal(r.verdict, 'disputed'); assert.equal(r.level.source, 'aws'); assert.equal(r.against.length, 2);
  // A disagreement with no third source to settle it is disputed too.
  r = await loadLevel(near(), world({tiles: {aws: wrong}, down: ['mapterhorn']})); assert.equal(r.verdict, 'disputed'); assert.deepEqual(r.against, ['open-meteo']);
});

test('agreement allows for surface models and steep country, and for sea floor against sea level', () => {
  assert.equal(compare([100, 110, 120], [112, 118, 131], 50).agree, true, 'a building-height difference is not a disagreement');
  assert.equal(compare([100, 110, 120], [160, 170, 180], 50).agree, false);
  assert.equal(compare([1000, 1500, 2000], [1100, 1620, 2090], 1500).agree, true, 'in 1500 m of relief, 180 m is the tolerance');
  assert.equal(compare([100, 100, 100, 100, 900], [100, 101, 99, 100, 100], 0).agree, true, 'one wild point does not decide it: the middle difference does');
  assert.equal(compare([-35, -80, 12], [0, 0, 14], 0).agree, true, 'sea floor in one, sea level in the other');
  assert.equal(compare([-420, -425], [-421, -424], 0).agree, true, 'land below sea level, agreed on');
  assert.equal(probePoints(near()).length, TERRAIN.probe ** 2);
});

test('a grid that is not heights is refused; small holes are filled; sea floor is levelled', () => {
  const g = near(), flat = v => new Float32Array(g.n * g.n).fill(v);
  assert.equal(refuse(g, flat(300)), null); assert.match(refuse(g, flat(NaN)), /number/); assert.match(refuse(g, flat(9500)), /height/); assert.match(refuse(g, flat(-32768)), /without data/);
  // A decoding fault: scattered 256 m steps (a wrong red value), as canvas noise would make.
  const noisy = flat(300); for (let i = 0; i < noisy.length; i += 37) noisy[i] += 512; assert.match(refuse(g, noisy), /impossible steps/);
  // A real cliff is not refused: a 600 m step along one line of the grid.
  const cliff = flat(300); for (let j = 0; j < g.n; j++) for (let i = 128; i < g.n; i++) cliff[j * g.n + i] = 900; assert.equal(refuse(g, cliff), null);
  const holed = flat(300); holed[1000] = holed[1001] = -32768; assert.equal(refuse(g, holed), null); assert.equal(holed[1000], 300); assert.equal(holed[1001], 300);
  // Sea floor (first source only): levelled to zero where the grid has land; kept where it is all below the sea.
  const coast = flat(40); for (let i = 0; i < 5000; i++) coast[i] = -60; const level = settle(g, coast, SOURCES[0]); assert.equal(level.min, 0); assert.equal(level.max, 40);
  const deadSea = settle(g, flat(-420), SOURCES[0]); assert.equal(deadSea.min, -420); assert.equal(heightAt(deadSea, 0, 0), -420);
  assert.equal(settle(g, flat(-3000), SOURCES[0]), null, 'open ocean is not land');
  assert.equal(settle(g, flat(-60).map((v, i) => i < 9 ? 5 : v), SOURCES[1]).min, -60, 'a source without sea floor is left as it is');
});

test('the feed: asks once, keeps a grid while you are near it, replaces it when you have gone, backs off a failure', async () => {
  let time = 0, changes = 0; const io = world(), feed = createTerrainFeed({io, onChange: () => changes++, now: () => time});
  // Wait for whatever a feed has in hand (however slow the machine), not for a fixed time.
  const settled = async (f = feed) => {for (let i = 0; i < 500; i++) {await new Promise(r => setTimeout(r, 20)); if (!Object.values(f.state()).some(s => s.loading)) return;}};
  feed.want(ORIGIN, 0, 0); feed.want(ORIGIN, 5, 5); await settled();
  let s = feed.state(); assert.equal(s.near.verdict, 'confirmed'); assert.equal(s.far.verdict, 'confirmed'); assert.equal(changes, 2); assert.ok(feed.levels().near && feed.levels().far);
  const asked = io.calls.length; feed.want(ORIGIN, 400, 300); await settled(); assert.equal(io.calls.length, asked, 'still near the grid in use: nothing is asked');
  const before = feed.levels().near; feed.want(ORIGIN, 2600, 0); assert.equal(feed.levels().near, before, 'the old grid stays until the new one has come'); await settled();
  assert.notEqual(feed.levels().near.key, before.key); assert.equal(feed.levels().far.key, gridFor('far', ORIGIN, 0, 0).key, 'the far grid did not need replacing');
  // Re-anchoring an area keeps the grids, in the new area's metres.
  const x0 = feed.levels().near.x0, there = toLngLat(1000, 0, ORIGIN); feed.place(there); assert.ok(Math.abs(feed.levels().near.x0 - (x0 - 1000)) < 1);
  // Nothing to be had: said so, and not asked again until the retry time has passed. Offline: not asked at all.
  const dead = world({down: ['aws', 'mapterhorn', 'open-meteo']}), none = createTerrainFeed({io: dead, now: () => time});
  none.want(ORIGIN, 0, 0); await settled(none); assert.equal(none.state().near.verdict, 'unavailable'); assert.equal(none.levels().near, null);
  const n = dead.calls.length; none.want(ORIGIN, 0, 0); await settled(none); assert.equal(dead.calls.length, n); time += TERRAIN.retry + 1; none.want(ORIGIN, 0, 0); await settled(none); assert.ok(dead.calls.length > n);
  const off = world(), offline = createTerrainFeed({io: {...off, online: () => false}}); offline.want(ORIGIN, 0, 0); await settled(offline); assert.equal(off.calls.length, 0);
});

test('relief as drawn: nil where you stand, flat round you on foot, true from the air', async () => {
  const {level} = await loadLevel(near(), world()), base = heightAt(level, 0, 0), on = {px: 0, py: 0, base};
  assert.equal(padMask(0), 0); assert.equal(padMask(TERRAIN.pad[0]), 0); assert.equal(padMask(TERRAIN.pad[1]), 1); assert.ok(padMask(600) > 0 && padMask(600) < 1);
  assert.equal(reliefAt(level, 0, 0, {...on, air: 1}), 0, 'you always stand at zero');
  assert.equal(reliefAt(level, 250, 0, {...on, air: 0}), 0, 'on foot the ground near you is flat');
  const true250 = heightAt(level, 250, 0) - base; assert.ok(Math.abs(true250) > 50); assert.ok(Math.abs(reliefAt(level, 250, 0, {...on, air: 1}) - true250) < 1e-6, 'from the air it has its true height');
  assert.ok(Math.abs(reliefAt(level, 1500, 0, {...on, air: 0}) - (heightAt(level, 1500, 0) - base)) < 1e-6, 'far hills are true even on foot');
  assert.equal(reliefAt(level, 250, 0, {...on, air: 1, shown: 0}), 0); assert.ok(Math.abs(reliefAt(level, 250, 0, {...on, air: 1, shown: .5}) - true250 / 2) < 1e-6, 'and it grows in');
  assert.equal(reliefAt(null, 250, 0, on), 0);
  assert.equal(airFactor(1.65), 0); assert.equal(airFactor(TERRAIN.air[0]), 0); assert.equal(airFactor(130), 1); assert.ok(airFactor(40) > 0 && airFactor(40) < 1);
  assert.equal(risesAbove(level, 0, 0, base), true, 'this slope stands above the horizon');
  const g = near(), plain = settle(g, new Float32Array(g.n * g.n).fill(200), SOURCES[1]); assert.equal(risesAbove(plain, 0, 0, 200), false, 'a plain does not: nothing to draw from the street');
  assert.equal(risesAbove(null, 0, 0, 0), false);
});

test('draping: large flat triangles are cut to follow the ground; small ones are left alone', () => {
  const tri = (pts, uv) => ({position: new Float32Array(pts.flatMap(p => [...p, 0])), normal: new Float32Array(pts.flatMap(() => [0, 0, 1])), uv: new Float32Array(uv.flat()), style: new Uint8Array(pts.flatMap(() => [9, 60])), count: 1});
  const small = tri([[0, 0], [20, 0], [0, 20]], [[0, 0], [1, 0], [0, 1]]), same = drape(small); assert.deepEqual(Array.from(same.position), Array.from(small.position));
  const big = drape(tri([[0, 0], [200, 0], [0, 200]], [[0, 0], [2, 0], [0, 2]])), n = big.position.length / 3; assert.ok(n > 60 && n % 3 === 0);
  let area = 0, longest = 0;
  for (let t = 0; t < n; t += 3) {const p = i => [big.position[(t + i) * 3], big.position[(t + i) * 3 + 1]], [a, b, c] = [p(0), p(1), p(2)]; area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; longest = Math.max(longest, Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1]));}
  assert.ok(Math.abs(area - 20000) < 1e-6, 'the same ground is covered'); assert.ok(longest <= TERRAIN.drape + 1e-9, `no edge over ${TERRAIN.drape} m (${longest.toFixed(1)})`);
  assert.equal(big.style.length, n * 2); assert.ok(big.style.every((v, i) => v === (i % 2 ? 60 : 9))); assert.equal(big.count, 1);
  // The uv frame is carried through each cut: uv stays x/100, y/100.
  for (let i = 0; i < n; i++) {assert.ok(Math.abs(big.uv[i * 2] - big.position[i * 3] / 100) < 1e-6); assert.ok(Math.abs(big.uv[i * 2 + 1] - big.position[i * 3 + 1] / 100) < 1e-6);}
  assert.ok(drape(tri([[0, 0], [3000, 0], [0, 3000]], [[0, 0], [1, 0], [0, 1]]), 30, 600).position.length / 3 <= 600, 'and never past the vertex cap');
});

test('a building is lifted whole: every vertex carries the middle of its outline, and a part its owner\'s', () => {
  const house = {rings: [[[100, 40], [112, 40], [112, 50], [100, 50]]], bounds: [100, 40, 112, 50], height: 7, style: {kind: 1, floorHeight: 2.9}, frontEdge: 0, variant: 5};
  assert.deepEqual(anchorPoint(house), [106, 45]); assert.deepEqual(anchorPoint({bounds: [0, 0, 1, 1], at: [40, 60]}), [40, 60]);
  const g = buildGeometry({buildings: [house], roads: []}, 100, 45); assert.equal(g.anchor.length, g.position.length / 3 * 2); assert.ok(g.anchor instanceof Int16Array);
  for (let i = 0; i < g.anchor.length; i += 2) {assert.equal(g.anchor[i], 106); assert.equal(g.anchor[i + 1], 45);}
  const far = buildImpostors({buildings: [house], roads: []}); assert.equal(far.anchor.length, far.position.length / 3 * 2); assert.equal(far.anchor[0], 106); assert.equal(far.anchor[1], 45);
});
