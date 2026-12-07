// The overview circle (v0.1.53): street names on it, and a link from it to the same spot on OpenStreetMap.
// Pure: the page passes its roads, where it stands and the canvas size; drawing stays in main.js.
import {signName} from './wayfinding-data.js';
export const MINI = Object.freeze({size: 240, scale: .65, radius: 108, labels: 4, minRun: 30, clearCentre: 20, cssFont: 11, zoom: 18,
  // Enlarged (v0.1.55): on hover, keyboard focus or a first tap the circle doubles and carries more names.
  big: {css: 300, labels: 10, cssFont: 12},
  // Kept clear of names, in canvas units: the "100 m" scale at the foot and the N at the head.
  avoid: [{x: 120, y: 212, r: 30}, {x: 120, y: 22, r: 16}]});
const FOOT = new Set(['footway', 'path', 'steps', 'cycleway', 'bridleway', 'pedestrian', 'track', 'corridor', 'platform']);
// Where street names go on the overview: [{text, x, y, angle}] in canvas pixels, angle in radians, text upright.
// One label per street name, on the stretch of that street with the longest run inside the circle; wider streets
// choose first; a name that would not fit its run, or would sit on another label or on the position arrow, is left
// out. `font` is the text height in canvas pixels; `measure(text)` its width (defaults to an estimate).
export function miniLabels(roads, player, {size = MINI.size, scale = MINI.scale, radius = MINI.radius, max = MINI.labels, font = 16, measure = t => t.length * font * .56, first = null, avoid = MINI.avoid} = {}) {
  const c = size / 2, best = new Map(), runs = new Map(), reach = radius / scale + 5;
  for (const road of roads) {
    if (!road.name || FOOT.has(road.highway) || !road.points || road.points.length < 2) continue;
    // The way as runs of canvas points inside the circle. A way is many short segments (v0.1.54: measuring each
    // segment alone found no run long enough on real streets), so a run is every consecutive piece that stays inside.
    let run = null;
    const close = () => {
      if (run && run.length > 1) {if (!runs.has(road.name)) runs.set(road.name, []); runs.get(road.name).push({name: road.name, width: road.width || 6, points: run.points, length: run.length});}
      run = null;
    };
    for (let i = 1; i < road.points.length; i++) {
      const p = road.points[i - 1], q = road.points[i];
      if (Math.max(p[0], q[0]) < player.x - reach || Math.min(p[0], q[0]) > player.x + reach || Math.max(p[1], q[1]) < player.y - reach || Math.min(p[1], q[1]) > player.y + reach) {close(); continue;}
      // Segment in canvas pixels (north up, y down), clipped to the circle.
      const ax = c + (p[0] - player.x) * scale, ay = c - (p[1] - player.y) * scale, bx = c + (q[0] - player.x) * scale, by = c - (q[1] - player.y) * scale;
      const dx = bx - ax, dy = by - ay, A = dx*dx + dy*dy; if (A < 1e-6) continue;
      const fx = ax - c, fy = ay - c, B = 2 * (fx*dx + fy*dy), C = fx*fx + fy*fy - radius*radius, disc = B*B - 4*A*C; if (disc <= 0) {close(); continue;}
      const t0 = Math.max(0, (-B - Math.sqrt(disc)) / (2*A)), t1 = Math.min(1, (-B + Math.sqrt(disc)) / (2*A)); if (t1 <= t0) {close(); continue;}
      const from = [ax + t0*dx, ay + t0*dy], to = [ax + t1*dx, ay + t1*dy], piece = (t1 - t0) * Math.sqrt(A);
      if (!run || t0 > 0) {close(); run = {points: [from], length: 0};}
      run.length += piece; run.points.push(to);
      if (t1 < 1) close();
    }
    close();
  }
  // A street is usually several ways, split at each junction: runs of one name that meet end to end are joined, and
  // the longest joined run carries the name.
  const meet = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;
  for (const [name, list] of runs) {
    let joined = true;
    while (joined) {
      joined = false;
      outer: for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j]; let points = null;
        if (meet(a.points.at(-1), b.points[0])) points = a.points.concat(b.points.slice(1));
        else if (meet(a.points.at(-1), b.points.at(-1))) points = a.points.concat(b.points.slice(0, -1).reverse());
        else if (meet(a.points[0], b.points.at(-1))) points = b.points.concat(a.points.slice(1));
        else if (meet(a.points[0], b.points[0])) points = b.points.slice().reverse().concat(a.points.slice(1));
        if (!points) continue;
        list[i] = {name, width: Math.max(a.width, b.width), points, length: a.length + b.length}; list.splice(j, 1); joined = true; break outer;
      }
    }
    const longest = list.sort((a, b) => b.length - a.length)[0];
    if (longest && longest.length >= MINI.minRun) {longest.at = [0]; for (let i = 1; i < longest.points.length; i++) longest.at.push(longest.at[i - 1] + Math.hypot(longest.points[i][0] - longest.points[i - 1][0], longest.points[i][1] - longest.points[i - 1][1])); longest.length = longest.at.at(-1); best.set(name, longest);}
  }
  // The point a given distance along a run.
  const along = (r, d) => {let i = 1; while (i < r.at.length - 1 && r.at[i] < d) i++; const k = (d - r.at[i - 1]) / Math.max(1e-9, r.at[i] - r.at[i - 1]); return [r.points[i - 1][0] + (r.points[i][0] - r.points[i - 1][0]) * k, r.points[i - 1][1] + (r.points[i][1] - r.points[i - 1][1]) * k];};
  // Few names fit at a readable size, so the order matters (v0.1.55): the street you are on, then the streets
  // nearest you, wider first between equals. Before, the widest streets won wherever they were.
  const near = r => {let d = Infinity; for (let i = 1; i < r.points.length; i++) {const [ax, ay] = r.points[i - 1], [bx, by] = r.points[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((c - ax) * dx + (c - ay) * dy) / Math.max(1e-9, dx * dx + dy * dy))); d = Math.min(d, Math.hypot(ax + dx * t - c, ay + dy * t - c));} return d;};
  for (const r of best.values()) r.near = r.name === first ? -1 : Math.round(near(r) / 8);
  const out = [];
  for (const s of [...best.values()].sort((a, b) => a.near - b.near || b.width - a.width || b.length - a.length)) {
    if (out.length >= max) break;
    const text = signName(s.name), w = measure(text); if (w > s.length * 1.1 || w > size * .7) continue;
    // Along the run: the middle, or whichever of five spots is straight enough for the text, clear of the arrow and
    // of the labels already placed. The text follows the chord under it and is never upside down.
    for (const k of [.5, .3, .7, .18, .82]) {
      const d = Math.max(w / 2, Math.min(s.length - w / 2, s.length * k)), [x, y] = along(s, d), a = along(s, Math.max(0, d - w / 2)), b = along(s, Math.min(s.length, d + w / 2)), chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (chord < Math.min(w, s.length) * .85) continue;
      const centre = Math.hypot(x - c, y - c);
      if (avoid.some(z => Math.hypot(x - z.x * size / MINI.size, y - z.y * size / MINI.size) < z.r * size / MINI.size + w * .3)) continue;
      if (centre < MINI.clearCentre + font * .4 || centre + w * .35 > radius + 6 || out.some(l => Math.hypot(l.x - x, l.y - y) < Math.max(font * 1.25, (l.w + w) * .32))) continue;
      let angle = Math.atan2(b[1] - a[1], b[0] - a[0]); if (angle > Math.PI / 2) angle -= Math.PI; else if (angle < -Math.PI / 2) angle += Math.PI;
      out.push({text, x, y, angle, w}); break;
    }
  }
  return out;
}
// OpenStreetMap opened on this spot, with a marker, at street level.
export const osmLink = ([lng, lat], zoom = MINI.zoom) => `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=${zoom}/${lat.toFixed(5)}/${lng.toFixed(5)}`;
