// Address points from the Overture Maps addresses theme (v0.1.50). Overture publishes each monthly release as one
// PMTiles archive on a public bucket; a PMTiles archive is read with HTTP range requests, so no server or key is
// involved: a 16 KiB header-and-root read, a directory leaf or two, then the zoom-14 tiles that cover the square.
// The theme gathers national and regional address registers (the US National Address Database, France's BAN, the
// Dutch BAG, Australia's G-NAF and others) under open licences. Coverage and quality vary by register, which is why
// addresses.js checks each dataset against OpenStreetMap before trusting it.
//
// Everything here is pure apart from `fetch` and DecompressionStream, both passed in or global, and both present in
// browsers, workers and Node 18+.
export const OVERTURE = Object.freeze({
  bucket: 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/',
  file: 'addresses.pmtiles',
  zoom: 14,
  head: 16384,            // PMTiles v3 keeps the header and root directory in the first 16 KiB
  tileBytes: 6 * 1024 * 1024,   // a tile larger than this (compressed) is skipped: the directory says so before any download
  totalBytes: 12 * 1024 * 1024, // per square
  tiles: 6,
  timeoutMs: 20000
});
const varint = (b, p) => {let r = 0, s = 1, x; do {x = b[p.i++]; r += (x & 127) * s; s *= 128;} while (x & 128); return r;};
export async function gunzip(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
// PMTiles v3 tile id: tiles of all lower zooms, then the Hilbert index of (x, y) at this zoom.
export function tileId(z, x, y) {
  let acc = 0; for (let i = 0; i < z; i++) acc += 4 ** i;
  let d = 0; const xy = [x, y];
  for (let s = 2 ** z / 2; s >= 1; s /= 2) {
    const rx = (xy[0] & s) > 0 ? 1 : 0, ry = (xy[1] & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {if (rx === 1) {xy[0] = s - 1 - xy[0]; xy[1] = s - 1 - xy[1];} const t = xy[0]; xy[0] = xy[1]; xy[1] = t;}
  }
  return acc + d;
}
// A decompressed PMTiles directory: [{id, run, len, off}]. run 0 marks a pointer to a leaf directory.
export function readDirectory(b) {
  const p = {i: 0}, n = varint(b, p), e = []; let id = 0;
  for (let i = 0; i < n; i++) {id += varint(b, p); e.push({id});}
  for (let i = 0; i < n; i++) e[i].run = varint(b, p);
  for (let i = 0; i < n; i++) e[i].len = varint(b, p);
  for (let i = 0; i < n; i++) {const v = varint(b, p); e[i].off = v === 0 && i > 0 ? e[i - 1].off + e[i - 1].len : v - 1;}
  return e;
}
export function findEntry(entries, id) {
  let lo = 0, hi = entries.length - 1;
  while (lo <= hi) {const m = (lo + hi) >> 1; if (entries[m].id <= id) lo = m + 1; else hi = m - 1;}
  return hi >= 0 ? entries[hi] : null;
}
// Point features of a Mapbox vector tile: [{x, y (0–1 across the tile), props}]. Only what address tiles need.
// With `any`, features of every geometry type, each at its first vertex (building tiles are read for properties).
export function tilePoints(b, any = false) {
  const out = [], text = new TextDecoder();
  const each = (s, e, fn) => {
    const p = {i: s};
    while (p.i < e) {
      const k = varint(b, p), field = k >> 3, wire = k & 7;
      if (wire === 0) fn(field, varint(b, p));
      else if (wire === 2) {const l = varint(b, p); fn(field, null, p.i, p.i + l); p.i += l;}
      else if (wire === 5) {fn(field, null, p.i, p.i + 4); p.i += 4;}
      else if (wire === 1) {fn(field, null, p.i, p.i + 8); p.i += 8;}
      else return;
    }
  };
  const zigzag = v => (v >>> 1) ^ -(v & 1);
  each(0, b.length, (field, _, s, e) => {
    if (field !== 3) return;
    const keys = [], values = [], features = []; let extent = 4096;
    each(s, e, (f, v, s2, e2) => {
      if (f === 3) keys.push(text.decode(b.subarray(s2, e2)));
      else if (f === 5) extent = v;
      else if (f === 4) {
        let value = null;
        each(s2, e2, (g, w, s3, e3) => {
          if (g === 1) value = text.decode(b.subarray(s3, e3));
          else if (g === 2) value = new DataView(b.buffer, b.byteOffset + s3, 4).getFloat32(0, true);
          else if (g === 3) value = new DataView(b.buffer, b.byteOffset + s3, 8).getFloat64(0, true);
          else if (g === 4 || g === 5) value = w;
          else if (g === 6) value = zigzag(w);
          else if (g === 7) value = !!w;
        });
        values.push(value);
      } else if (f === 2) {
        const feature = {tags: [], type: 0, geometry: []};
        each(s2, e2, (g, w, s3, e3) => {
          if (g === 3) feature.type = w;
          else if (g === 2) {const q = {i: s3}; while (q.i < e3) feature.tags.push(varint(b, q));}
          else if (g === 4) {const q = {i: s3}; while (q.i < e3) feature.geometry.push(varint(b, q));}
        });
        features.push(feature);
      }
    });
    for (const f of features) {
      if ((!any && f.type !== 1) || f.geometry.length < 3) continue;
      const props = {};
      for (let i = 0; i + 1 < f.tags.length; i += 2) props[keys[f.tags[i]]] = values[f.tags[i + 1]];
      out.push({x: zigzag(f.geometry[1]) / extent, y: zigzag(f.geometry[2]) / extent, props});
    }
  });
  return out;
}
export const tileOf = (lng, lat, z) => {const n = 2 ** z, r = lat * Math.PI / 180; return [(lng + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n];};
const lngLat = (X, Y, z) => [X / 2 ** z * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / 2 ** z))) * 180 / Math.PI];
// The newest release folder on the bucket ("2026-11-18.0"), from its public listing.
export async function latestRelease(fetcher = fetch) {
  const response = await fetcher(`${OVERTURE.bucket}?list-type=2&prefix=tiles/&delimiter=/`, {signal: AbortSignal.timeout(OVERTURE.timeoutMs), credentials: 'omit', referrerPolicy: 'no-referrer'});
  if (!response.ok) throw new Error(`Overture listing returned ${response.status}.`);
  const releases = [...(await response.text()).matchAll(/<Prefix>tiles\/(\d{4}-\d{2}-\d{2}\.\d+)\/<\/Prefix>/g)].map(m => m[1]).sort();
  if (!releases.length) throw new Error('No Overture release listed.');
  return releases.at(-1);
}
const dataset = props => {try {const s = JSON.parse(props.sources)[0]; return String(s.dataset || s.resource || s.provider || '').slice(0, 60);} catch {return '';}};
// One archive: caches its header, root and leaf directories for the life of the worker.
export function addressArchive(release, fetcher = fetch, file = OVERTURE.file) {
  const url = `${OVERTURE.bucket}tiles/${release}/${file}`, leaves = new Map(); let head = null;
  const range = async (offset, length) => {
    const response = await fetcher(url, {headers: {Range: `bytes=${offset}-${offset + length - 1}`}, signal: AbortSignal.timeout(OVERTURE.timeoutMs), credentials: 'omit', referrerPolicy: 'no-referrer'});
    if (response.status !== 206 && response.status !== 200) throw new Error(`Overture returned ${response.status}.`);
    return new Uint8Array(await response.arrayBuffer());
  };
  const open = async () => {
    if (head) return head;
    const b = await range(0, OVERTURE.head), view = new DataView(b.buffer, b.byteOffset), u64 = o => Number(view.getBigUint64(o, true));
    if (String.fromCharCode(...b.subarray(0, 7)) !== 'PMTiles' || b[7] !== 3) throw new Error('Not a PMTiles v3 archive.');
    if (b[97] !== 2 || b[98] !== 2 || b[99] !== 1) throw new Error('Unexpected PMTiles compression or tile type.');
    const rootOffset = u64(8), rootLength = u64(16);
    head = {leafOffset: u64(40), dataOffset: u64(56), maxZoom: b[101], root: readDirectory(await gunzip(rootOffset + rootLength <= b.length ? b.subarray(rootOffset, rootOffset + rootLength) : await range(rootOffset, rootLength)))};
    return head;
  };
  // {off, len} of a tile in the archive, or null when the archive has no such tile.
  const locate = async (z, x, y) => {
    const h = await open(), id = tileId(z, x, y); let entries = h.root;
    for (let depth = 0; depth < 4; depth++) {
      const hit = findEntry(entries, id);
      if (!hit) return null;
      if (hit.run === 0) {if (!leaves.has(hit.off)) leaves.set(hit.off, readDirectory(await gunzip(await range(h.leafOffset + hit.off, hit.len)))); entries = leaves.get(hit.off); continue;}
      return id - hit.id < hit.run ? {offset: h.dataOffset + hit.off, length: hit.len} : null;
    }
    return null;
  };
  // Address points inside [south, west, north, east]: {points: [{lng, lat, num, street, unit, postcode, city, dataset}],
  // tiles, bytes, skipped}. Tiles over the byte caps are skipped, never truncated.
  async function points([south, west, north, east]) {
    const z = Math.min(OVERTURE.zoom, (await open()).maxZoom), [x0, y0] = tileOf(west, north, z), [x1, y1] = tileOf(east, south, z), out = [];
    let tiles = 0, bytes = 0, skipped = 0;
    for (let X = Math.floor(x0); X <= Math.floor(x1); X++) for (let Y = Math.floor(y0); Y <= Math.floor(y1); Y++) {
      if (tiles + skipped >= OVERTURE.tiles) {skipped++; continue;}
      const where = await locate(z, X, Y);
      if (!where) continue;
      if (where.length > OVERTURE.tileBytes || bytes + where.length > OVERTURE.totalBytes) {skipped++; continue;}
      const raw = await gunzip(await range(where.offset, where.length)); tiles++; bytes += where.length;
      for (const f of tilePoints(raw)) {
        const num = String(f.props.number ?? '').trim().slice(0, 24);
        if (!num) continue;
        const [lng, lat] = lngLat(X + f.x, Y + f.y, z);
        if (lng < west || lng > east || lat < south || lat > north) continue;
        out.push({lng, lat, num, street: String(f.props.street || '').slice(0, 80), unit: String(f.props.unit || '').slice(0, 24), postcode: String(f.props.postcode || '').slice(0, 16), city: String(f.props.postal_city || '').slice(0, 60), dataset: dataset(f.props)});
      }
    }
    return {points: out, tiles, bytes, skipped};
  }
  // Building facts inside [south, west, north, east], from the buildings archive (v0.1.58): {facts: Map of OSM id
  // ("way/123") → {height, floors}, tiles, bytes, skipped}. Only buildings whose outline came from OpenStreetMap
  // are kept, since those are the ones the app draws, and they match by id.
  async function buildings([south, west, north, east]) {
    const z = Math.min(OVERTURE.zoom, (await open()).maxZoom), [x0, y0] = tileOf(west, north, z), [x1, y1] = tileOf(east, south, z), facts = new Map();
    let tiles = 0, bytes = 0, skipped = 0;
    // The tile under the middle of the square first. If it holds no height that OpenStreetMap does not already
    // state, the region has none to add (central Cebu: four tiles, 1.9 MB, nothing usable), so the rest are not
    // downloaded (v0.1.59).
    const list = [], mx = (x0 + x1) / 2, my = (y0 + y1) / 2; let stopped = false, added = 0;
    for (let X = Math.floor(x0); X <= Math.floor(x1); X++) for (let Y = Math.floor(y0); Y <= Math.floor(y1); Y++) list.push([X, Y]);
    list.sort((p, q) => Math.hypot(p[0] + .5 - mx, p[1] + .5 - my) - Math.hypot(q[0] + .5 - mx, q[1] + .5 - my));
    for (const [X, Y] of list) {
      if (tiles >= 1 && !added) {stopped = true; break;}
      if (tiles + skipped >= OVERTURE.tiles) {skipped++; continue;}
      const where = await locate(z, X, Y);
      if (!where) continue;
      if (where.length > OVERTURE.tileBytes || bytes + where.length > OVERTURE.totalBytes) {skipped++; continue;}
      const raw = await gunzip(await range(where.offset, where.length)); tiles++; bytes += where.length;
      for (const f of tilePoints(raw, true)) {
        const height = Number(f.props.height), floors = Number(f.props.num_floors);
        if (!Number.isFinite(height) && !Number.isFinite(floors)) continue;
        if (Number.isFinite(height) && f.props['@height_source'] !== 'OpenStreetMap') added++;
        const m = String(f.props.sources || '').match(/"record_id":"([wr])(\d+)/);
        if (m) facts.set(`${m[1] === 'w' ? 'way' : 'relation'}/${m[2]}`, {...(Number.isFinite(height) ? {height} : {}), ...(Number.isFinite(floors) ? {floors} : {})});
      }
    }
    return {facts, tiles, bytes, skipped, stopped};
  }
  return {points, locate, buildings};
}
export const buildingArchive = (release, fetcher = fetch) => addressArchive(release, fetcher, 'buildings.pmtiles');
