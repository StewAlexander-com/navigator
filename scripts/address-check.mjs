// Measures the inferred labels against ground truth (v0.1.44). For every building whose address OSM already knows,
// hide that address, run the same inference the app runs, and compare. Run it on any saved Overpass or OSM API JSON:
//   node scripts/address-check.mjs [file.json …]        (default: the bundled Los Angeles snapshot)
// Prints, per file and in total, how many house numbers and streets were inferred and how many were right. A rule is
// only as good as the squares it has been checked on; the 98 % bar is a claim about this output, not about the code.
import fs from 'node:fs';
import {parseWorld} from '../src/world.js';
import {attachAddresses, addressPoints, normStreet} from '../src/addresses.js';
import osmtogeojson from 'osmtogeojson';
const files = process.argv.slice(2).length ? process.argv.slice(2) : [new URL('../public/osm-snapshot.json', import.meta.url).pathname];
const total = {known: 0, numbers: 0, numbersRight: 0, streets: 0, streetsRight: 0, wrong: []};
for (const file of files) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  // Local metres are measured from the middle of the file's own coordinates.
  const ll = raw.elements.flatMap(e => e.type === 'node' ? [[e.lon, e.lat]] : (e.geometry || []).filter(Boolean).map(p => [p.lon, p.lat])).filter(p => p.every(Number.isFinite));
  if (!ll.length) {console.log(`${file}: no coordinates`); continue;}
  const mid = v => (Math.min(...v) + Math.max(...v)) / 2, origin = [mid(ll.map(p => p[0])), mid(ll.map(p => p[1]))];
  const world = parseWorld(raw, origin), local = p => [(p[0] - world.origin[0]) * 111319.49079327358 * Math.cos(world.origin[1] * Math.PI / 180), (p[1] - world.origin[1]) * 111319.49079327358];
  const points = addressPoints(osmtogeojson(raw, {flatProperties: true}).features, local);
  attachAddresses(world.buildings, points, world.roads, {numbers: false, streets: false});
  const truth = world.buildings.filter(b => b.addr && /^\d+$/.test(b.addr.num) && b.addr.street).map(b => ({b, addr: b.addr}));
  const tally = {known: truth.length, numbers: 0, numbersRight: 0, streets: 0, streetsRight: 0};
  for (const {b, addr} of truth) {
    // Hide this one building's address (and its own address nodes), infer, compare, restore.
    delete b.addr;
    const rest = points.filter(p => !(p.num === addr.num && normStreet(p.street) === normStreet(addr.street)));
    attachAddresses(world.buildings, rest, world.roads, {numbers: true, streets: true});
    const got = b.addr;
    if (got?.src === 'inferred') {tally.numbers++; const ok = got.num === addr.num && normStreet(got.street) === normStreet(addr.street); if (ok) tally.numbersRight++; else total.wrong.push(`${file}: ${b.id} inferred ${got.num} ${got.street}, OSM says ${addr.num} ${addr.street}`);}
    else if (got?.src === 'street') {tally.streets++; const ok = normStreet(got.street) === normStreet(addr.street); if (ok) tally.streetsRight++; else total.wrong.push(`${file}: ${b.id} inferred street ${got.street}, OSM says ${addr.street}`);}
    for (const o of world.buildings) if (o.addr && !['osm', 'node'].includes(o.addr.src)) delete o.addr;
    b.addr = addr;
  }
  console.log(`${file}: ${tally.known} known addresses · numbers inferred ${tally.numbers}, right ${tally.numbersRight} · streets inferred ${tally.streets}, right ${tally.streetsRight}`);
  for (const k of ['known', 'numbers', 'numbersRight', 'streets', 'streetsRight']) total[k] += tally[k];
}
const pct = (a, b) => b ? `${(100 * a / b).toFixed(1)} %` : 'n/a';
console.log(`TOTAL: house numbers ${total.numbersRight}/${total.numbers} (${pct(total.numbersRight, total.numbers)}) · streets ${total.streetsRight}/${total.streets} (${pct(total.streetsRight, total.streets)})`);
for (const w of total.wrong) console.log('  wrong:', w);
