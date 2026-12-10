// Overlay layout: floating pills must never sit on top of each other or on fixed UI, whatever the viewport. Pure geometry
// on {x, y, w, h} rectangles in CSS pixels so the rules are unit-testable. Pills keep their designed position when it is
// free, move vertically to the nearest free slot when it is not, and shrink only when no slot in their column can fit them.
export const LAYOUT = Object.freeze({gap: 6, edge: 6, minScale: 0.6});
const overlapsX = (a, b, gap) => a.x < b.x + b.w + gap && a.x + a.w + gap > b.x;
const overlapsY = (a, b, gap) => a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
export const intersects = (a, b, gap = 0) => overlapsX(a, b, gap) && overlapsY(a, b, gap);
// Free vertical intervals [top, bottom) in the column of `rect`, between obstacles that share that column and the viewport edges.
export function freeIntervals(rect, obstacles, viewport, gap = LAYOUT.gap, edge = LAYOUT.edge) {
  const blocks = obstacles.filter(o => overlapsX(rect, o, gap)).map(o => [o.y - gap, o.y + o.h + gap]).sort((a, b) => a[0] - b[0]);
  const out = []; let cursor = edge;
  for (const [start, end] of blocks) {if (start > cursor) out.push([cursor, start]); cursor = Math.max(cursor, end);}
  if (viewport.height - edge > cursor) out.push([cursor, viewport.height - edge]);
  return out;
}
// Returns {y, scale, moved, shrunk} for `rect` at its preferred position. `y` is the unscaled top; scaling is about the
// box centre, so a shrunk pill is centred in the largest free interval of its column.
export function place(rect, obstacles, viewport, {gap = LAYOUT.gap, edge = LAYOUT.edge, minScale = LAYOUT.minScale} = {}) {
  const inside = rect.y >= edge && rect.y + rect.h <= viewport.height - edge;
  if (inside && !obstacles.some(o => intersects(rect, o, gap))) return {y: rect.y, scale: 1, moved: false, shrunk: false};
  const intervals = freeIntervals(rect, obstacles, viewport, gap, edge), fitting = intervals.filter(([s, e]) => e - s >= rect.h);
  if (fitting.length) {
    let best = null;
    // Nearest slot wins; an exact tie moves down, away from the header and compass.
    for (const [s, e] of fitting) {const y = Math.min(Math.max(rect.y, s), e - rect.h), d = Math.abs(y - rect.y); if (!best || d < best.d || (d === best.d && y > best.y)) best = {y, d};}
    return {y: best.y, scale: 1, moved: true, shrunk: false};
  }
  let largest = null; for (const iv of intervals) if (!largest || iv[1] - iv[0] > largest[1] - largest[0]) largest = iv;
  if (!largest) return {y: rect.y, scale: minScale, moved: false, shrunk: true};
  const room = largest[1] - largest[0], scale = Math.max(minScale, Math.min(1, room / rect.h)), centre = (largest[0] + largest[1]) / 2;
  return {y: centre - rect.h / 2, scale, moved: true, shrunk: true};
}
// The rectangle a placement occupies on screen (scaled about the centre), used as an obstacle for later pills.
export const placedRect = (rect, {y, scale}) => ({x: rect.x + (rect.w - rect.w * scale) / 2, y: y + (rect.h - rect.h * scale) / 2, w: rect.w * scale, h: rect.h * scale});
// Number of overlapping pairs among visible rectangles (used as the diagnostic "everything is readable" check).
export function overlapCount(rects) {let n = 0; for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (intersects(rects[i], rects[j])) n++; return n;}

// Where a building pill goes (v0.1.49). The pill belongs to a wall, which on screen runs from `top` (its roofline,
// less a margin) down to `base` (about a metre above the ground) at the label point's column; `y` is where the label
// itself projects. The pill may sit anywhere on that stretch, or within `slack` px of `y` if the wall is shorter than
// that, and takes the free spot nearest `y`. Sideways its centre slides only enough to keep the whole box inside the
// window. Returns {on: true, x, y, rect} (centre and box) or {on: false, state} with the reason.
// v0.1.93: a label could only slide up and down in its own column, and on a phone that column is often taken from
// top to bottom (the mobile audit found no label on screen at two of three stops, all "no room"). Where its own
// column has no room it now tries half its width to either side, which keeps it over or beside its building.
export function fitPill(pill, taken, viewport, options = {}) {
  // `options.prefer` is the side it stood on last time (0, -.5 or .5). That side is tried first, so a label does not hop
  // between columns from frame to frame (v0.1.94: the hop made one blink 26 times in six seconds).
  const at = shift => shift ? fitColumn({...pill, x: pill.x + shift * pill.w}, taken, viewport, {...options, anchor: pill.x}) : fitColumn(pill, taken, viewport, options);
  const prefer = options.prefer || 0, own = at(0); if (!own.on && own.state !== 'no room on screen') return own;
  for (const shift of [prefer, ...[0, -.5, .5].filter(s => s !== prefer)]) {const fit = shift === 0 ? own : at(shift); if (fit.on) return {...fit, shift};}
  return own;
}
function fitColumn({x, y, top = y, base = y, w, h, slack = 28}, taken, viewport, {margin = 8, edge = 20, anchor = x} = {}) {
  const cx = Math.max(w / 2 + margin, Math.min(viewport.width - w / 2 - margin, x));
  if (![x, y].every(Number.isFinite) || y < edge || y > viewport.height - edge || Math.abs(cx - anchor) > w * .6) return {on: false, state: 'off screen'};
  const lo = Math.max(edge + h / 2, Math.min(y - slack, Number.isFinite(top) ? top : y)), hi = Math.min(viewport.height - edge - h / 2, Math.max(y + slack, Number.isFinite(base) ? base : y));
  const rect = {x: cx - w / 2, y: y - h / 2, w, h};
  let best = null;
  for (const [s, e] of freeIntervals(rect, taken, viewport)) {
    const a = Math.max(lo, s + h / 2), b = Math.min(hi, e - h / 2);
    if (b < a) continue;
    const c = Math.max(a, Math.min(b, y));
    if (best === null || Math.abs(c - y) < Math.abs(best - y)) best = c;
  }
  return best === null ? {on: false, state: 'no room on screen'} : {on: true, x: cx, y: best, rect: {x: cx - w / 2, y: best - h / 2, w, h}};
}
