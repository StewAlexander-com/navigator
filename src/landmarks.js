// What kind of landmark a building is (v0.1.55), so it is not drawn as an office block. Three sources, best first:
// its OSM tags, its Wikidata class (looked up once per area for buildings that carry a wikidata id), and a word in
// its name or Wikidata description. The answer is one of a few shapes structures.js knows how to mass:
// pavilion, obelisk, statue, tower, lighthouse, dome, arch, fort, pagoda. It is a type, never a likeness: the app cannot look at a
// photograph, and nothing here is surveyed.
export const LANDMARKS = Object.freeze({
  api: 'https://www.wikidata.org/w/api.php', batch: 50, timeoutMs: 2500,
  // Name words are trusted only on a footprint this small with no shop, office or other use tagged.
  nameArea: 2500
});
const BUILDING = {pavilion: 'pavilion', gazebo: 'pavilion', bandstand: 'pavilion', wayside_shrine: 'pavilion', tower: 'tower', bell_tower: 'tower', clock_tower: 'tower', campanile: 'tower', lighthouse: 'lighthouse', water_tower: 'tower', windmill: 'tower', minaret: 'tower', castle: 'fort', fortress: 'fort', fort: 'fort', gatehouse: 'arch', city_gate: 'arch', triumphal_arch: 'arch', mausoleum: 'dome', planetarium: 'dome', observatory: 'dome', stupa: 'dome', monument: 'monument', memorial: 'monument'};
const MAN_MADE = {obelisk: 'obelisk', tower: 'tower', lighthouse: 'lighthouse', water_tower: 'tower', windmill: 'tower', communications_tower: 'tower', campanile: 'tower', column: 'obelisk'};
const HISTORIC = {castle: 'fort', fort: 'fort', city_gate: 'arch', citywalls: 'fort', monument: 'monument', memorial: 'monument', wayside_cross: 'obelisk', wayside_shrine: 'pavilion', tower: 'tower'};
// Wikidata classes (P31), each id checked against its English label on 2026-12-07.
const CLASSES = {Q276173: 'pavilion', Q961082: 'pavilion', Q3126170: 'pavilion', Q3395121: 'pavilion', Q483453: 'pavilion', Q170980: 'obelisk', Q321053: 'obelisk', Q179700: 'statue', Q12518: 'tower', Q200334: 'tower', Q39715: 'lighthouse', Q274153: 'tower', Q1440300: 'tower', Q11166728: 'tower', Q48356: 'tower', Q38720: 'tower', Q23413: 'fort', Q57831: 'fort', Q82117: 'arch', Q143912: 'arch', Q199451: 'pagoda', Q180987: 'dome', Q162875: 'dome', Q148319: 'dome', Q1254933: 'dome', Q4989906: 'monument', Q575759: 'monument'};
const WORDS = [[/\b(pavilion|pavillon|pabell[oó]n|kiosk|kiosko|quiosco|gazebo|bandstand)\b/i, 'pavilion'], [/\b(obelisk|obelisco|ob[eé]lisque|cenotaph|column|columna)\b/i, 'obelisk'], [/\b(statue|estatua|statua)\b/i, 'statue'],
  [/\b(lighthouse|faro|phare|leuchtturm)\b/i, 'lighthouse'], [/\b(bell tower|clock tower|campanile|minaret|watchtower|water tower)\b/i, 'tower'], [/\b(city gate|triumphal arch|arc de triomphe|arco de triunfo|arco di trionfo)\b/i, 'arch'], [/\b(castle|castillo|ch[aâ]teau|schloss|burg|fortress|fortaleza)\b/i, 'fort'],
  [/\bstage\s*\d*\s*$|\b(band ?shell|amphitheat(?:er|re)|entablado)\b/i, 'stage'], [/\b(covered court|covered walk(?:way)?|waiting shed|carport)\b/i, 'canopy'],
  [/\b(pagoda)\b/i, 'pagoda'], [/\b(planetarium|observatory|mausoleum|mausoleo|rotunda|stupa)\b/i, 'dome'], [/\b(monument|monumento|memorial|denkmal)\b/i, 'monument']];
