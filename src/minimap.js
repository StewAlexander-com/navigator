// The overview circle (v0.1.53): street names on it, and a link from it to the same spot on OpenStreetMap.
// Pure: the page passes its roads, where it stands and the canvas size; drawing stays in main.js.
import {signName} from './wayfinding-data.js';
export const MINI = Object.freeze({size: 240, scale: .65, radius: 108, labels: 7, minRun: 30, clearCentre: 20, cssFont: 10.5, zoom: 18});
const FOOT = new Set(['footway', 'path', 'steps', 'cycleway', 'bridleway', 'pedestrian', 'track', 'corridor', 'platform']);
// Where street names go on the overview: [{text, x, y, angle}] in canvas pixels, angle in radians, text upright.
// One label per street name, on the stretch of that street with the longest run inside the circle; wider streets
// choose first; a name that would not fit its run, or would sit on another label or on the position arrow, is left
// out. `font` is the text height in canvas pixels; `measure(text)` its width (defaults to an estimate).
export function miniLabels(roads, player, {size = MINI.size, scale = MINI.scale, radius = MINI.radius, max = MINI.labels, font = 16, measure = t => t.length * font * .56} = {}) {
  const c = size / 2, best = new Map(), reach = radius / scale + 5;
  for (const road of roads) {
    if (!road.name || FOOT.has(road.highway) || !road.points || road.points.length < 2) continue;
    for (let i = 1; i < road.points.length; i++) {
      const p = road.points[i - 1], q = road.points[i];
      if (Math.max(p[0], q[0]) < player.x - reach || Math.min(p[0], q[0]) > player.x + reach || Math.max(p[1], q[1]) < player.y - reach || Math.min(p[1], q[1]) > player.y + reach) continue;
      // Segment in canvas pixels (north up, y down), clipped to the circle.
      const ax = c + (p[0] - player.x) * scale, ay = c - (p[1] - player.y) * scale, bx = c + (q[0] - player.x) * scale, by = c - (q[1] - player.y) * scale;
      const dx = bx - ax, dy = by - ay, A = dx*dx + dy*dy; if (A < 1) continue;
      const fx = ax - c, fy = ay - c, B = 2 * (fx*dx + fy*dy), C = fx*fx + fy*fy - radius*radius, disc = B*B - 4*A*C; if (disc <= 0) continue;
      const t0 = Math.max(0, (-B - Math.sqrt(disc)) / (2*A)), t1 = Math.min(1, (-B + Math.sqrt(disc)) / (2*A)); if (t1 <= t0) continue;
      const run = (t1 - t0) * Math.sqrt(A); if (run < MINI.minRun) continue;
      const had = best.get(road.name);
      if (!had || run > had.run) best.set(road.name, {name: road.name, run, width: road.width || 6, ax: ax + t0*dx, ay: ay + t0*dy, bx: ax + t1*dx, by: ay + t1*dy});
    }
  }
  const out = [];
  for (const s of [...best.values()].sort((a, b) => b.width - a.width || b.run - a.run)) {
    if (out.length >= max) break;
    const text = signName(s.name), w = measure(text); if (w > s.run * 1.1 || w > size * .7) continue;
    let angle = Math.atan2(s.by - s.ay, s.bx - s.ax); if (angle > Math.PI / 2) angle -= Math.PI; else if (angle < -Math.PI / 2) angle += Math.PI;
    // Along the run: the middle, or whichever of five spots is clear of the arrow and of the labels already placed.
    const spot = [.5, .3, .7, .18, .82].map(k => ({x: s.ax + (s.bx - s.ax) * k, y: s.ay + (s.by - s.ay) * k})).find(o => Math.hypot(o.x - c, o.y - c) >= MINI.clearCentre && Math.hypot(o.x - c, o.y - c) + w * .35 <= radius + 6 && !out.some(l => Math.hypot(l.x - o.x, l.y - o.y) < Math.max(font * 1.25, (l.w + w) * .32)));
    if (spot) out.push({text, x: spot.x, y: spot.y, angle, w});
  }
  return out;
}
// OpenStreetMap opened on this spot, with a marker, at street level.
export const osmLink = ([lng, lat], zoom = MINI.zoom) => `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=${zoom}/${lat.toFixed(5)}/${lng.toFixed(5)}`;
