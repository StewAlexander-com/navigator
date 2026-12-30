// TERRAIN DATA (v0.1.101). The lie of the land, for the drone view and for hills on the horizon.
//
// Heights come from three independent, free, key-less sources, tried in order. The first one to give a believable
// grid is then CHECKED against another: sixteen points are compared, and the two must agree on the middle point of
// their differences. If they disagree a third source breaks the tie; two that agree outvote the one that does not.
// Everything is best effort and nothing waits on it: every request has a time limit, any failure is noted and the
// next source is tried, and with no source at all the world simply stays flat, as it was before.
//
// This file is pure (no DOM, no three.js): what is fetched and decoded is handed in as `io`, so the whole chain is
// tested in Node with invented sources (tests/terrain.test.mjs). terrain.js draws what this file returns.
import {toLocal, toLngLat} from './world.js';

export const TERRAIN = Object.freeze({
  n: 256,                // samples along each side of a grid
  // Two grids. `near` is the land the drone flies over, fine enough to drape streets on. `far` is the country out
  // to the horizon, for hills and mountains seen from the street. `snap` (degrees) rounds a grid's centre, so the
  // same grid is asked for again from anywhere nearby (and a source learns your position to about a kilometre, not
  // a metre); a new grid is fetched once the view has moved `move` metres from the centre of the one in use.
  near: Object.freeze({span: 4800, snap: .01, move: 1000}),
  far: Object.freeze({span: 76800, snap: .1, move: 12000}),
  detail: 1.7,           // a tile pixel may be up to this many grid cells wide (keeps a grid to one to four tiles)
  timeout: 9000,         // ms any one request may take
  retry: 60000,          // ms before a grid that could not be had is asked for again
  tiles: 12,             // decoded tiles kept in memory (256 KB each, 1 MB for a 512-pixel tile)
  probe: 4,              // the cross-check compares probe × probe points
  tolerance: 30,         // m: two sources agree when the middle difference is within this…
  share: .12,            // …or within this share of the grid's own relief, whichever is more (surface models differ in steep country)
  coarse: 14,            // a point source gives coarse × coarse heights, spread over the grid
  floor: -450, ceiling: 8900,   // m: the Dead Sea shore to above Everest; anything outside is not a height
  nodata: -32000,        // m: at or below this a tile pixel holds no data
  holes: .02,            // share of a grid that may lack data (it is filled in from around it)
  cliff: [16, 6],        // a step between neighbouring cells above cliff[0] cells' width + 250 m is a decoding error…
  spikes: .005,          // …and a grid with more than this share of them is thrown out
  pad: Object.freeze([320, 900]),  // m: from the street, ground is flat out to pad[0] and has its true shape from pad[1]
  air: Object.freeze([10, 70]),    // m above the ground: the land takes its true shape as the camera climbs through this band
  ease: 1.4,             // s for relief to grow in when heights arrive
  drape: 30,             // m: roads and land cover are cut into pieces no longer than this, so they follow the ground
  horizon: .0026         // from the street a hill is drawn once it stands this far (tangent: 0.15°) above the horizon
});

const EARTH = 40075016.686, RAD = Math.PI / 180;
// Terrarium: 24-bit fixed point metres in red, green and blue.
export const terrarium = (r, g, b) => r * 256 + g + b / 256 - 32768;

// THE SOURCES, in the order they are tried.
// 1. Terrain Tiles (Mapzen, hosted by AWS Open Data): bare-earth where a country publishes it, SRTM elsewhere.
//    Plain PNG, decoded here without a canvas. Sea floor is included, so heights below sea level are levelled to
//    zero unless the whole grid is below it (see `settle`).
// 2. Mapterhorn: Copernicus GLO-30 with national lidar where there is any. Lossless WebP, decoded by the browser.
// 3. Open-Meteo's elevation API: Copernicus GLO-90, as plain numbers, a hundred points a request. Coarse as a grid
//    (it shows the slope of the land, not its detail) but ideal as a check, and it needs no image decoding at all.
export const SOURCES = Object.freeze([
  Object.freeze({id: 'aws', name: 'Terrain Tiles (Mapzen, AWS)', kind: 'tiles', tile: 256, maxZoom: 15, type: 'png', seabed: true,
    url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`}),
  Object.freeze({id: 'mapterhorn', name: 'Mapterhorn', kind: 'tiles', tile: 512, maxZoom: 12, type: 'webp',
    url: (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`}),
  Object.freeze({id: 'open-meteo', name: 'Open-Meteo (Copernicus DEM)', kind: 'points', batch: 100,
    url: (lats, lngs) => `https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lngs.join(',')}`})
]);