const OPEN = new Set(['stage', 'canopy']);
// A monument with no more exact type: a shaft on a plinth when the footprint is small, otherwise a pavilion.
const settle = (shape, area) => shape === 'monument' ? (area <= 40 ? 'obelisk' : area <= 250 ? 'pavilion' : null) : shape;
export const shapeFromText = text => {for (const [re, shape] of WORDS) if (re.test(String(text || ''))) return shape; return null;};
// From OSM tags and the name. `generic`: the building type says nothing (yes, building, public, civic, roof…).
export function landmarkShape(tags, area = 0) {
  const b = String(tags.building || '').toLowerCase(), generic = ['', 'yes', 'building', 'public', 'civic', 'roof', 'historic', 'ruins'].includes(b);
  let shape = BUILDING[b] || MAN_MADE[tags.man_made] || (generic ? HISTORIC[tags.historic] : null) || (tags.memorial === 'statue' || tags.artwork_type === 'statue' ? 'statue' : null) || (tags.memorial === 'obelisk' ? 'obelisk' : null);
  const plain = generic && !tags.shop && !tags.office && !['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'bank', 'pharmacy', 'fuel', 'parking'].includes(tags.amenity);
  // A name is trusted on a recognised sight; for an open structure ("… Stage", "Covered Court") the name alone is enough.
  if (!shape && plain && area <= LANDMARKS.nameArea) {const named = shapeFromText(tags.name); if (named && (OPEN.has(named) || tags.wikidata || tags.historic || tags.tourism === 'attraction' || tags.heritage)) shape = named;}
  return settle(shape, area);
}
// From a Wikidata entity: its classes first, then the words of its English description ("stone kiosk in Cebu City").
// Also its height in metres when it states one.
export function shapeFromEntity(entity, area = 0) {
  const classes = (entity?.claims?.P31 || []).map(c => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
  let shape = null; for (const id of classes) if (CLASSES[id]) {shape = CLASSES[id]; break;}
  shape ||= shapeFromText(entity?.descriptions?.en?.value);
  const q = entity?.claims?.P2048?.[0]?.mainsnak?.datavalue?.value, metres = q && /Q11573$/.test(q.unit || '') ? Math.abs(Number(q.amount)) : null;
  return {shape: settle(shape, area), height: Number.isFinite(metres) && metres >= 2 && metres <= 900 ? metres : null};
}
// Looks up the buildings that carry a wikidata id and have no shape yet, in one request, and gives them one.
// Bounded: at most `batch` ids and `timeoutMs`; any failure leaves the buildings as they were. Returns how many changed.
export async function enrichLandmarks(buildings, fetcher = fetch) {
  const want = buildings.filter(b => b.wikidata && !b.style?.shape && !b.part && !b.hasParts).slice(0, LANDMARKS.batch);
  if (!want.length) return 0;
  const ids = [...new Set(want.map(b => b.wikidata))];
  const response = await fetcher(`${LANDMARKS.api}?action=wbgetentities&ids=${ids.join('|')}&props=claims|descriptions&languages=en&format=json&origin=*`, {signal: AbortSignal.timeout(LANDMARKS.timeoutMs), credentials: 'omit', referrerPolicy: 'no-referrer'});
  if (!response.ok) return 0;
  const entities = (await response.json())?.entities || {}; let changed = 0;
  for (const b of want) {
    const {shape, height} = shapeFromEntity(entities[b.wikidata], b.area ?? 0);
    if (!shape) continue;
    b.style = {...b.style, shape, tagged: !!b.style?.tagged || height !== null, stone: true, source: 'wikidata'};
    if (height !== null && b.heightDefault) b.height = height;
    changed++;
  }
  return changed;
}
// The wall surface (structures.js SURFACE codes) for a landmark drawn as plain extrusions, not as its type's massing
// (v0.1.61): one mapped in 3D as `building:part`s, like the Arc de Triomphe, or one whose outline the massing does
// not suit. Its parts are the truer shape, so they are kept, but as stone, not as glazed office walls.
// Sheds, barns and tanks keep their ordinary walls.
const WALLS = {canopy: null, stage: null, church: 34, lighthouse: 39, pagoda: 40, industrial: null, barn: null, silo: null, tank: null};
export const landmarkSurface = shape => !shape ? null : shape in WALLS ? WALLS[shape] : 41;
// The surface a stated material calls for (v0.1.61), or null: `building:material`, `material` or `roof:material`.
// Used for 3D parts (the Eiffel Tower's are steel, the Lincoln Memorial's columns marble) and for roofs.
export function materialSurface(value) {
  const m = String(value || '').toLowerCase();
  if (!m) return null;
  if (/glass/.test(m)) return 36;
  if (/copper/.test(m)) return 36;
  if (/steel|iron|metal/.test(m)) return 43;
  if (/marble|stone|granite|limestone|sandstone|travertine|concrete|brick|masonry/.test(m)) return 41;
  return null;
}

// A point mapped inside a building often carries its name ("Rowena Stage" on a footprint tagged only as an arts
// centre). Where that name says the building is an open structure and the footprint has no shape yet, it gets one
// (v0.1.82). Small footprints without a shopfront only. Returns how many changed.
export function shapeFromPlaces(buildings) {
  let changed = 0;
  for (const b of buildings || []) {
    // The name is on `place` (a food place or landmark point) or on `poi` (any other single named point inside,
    // v0.1.83: the Rowena Stage point is amenity=stage, which is neither, so v0.1.82 never saw its name).
    const name = b.place?.name || (b.poi?.count === 1 ? b.poi.name : null);
    if (!name || b.style?.shape || b.style?.storefront || b.part || b.hasParts || (b.area ?? Infinity) > 600) continue;
    const shape = shapeFromText(name); if (!OPEN.has(shape)) continue;
    b.style = {...b.style, shape, tagged: !b.heightDefault, source: 'place name'}; changed++;
  }
  return changed;
}