// PNG, 8-bit RGB or RGBA, not interlaced: what terrain tiles are. Decoding the bytes directly keeps a browser's
// canvas out of it; a canvas may alter pixels (colour management, anti-fingerprinting noise), and one wrong red
// value is a 256 m spike.
export async function decodePng(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || v.getUint32(0) !== 0x89504e47 || v.getUint32(4) !== 0x0d0a1a0a) throw new Error('not a PNG');
  let at = 8, w = 0, h = 0, depth = 0, type = 0, lace = 0; const idat = [];
  while (at + 12 <= bytes.length) {
    const len = v.getUint32(at), name = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    if (at + 12 + len > bytes.length) throw new Error('PNG cut short');
    if (name === 'IHDR') {w = v.getUint32(at + 8); h = v.getUint32(at + 12); depth = bytes[at + 16]; type = bytes[at + 17]; lace = bytes[at + 20];}
    else if (name === 'IDAT') idat.push(bytes.subarray(at + 8, at + 8 + len));
    else if (name === 'IEND') break;
    at += 12 + len;
  }
  if (!w || !h || w > 4096 || h > 4096 || depth !== 8 || (type !== 2 && type !== 6) || lace) throw new Error('PNG kind not handled');
  const bpp = type === 2 ? 3 : 4, stride = w * bpp;
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  if (raw.length < (stride + 1) * h) throw new Error('PNG data short');
  const out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride, up = dst - stride;
    if (f > 4) throw new Error('PNG filter unknown');
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0, b = y ? out[up + x] : 0, c = x >= bpp && y ? out[up + x - bpp] : 0; let p = raw[src + x];
      if (f === 1) p += a; else if (f === 2) p += b; else if (f === 3) p += (a + b) >> 1;
      else if (f === 4) {const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;}
      out[dst + x] = p & 255;
    }
  }
  return {width: w, height: h, channels: bpp, data: out};
}

// What the page uses to reach the network and decode an image. Requests carry no cookies and no referrer.
export function browserIO() {
  const get = async (url, signal) => {const r = await fetch(url, {signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer'}); if (!r.ok) throw new Error('HTTP ' + r.status); return r;};
  return {
    online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    bytes: async (url, signal) => new Uint8Array(await (await get(url, signal)).arrayBuffer()),
    json: async (url, signal) => (await get(url, signal)).json(),
    // Any image the browser can read, as RGBA. Used for WebP, and for a PNG this file cannot decode itself.
    async pixels(bytes, type) {
      const bitmap = await createImageBitmap(new Blob([bytes], {type: 'image/' + type}), {colorSpaceConversion: 'none', premultiplyAlpha: 'none'});
      const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bitmap.width, bitmap.height) : Object.assign(document.createElement('canvas'), {width: bitmap.width, height: bitmap.height});
      const c = canvas.getContext('2d', {willReadFrequently: true}); c.drawImage(bitmap, 0, 0); bitmap.close?.();
      return {width: canvas.width, height: canvas.height, channels: 4, data: c.getImageData(0, 0, canvas.width, canvas.height).data};
    }
  };
}

// Each request gets its own time limit, and stops at once if the whole load is called off.
async function limited(run, signal, ms = TERRAIN.timeout) {
  const stop = new AbortController(), off = () => stop.abort(); if (signal?.aborted) throw new Error('called off');
  signal?.addEventListener('abort', off, {once: true}); const timer = setTimeout(off, ms);
  try {return await run(stop.signal);} finally {clearTimeout(timer); signal?.removeEventListener('abort', off);}
}

// WHERE A GRID IS. Its centre is a rounded longitude and latitude; `place` says where that is in the local metres
// of the area in use (they change when an area is re-anchored). Sample (i, j) is the middle of cell (i, j); j runs north.
export const gridKey = (kind, lng, lat) => `${kind}:${lng.toFixed(4)}:${lat.toFixed(4)}`;
export function gridFor(kind, origin, x, y) {
  const {span, snap} = TERRAIN[kind], [lng, lat] = toLngLat(x, y, origin), cl = Math.round(lng / snap) * snap, ct = Math.max(-84, Math.min(84, Math.round(lat / snap) * snap));
  return place({kind, key: gridKey(kind, cl, ct), lng: cl, lat: ct, span, n: TERRAIN.n, cell: span / TERRAIN.n}, origin);
}
export function place(grid, origin) {const [cx, cy] = toLocal([grid.lng, grid.lat], origin); return Object.assign(grid, {origin, x0: cx - grid.span / 2, y0: cy - grid.span / 2});}
// Longitudes of the columns and latitudes of the rows of `side` evenly spread samples.
function lattice(grid, side) {
  const [w, s] = toLngLat(grid.x0, grid.y0, grid.origin), [e, n] = toLngLat(grid.x0 + grid.span, grid.y0 + grid.span, grid.origin);
  return {lngs: Array.from({length: side}, (_, i) => w + (i + .5) / side * (e - w)), lats: Array.from({length: side}, (_, j) => s + (j + .5) / side * (n - s))};
}

// The height (absolute metres) at a local point: between the four samples around it, held at the edge beyond the grid.
export function heightAt(level, x, y) {
  const n = level.n, u = Math.max(0, Math.min(n - 1, (x - level.x0) / level.cell - .5)), v = Math.max(0, Math.min(n - 1, (y - level.y0) / level.cell - .5));
  const i = Math.min(n - 2, Math.floor(u)), j = Math.min(n - 2, Math.floor(v)), fx = u - i, fy = v - j, d = level.data, at = j * n + i;
  return level.ref + (d[at] * (1 - fx) + d[at + 1] * fx) * (1 - fy) + (d[at + n] * (1 - fx) + d[at + n + 1] * fx) * fy;
}

// TILES. The zoom whose pixels are no wider than `detail` grid cells, so a grid needs one to four tiles.
export function zoomFor(grid, source) {
  const want = Math.ceil(Math.log2(EARTH * Math.cos(grid.lat * RAD) / (source.tile * grid.cell * TERRAIN.detail)));
  return Math.max(0, Math.min(source.maxZoom, want));
}
const pixelX = (lng, z, tile) => (lng + 180) / 360 * 2 ** z * tile;
const pixelY = (lat, z, tile) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z * tile;

function tileStore() {
  const kept = new Map();
  return (source, z, x, y, io, signal) => {
    const key = `${source.id}/${z}/${x}/${y}`, had = kept.get(key); if (had) {kept.delete(key); kept.set(key, had); return had;}
    const job = limited(async stop => {
      const bytes = await io.bytes(source.url(z, x, y), stop); let image = null;
      if (source.type === 'png') try {image = await decodePng(bytes);} catch (e) {if (!io.pixels) throw e;}
      if (!image) {if (!io.pixels) throw new Error('no decoder for ' + source.type); image = await io.pixels(bytes, source.type);}
      if (image.width !== source.tile || image.height !== source.tile) throw new Error(`tile is ${image.width}×${image.height}`);
      const h = new Float32Array(source.tile * source.tile), c = image.channels, p = image.data;
      for (let i = 0; i < h.length; i++) h[i] = terrarium(p[i * c], p[i * c + 1], p[i * c + 2]);
      return h;
    }, signal);
    kept.set(key, job); job.catch(() => kept.delete(key));
    while (kept.size > TERRAIN.tiles) kept.delete(kept.keys().next().value);
    return job;
  };
}

async function tileGrid(source, grid, io, signal, tileOf) {
  const z = zoomFor(grid, source), t = source.tile, n = grid.n, {lngs, lats} = lattice(grid, n), max = 2 ** z * t - 1;
  const px = lngs.map(l => pixelX(l, z, t) - .5), py = lats.map(l => pixelY(l, z, t) - .5);
  const clamp = v => Math.max(0, Math.min(max, v)), tx0 = Math.floor(clamp(Math.floor(Math.min(...px))) / t), tx1 = Math.floor(clamp(Math.floor(Math.max(...px)) + 1) / t),
    ty0 = Math.floor(clamp(Math.floor(Math.min(...py))) / t), ty1 = Math.floor(clamp(Math.floor(Math.max(...py)) + 1) / t), cols = tx1 - tx0 + 1, rows = ty1 - ty0 + 1;
  if (cols * rows > 16) throw new Error('too many tiles');
  const W = cols * t, H = rows * t, mosaic = new Float32Array(W * H), jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push(tileOf(source, z, tx, ty, io, signal).then(h => {for (let r = 0; r < t; r++) mosaic.set(h.subarray(r * t, r * t + t), ((ty - ty0) * t + r) * W + (tx - tx0) * t);}));
  await Promise.all(jobs);
  const data = new Float32Array(n * n), ox = tx0 * t, oy = ty0 * t;
  for (let j = 0; j < n; j++) {
    const gy = clamp(py[j]) - oy, y0 = Math.min(H - 1, Math.floor(gy)), y1 = Math.min(H - 1, y0 + 1), fy = gy - y0;
    for (let i = 0; i < n; i++) {
      const gx = clamp(px[i]) - ox, x0 = Math.min(W - 1, Math.floor(gx)), x1 = Math.min(W - 1, x0 + 1), fx = gx - x0;
      const a = mosaic[y0 * W + x0], b = mosaic[y0 * W + x1], c = mosaic[y1 * W + x0], d = mosaic[y1 * W + x1];
      // A pixel without data must not be blended into its neighbours: the whole sample is marked as a hole.
      data[j * n + i] = Math.min(a, b, c, d) <= TERRAIN.nodata ? -32768 : (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    }
  }
  return {data, zoom: z, tiles: cols * rows};
}

// POINTS. Heights at a list of longitude/latitude pairs, a batch at a time.
async function pointHeights(source, lngs, lats, io, signal) {
  const out = [];
  for (let at = 0; at < lngs.length; at += source.batch) {
    const reply = await limited(stop => io.json(source.url(lats.slice(at, at + source.batch).map(v => v.toFixed(5)), lngs.slice(at, at + source.batch).map(v => v.toFixed(5))), stop), signal);
    const got = reply?.elevation; if (!Array.isArray(got) || got.length !== Math.min(source.batch, lngs.length - at) || got.some(v => typeof v !== 'number')) throw new Error('unexpected reply');
    out.push(...got);
  }
  return out;
}
async function pointGrid(source, grid, io, signal) {
  const side = TERRAIN.coarse, {lngs, lats} = lattice(grid, side), LNG = [], LAT = [];
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {LNG.push(lngs[i]); LAT.push(lats[j]);}
  const got = await pointHeights(source, LNG, LAT, io, signal), n = grid.n, data = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const v = Math.max(0, Math.min(side - 1, (j + .5) / n * side - .5)), j0 = Math.min(side - 2, Math.floor(v)), fy = v - j0;
    for (let i = 0; i < n; i++) {
      const u = Math.max(0, Math.min(side - 1, (i + .5) / n * side - .5)), i0 = Math.min(side - 2, Math.floor(u)), fx = u - i0, at = j0 * side + i0;
      data[j * n + i] = (got[at] * (1 - fx) + got[at + 1] * fx) * (1 - fy) + (got[at + side] * (1 - fx) + got[at + side + 1] * fx) * fy;
    }
  }
  return {data, coarse: true};
}

// IS IT A HEIGHT GRID AT ALL? Holes are counted, then filled from the cells beside them; heights must be finite and
// on this planet; and neighbouring cells must not differ by more than any cliff does (a decoding fault shows as
// scattered 256 m steps). Returns the reason a grid is refused, or null.
export function refuse(grid, data) {
  const n = grid.n; let holes = 0;
  for (let i = 0; i < data.length; i++) {const v = data[i]; if (!Number.isFinite(v)) return 'not a number'; if (v <= TERRAIN.nodata) holes++; else if (v < -11500 || v > TERRAIN.ceiling) return `height ${Math.round(v)} m`;}
  if (holes > data.length * TERRAIN.holes) return `${Math.round(holes / data.length * 100)}% without data`;
  if (holes) for (let pass = 0, left = holes; left && pass < n; pass++) for (let i = 0; i < data.length; i++) {
    if (data[i] > TERRAIN.nodata) continue;
    const x = i % n, near = []; if (x) near.push(data[i - 1]); if (x < n - 1) near.push(data[i + 1]); if (i >= n) near.push(data[i - n]); if (i < data.length - n) near.push(data[i + n]);
    const good = near.filter(v => v > TERRAIN.nodata); if (good.length) {data[i] = good.reduce((a, b) => a + b, 0) / good.length; left--;}
  }
  const cliff = grid.cell * TERRAIN.cliff[0] / TERRAIN.cliff[1] + 250; let spikes = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n - 1; i++) {if (Math.abs(data[j * n + i + 1] - data[j * n + i]) > cliff) spikes++; if (j < n - 1 && Math.abs(data[(j + 1) * n + i] - data[j * n + i]) > cliff) spikes++;}
  if (spikes > data.length * TERRAIN.spikes) return `${spikes} impossible steps`;
  return null;
}
// Make a level of it: sea floor levelled where the source includes it, then heights kept relative to the middle of
// the grid (small numbers, which a half-float texture holds exactly enough).
export function settle(grid, data, source, extra = {}) {
  let min = Infinity, max = -Infinity, above = false;
  if (source.seabed) {for (const v of data) if (v >= 0) {above = true; break;} if (above) for (let i = 0; i < data.length; i++) if (data[i] < 0) data[i] = 0;}
  for (const v of data) {if (v < min) min = v; if (v > max) max = v;}
  if (min < TERRAIN.floor) return null;
  const n = grid.n, ref = Math.round(data[(n >> 1) * n + (n >> 1)]); for (let i = 0; i < data.length; i++) data[i] -= ref;
  return {...grid, data, ref, min, max, source: source.id, sourceName: source.name, coarse: !!extra.coarse, zoom: extra.zoom ?? null};
}

// DO TWO SOURCES AGREE? The middle (median) of the absolute differences at the check points, against a tolerance
// that widens in steep country. Where one source says sea level and the other the sea floor, that is no difference.
export function compare(mine, theirs, relief = 0) {
  const d = mine.map((a, i) => {const b = theirs[i]; return Math.min(a, b) < 0 && Math.max(a, b) <= 1 ? 0 : Math.abs(a - b);}).sort((a, b) => a - b);
  const median = d.length % 2 ? d[d.length >> 1] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2, tolerance = Math.max(TERRAIN.tolerance, TERRAIN.share * relief);
  return {median, tolerance, agree: median <= tolerance};
}
export function probePoints(grid) {
  const k = TERRAIN.probe, {lngs, lats} = lattice(grid, k), points = [];
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) points.push({lng: lngs[i], lat: lats[j], x: grid.x0 + (i + .5) / k * grid.span, y: grid.y0 + (j + .5) / k * grid.span});
  return points;
}

// THE CHAIN for one grid. Returns {level, verdict, by, against, log}:
//   confirmed    a second source agrees with the grid in use (`by` names it)
//   single       only one source answered; used unchecked
//   disputed     the sources that answered all disagree; the first is used, flagged
//   unavailable  no source gave a usable grid; `level` is null and the ground stays flat
// `log` has one line per attempt (source, what was asked, ok or the reason not, ms), for the diagnostics.
export async function loadLevel(grid, io, {sources = SOURCES, signal = null, tileOf = tileStore(), now = () => Date.now()} = {}) {
  const log = [], full = new Map(), note = (source, what, t0, error) => log.push({source: source.id, what, ok: !error, ms: Math.round(now() - t0), ...(error ? {why: String(error.message || error).slice(0, 80)} : {})});
  const gridFrom = source => {
    if (!full.has(source.id)) full.set(source.id, (async () => {
      const t0 = now();
      try {
        const got = source.kind === 'tiles' ? await tileGrid(source, grid, io, signal, tileOf) : await pointGrid(source, grid, io, signal), why = refuse(grid, got.data);
        if (why) throw new Error(why);
        const level = settle(grid, got.data, source, got); if (!level) throw new Error('below any land');
        note(source, 'grid', t0); return level;
      } catch (e) {note(source, 'grid', t0, e); return null;}
    })());
    return full.get(source.id);
  };
  const points = probePoints(grid);
  // A point source is asked for the sixteen points alone (one small request); a tile source for its grid, which is then read at them.
  const probe = async source => {
    if (source.kind === 'tiles' || full.has(source.id)) {const level = await gridFrom(source); return level && points.map(p => heightAt(level, p.x, p.y));}
    const t0 = now();
    try {const got = await pointHeights(source, points.map(p => p.lng), points.map(p => p.lat), io, signal); if (got.some(v => !Number.isFinite(v) || v < -11500 || v > TERRAIN.ceiling)) throw new Error('not heights'); note(source, 'check', t0); return got;}
    catch (e) {note(source, 'check', t0, e); return null;}
  };
  let level = null, first = -1;
  for (let i = 0; i < sources.length && !level; i++) {if (signal?.aborted) break; level = await gridFrom(sources[i]); if (level) first = i;}
  if (!level) return {level: null, verdict: signal?.aborted ? 'called off' : 'unavailable', by: [], against: [], log};
  const mine = points.map(p => heightAt(level, p.x, p.y)), relief = level.max - level.min, others = sources.filter((_, i) => i !== first);
  // Cheapest check first: a point source, then whatever is left.
  others.sort((a, b) => (a.kind === 'points' ? 0 : 1) - (b.kind === 'points' ? 0 : 1));
  const by = [], against = [], dissent = [];
  for (const source of others) {
    if (signal?.aborted) break;
    const theirs = await probe(source); if (!theirs) continue;
    const c = compare(mine, theirs, relief);
    if (c.agree) {by.push(source.id); break;}
    against.push(source.id); dissent.push({source, theirs, median: c.median});
  }
  if (by.length) return {level, verdict: 'confirmed', by, against, log};
  if (!dissent.length) return {level, verdict: 'single', by, against, log};
  // Two others that agree with each other outvote the first: use one of theirs instead, if it can give a whole grid.
  if (dissent.length >= 2 && compare(dissent[0].theirs, dissent[1].theirs, relief).agree) {
    for (const d of [...dissent].sort((a, b) => (a.source.kind === 'tiles' ? 0 : 1) - (b.source.kind === 'tiles' ? 0 : 1))) {
      const other = await gridFrom(d.source); if (other) return {level: other, verdict: 'confirmed', by: dissent.filter(x => x !== d).map(x => x.source.id), against: [sources[first].id], log};
    }
  }
  return {level, verdict: 'disputed', by, against, log};
}

// THE FEED keeps the two grids current for wherever the view is. `want` is cheap and may be called often: it starts
// a load only when a grid is missing or the view has moved well away from the one in use, and never waits. A new
// grid replaces the old only when it has arrived; `onChange` is told. Nothing here throws.
export function createTerrainFeed({io, sources = SOURCES, onChange = () => {}, now = () => Date.now()} = {}) {
  const tileOf = tileStore(), slot = () => ({level: null, report: null, loading: '', stop: null, failed: '', failedAt: -Infinity}), slots = {near: slot(), far: slot()};
  let origin = null;
  function want(at, x, y) {
    if (origin && (at[0] !== origin[0] || at[1] !== origin[1])) {for (const s of Object.values(slots)) if (s.level) place(s.level, at); onChange(levels());}
    origin = at; if (io.online && !io.online()) return;
    for (const kind of ['near', 'far']) {
      const s = slots[kind], grid = gridFor(kind, at, x, y);
      if (s.level?.key === grid.key || s.loading === grid.key) continue;
      if (s.level) {const cx = s.level.x0 + s.level.span / 2, cy = s.level.y0 + s.level.span / 2; if (Math.hypot(x - cx, y - cy) < TERRAIN[kind].move) continue;}
      if (s.failed === grid.key && now() - s.failedAt < TERRAIN.retry) continue;
      s.stop?.abort(); const stop = new AbortController(); s.stop = stop; s.loading = grid.key;
      loadLevel(grid, io, {sources, signal: stop.signal, tileOf, now}).then(result => {
        if (stop.signal.aborted || s.loading !== grid.key) return;
        s.loading = ''; s.stop = null; s.report = {key: grid.key, verdict: result.verdict, source: result.level?.source || null, by: result.by, against: result.against, log: result.log};
        if (result.level) {s.level = origin && origin !== result.level.origin ? place(result.level, origin) : result.level; s.failed = '';} else {s.failed = grid.key; s.failedAt = now();}
        onChange(levels());
      }).catch(() => {if (s.loading === grid.key) {s.loading = ''; s.stop = null; s.failed = grid.key; s.failedAt = now();}});
    }
  }
  const levels = () => ({near: slots.near.level, far: slots.far.level});
  return {
    want, levels,
    // An area was re-anchored: the same grids, now in the new area's metres.
    place(at) {origin = at; for (const s of Object.values(slots)) if (s.level) place(s.level, at); onChange(levels());},
    state: () => Object.fromEntries(Object.entries(slots).map(([kind, s]) => [kind, {loading: !!s.loading, ...(s.level ? {source: s.level.source, coarse: s.level.coarse, zoom: s.level.zoom, min: Math.round(s.level.min), max: Math.round(s.level.max)} : {}), ...(s.report || {})}])),
    cancel() {for (const s of Object.values(slots)) {s.stop?.abort(); s.stop = null; s.loading = '';}}
  };
}

// RELIEF as it is drawn: a height relative to the ground under you, flattened near you while you are on foot.
// `air` is 0 on the street and 1 from the air; `shown` grows from 0 to 1 when heights first arrive. This is the same
// sum the shaders do (terrain.js), so the camera, the drone's tags and the picture agree.
export const padMask = d => {const t = Math.max(0, Math.min(1, (d - TERRAIN.pad[0]) / (TERRAIN.pad[1] - TERRAIN.pad[0]))); return t * t * (3 - 2 * t);};
export function reliefAt(level, x, y, {px = 0, py = 0, base = 0, air = 0, shown = 1} = {}) {
  if (!level || shown <= 0) return 0; const m = padMask(Math.hypot(x - px, y - py));
  return (heightAt(level, x, y) - base) * (m + (1 - m) * air) * shown;
}
// How much of its true shape the land has at a camera height (m above your ground).
export const airFactor = height => {const t = Math.max(0, Math.min(1, (height - TERRAIN.air[0]) / (TERRAIN.air[1] - TERRAIN.air[0]))); return t * t * (3 - 2 * t);};
// From the street: does any ground stand above the horizon? (Every fourth cell is enough to know.) If none does,
// the distant land need not be drawn at all.
export function risesAbove(level, px, py, base, eye = 1.65) {
  if (!level) return false; const n = level.n, d = level.data, step = 4;
  for (let j = step >> 1; j < n; j += step) for (let i = step >> 1; i < n; i += step) {
    const x = level.x0 + (i + .5) * level.cell, y = level.y0 + (j + .5) * level.cell, dist = Math.hypot(x - px, y - py); if (dist < TERRAIN.pad[0]) continue;
    if ((level.ref + d[j * n + i] - base) * padMask(dist) - eye > dist * TERRAIN.horizon) return true;
  }
  return false;
}

// DRAPING. Flat triangles (land cover) are cut until no edge is longer than `edge`, each cut at the middle of the
// longest edge, so the pieces can follow the ground. Stops at `maxVertices`. Arrays as world.js builds them.
export function drape(data, edge = TERRAIN.drape, maxVertices = 60000) {
  const P = data.position, count = P.length / 3; if (!count) return data;
  const sizes = {position: 3, normal: 3, uv: 2, style: 2}, keys = Object.keys(sizes).filter(k => data[k]), out = Object.fromEntries(keys.map(k => [k, []]));
  let made = 0; const e2 = edge * edge;
  const emit = t => {for (const v of t) for (const k of keys) out[k].push(...v[k]); made += 3;};
  const mid = (a, b) => Object.fromEntries(keys.map(k => [k, k === 'uv' || k === 'position' ? a[k].map((v, i) => (v + b[k][i]) / 2) : a[k]]));
  const far = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 > e2;
  for (let t = 0; t < count; t += 3) {
    // Most triangles are small already: those are copied as they are.
    if (!(far(t, t + 1) || far(t + 1, t + 2) || far(t + 2, t)) || made + 6 > maxVertices) {for (const k of keys) for (let i = t * sizes[k]; i < (t + 3) * sizes[k]; i++) out[k].push(data[k][i]); made += 3; continue;}
    const stack = [[0, 1, 2].map(c => Object.fromEntries(keys.map(k => [k, Array.from(data[k].subarray((t + c) * sizes[k], (t + c + 1) * sizes[k]))])))];
    while (stack.length) {
      const tri = stack.pop(), len = [0, 1, 2].map(i => {const a = tri[i].position, b = tri[(i + 1) % 3].position; return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;}), i = len.indexOf(Math.max(...len));
      if (len[i] <= e2 || made + (stack.length + 2) * 3 > maxVertices) {emit(tri); continue;}
      const a = tri[i], b = tri[(i + 1) % 3], c = tri[(i + 2) % 3], m = mid(a, b); stack.push([a, m, c], [m, b, c]);
    }
  }
  return {...data, position: new Float32Array(out.position), normal: new Float32Array(out.normal), uv: new Float32Array(out.uv), style: data.style ? new data.style.constructor(out.style) : undefined};
}
