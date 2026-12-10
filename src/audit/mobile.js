// The mobile audit's probes (see MOBILE_CHECKS in scenarios.js). Everything is done by touch: pointer events of
// type "touch" on the on-screen controls and the picture, never the keyboard.
import {PHONE} from './scenarios.js';
export function mobileProbes({wait, until, D, $, text, settle, tap, errors}) {
  const touch = (type, x, y) => new PointerEvent(type, {bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: 'touch', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y});
  const mid = el => {const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];};
  const press = el => el.dispatchEvent(touch('pointerdown', ...mid(el)));
  const release = el => {el.dispatchEvent(touch('pointerup', ...mid(el))); el.dispatchEvent(new Event('lostpointercapture'));};
  const fingerTap = el => {press(el); el.dispatchEvent(touch('pointerup', ...mid(el))); el.dispatchEvent(new Event('lostpointercapture')); el.click();};
  const pad = code => document.querySelector(`[data-key="${code}"]`);
  const forward = () => pad('KeyW') || pad('ArrowUp'), turnRight = () => pad('ArrowRight') || pad('KeyE');
  const visible = el => {const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > .05 && !el.closest('dialog:not([open])') && !el.closest('#audit-banner');};
  const label = el => (el.getAttribute('aria-label') || el.textContent || el.title || el.id || el.className || '').trim().replace(/\s+/g, ' ').slice(0, 22) || '(unnamed)';
  const turnBy = (a, b) => ((b - a + 540) % 360) - 180;
  // Frame times over a stretch, from the page's own animation frames.
  const frames = async ms => {const t = []; let on = true, last = 0; const tick = now => {if (last) t.push(now - last); last = now; if (on) requestAnimationFrame(tick);}; requestAnimationFrame(tick); await wait(ms); on = false; const s = t.slice().sort((a, b) => a - b); return t.length ? {fps: 1000 / s[Math.floor(s.length / 2)], longShare: t.filter(x => x > 50).length / t.length, worst: s[s.length - 1], count: t.length} : null;};
  // Brightness of the picture on successive frames: [means].
  const brightness = async (ms, gap = 0) => {const out = [], t0 = performance.now(); while (performance.now() - t0 < ms) {const p = await window.navigatorProbe?.picture(); if (p) out.push(p.mean); if (gap) await wait(gap);} return out;};
  // How often each building label turns on or off while `during` runs.
  const watchLabels = async during => {const counts = new Map(), box = $('building-pills'), was = new WeakMap(); for (const el of box.children) was.set(el, el.classList.contains('on'));
    const seen = new MutationObserver(list => {for (const r of list) {const el = r.target; if (!el.classList?.contains('building-pill')) continue; const on = el.classList.contains('on'); if (was.get(el) !== on) {was.set(el, on); counts.set(el, (counts.get(el) || 0) + 1);}}});
    seen.observe(box, {attributes: true, attributeFilter: ['class'], subtree: true}); try {await during();} finally {seen.disconnect();} const v = [...counts.values()]; return {total: v.reduce((a, b) => a + b, 0), busiest: v.length ? Math.max(...v) : 0};};
  // Controls with a panel lying across them. A panel that lets touches through still hides the button from the eye,
  // and the browser's own hit test ignores such panels, so this is done by geometry: a quarter of the button covered counts.
  const PANELS = '#arrival-card, #drone-where, #drone-you b, #street-pill, #street-go, #notice, .building-pill.on, .drone-mark.on, .drone-street.on, #indoor-pill';
  const covered = () => {const out = [], panels = [...document.querySelectorAll(PANELS)].filter(visible); for (const b of [...document.querySelectorAll('button')].filter(visible)) {const p = b.getBoundingClientRect(); for (const q of panels) {if (q.contains(b) || b.contains(q)) continue; const r = q.getBoundingClientRect(), w = Math.min(p.right, r.right) - Math.max(p.left, r.left), h = Math.min(p.bottom, r.bottom) - Math.max(p.top, r.top); if (w > 0 && h > 0 && w * h > .25 * p.width * p.height) {out.push(`${label(b)} under ${label(q)}`); break;}}} return out;};
  let shift = 0; try {new PerformanceObserver(list => {for (const e of list.getEntries()) if (!e.hadRecentInput) shift += e.value;}).observe({type: 'layout-shift', buffered: true});} catch {shift = null;}
  return [
    ['Arriving', async (m, first, place) => {
      m.viewport = [innerWidth, innerHeight]; if (place?.orientation) m.orientation = place.orientation;
      const survey = await until(() => D().arrival?.phase === 'survey', 70000); m.readyMs = performance.now(); if (!survey) {if (!D().ready) throw new Error('never ready'); m.tapLanded = undefined; return;}
      await wait(1200); tap(); m.tapLanded = !!await until(() => !D().arrival, 12000); await wait(900);
    }],
    ['Measuring the layout', async m => {
      const el = document.scrollingElement || document.documentElement; m.overflowX = Math.max(0, el.scrollWidth - innerWidth);
      // Controls are what you play with: buttons. Links (the brand, the attribution) are counted for position, not for tap size.
      const controls = [...document.querySelectorAll('button, a[href], [role="button"]')].filter(visible), rect = b => b.getBoundingClientRect(), buttons = controls.filter(b => b.tagName !== 'A');
      m.controls = controls.length; m.offscreen = controls.filter(b => {const r = rect(b); return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;}).map(label);
      const hit = b => {const r = rect(b), a = getComputedStyle(b, '::after'), grow = a.content !== 'none' && a.position === 'absolute' ? Math.max(0, -(parseFloat(a.top) || 0)) : 0; return Math.min(r.width, r.height) + 2 * grow;};
      m.smallTaps = buttons.filter(b => hit(b) < PHONE.tap).map(b => `${label(b)} (${Math.round(hit(b))})`);
      // A label that does not fit its button spills over its neighbour (v0.1.91: "Drone view" over Recenter), which comparing the buttons' boxes cannot see.
      // Measured from the text itself, not the button's scroll size, which an invisible tap margin (::after) inflates.
      // Text kept only for screen readers (clipped to a pixel, or at size 0 on an icon-only button) is not on screen and cannot spill.
      const seenText = b => {const out = [], walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); for (let n = walk.nextNode(); n; n = walk.nextNode()) {if (!n.textContent.trim()) continue; const e = n.parentElement, s = getComputedStyle(e), box = e.getBoundingClientRect(); if (parseFloat(s.fontSize) < 1 || box.width <= 2 || box.height <= 2 || s.clipPath !== 'none') continue; const r = document.createRange(); r.selectNodeContents(n); out.push(r.getBoundingClientRect());} return out;};
      m.spilling = buttons.filter(b => {const p = rect(b); return seenText(b).some(t => t.width > 0 && (t.left < p.left - 2 || t.right > p.right + 2 || t.top < p.top - 2 || t.bottom > p.bottom + 2));}).map(label);
      const over = []; for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {const a = controls[i], b = controls[j]; if (a.contains(b) || b.contains(a)) continue; const p = rect(a), q = rect(b), w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (w > 3 && h > 3) over.push(`${label(a)} / ${label(b)}`);} m.overlaps = over;
      const tiny = []; for (const e of document.querySelectorAll('body *')) {if (!visible(e) || e.closest('#audit-banner') || e.closest('[aria-hidden="true"]') || ![...e.childNodes].some(c => c.nodeType === 3 && c.textContent.trim().length > 1)) continue; const size = parseFloat(getComputedStyle(e).fontSize); if (size >= 1 && size < 11) tiny.push(`${label(e)} (${size.toFixed(1)})`);} m.tinyText = [...new Set(tiny)];
      const f = forward(); if (f) m.padCentre = mid(f)[1] / innerHeight;
      m.covered = covered();
      // With everything folded (the state a phone opens in): how much of the screen no panel covers, how many controls
      // show, whether the ones you play with are all there and large enough, and whether the map credit can be read.
      {const blocks = [...document.querySelectorAll('.brand, .header-actions button, .area, .compass, .mini-wrap, #street-pill, .controls button, .view-actions button, .position, footer, #sun-open, #discovery, #road-cache-status, .building-pill.on, #view-mode')].filter(visible).map(e => e.getBoundingClientRect());
       let clear = 0, all = 0; for (let y = .02; y < 1; y += .04) for (let x = .04; x < 1; x += .08) {all++; const px = x * innerWidth, py = y * innerHeight; if (!blocks.some(r => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom)) clear++;} m.clearShare = clear / all;
       m.controlCount = buttons.filter(b => !b.closest('.building-pill')).length;   // the screen's own controls; a label's "i" belongs to the scene
       const core = [['forward', forward()], ['back', pad('KeyS')], ['step left', pad('KeyA')], ['step right', pad('KeyD')], ['turn left', pad('ArrowLeft')], ['turn right', pad('ArrowRight')], ['drone view', $('drone')], ['recenter', $('reset')], ['menu', $('menu')], ['search', $('place-open')]];
       m.coreMissing = core.filter(([, e]) => !e || !visible(e) || hit(e) < PHONE.tap).map(([name, e]) => e && visible(e) ? `${name} (${Math.round(hit(e))} px)` : `${name} (not shown)`);
       m.creditShown = [...document.querySelectorAll('footer *, footer')].some(e => visible(e) && /OpenStreetMap/.test([...e.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join('')));
       m.streetShown = !!$('street-pill') && visible($('street-pill'));
       // Held sideways: where the two thumbs' controls are, and how clear the middle half of the screen is.
       if (innerWidth > innerHeight) {const f0 = forward(), v = $('drone'); if (f0) m.padSide = mid(f0)[0] / innerWidth; if (v) m.viewSide = mid(v)[0] / innerWidth;
        // The middle is for the scene and what is pinned to it (the street name, building labels): only the screen's own panels count against it.
        const chrome = [...document.querySelectorAll('.brand, .header-actions button, .area, .compass, .mini-wrap, .controls button, .view-actions button, .position, footer, #sun-open, #discovery, #road-cache-status, #view-mode, #arrival-card, #drone-where')].filter(visible).map(e => e.getBoundingClientRect());
        let free = 0, n = 0; for (let y = .2; y < .9; y += .07) for (let x = .27; x < .74; x += .05) {n++; const px = x * innerWidth, py = y * innerHeight; if (!chrome.some(r => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom)) free++;} m.middleClear = free / n;}}
      // The fixed blocks of the screen must not run into one another: the mistake that hid the position readout under the footer three times.
      {const blocks = [...document.querySelectorAll('.brand, .header-actions, .area, .compass, .mini-wrap, .position, .controls, .view-actions, footer, #sun-open, #discovery')].filter(visible), hit = []; for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {const a = blocks[i], b = blocks[j]; if (a.contains(b) || b.contains(a)) continue; const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(), w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (w > 3 && h > 3) hit.push(`${label(a).slice(0, 16)} / ${label(b).slice(0, 16)} (${Math.round(h)} px)`);} m.blocksOverlap = hit;}
      // How much of the screen is picture: sample a grid and see what a finger would land on.
      let pic = 0, all = 0; for (let y = .04; y < 1; y += .048) for (let x = .06; x < 1; x += .11) {all++; const e = document.elementFromPoint(x * innerWidth, y * innerHeight); if (e && (e.id === 'map' || e.tagName === 'CANVAS' || e.closest('#map'))) pic++;} m.pictureShare = pic / all;
    }],
    ['Opening the folds', async m => {
      // Each fold opens on a tap, shows what it hid, and closes again leaving the screen as it was.
      const shows = sel => {const e = document.querySelector(sel); return !!e && visible(e);};
      const fold = async (id, inside) => {const b = $(id); if (!b || !visible(b)) return {present: false}; const before = inside.map(shows); fingerTap(b); await wait(350); const open = inside.map(shows); fingerTap(b); await wait(350); const after = inside.map(shows); return {present: true, hidden: before.every(v => !v), opened: open.some(v => v), closed: after.every(v => !v), tap: Math.round(Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))};};
      m.foldArea = await fold('area-toggle', ['#data-state', '#area-eyebrow']); m.foldInfo = await fold('info-toggle', ['#coordinates', 'footer .osm-full', '#stats-toggle']);
    }],
    ['Standing still', async m => {
      // First let the scene settle after landing (labels fade in, the street name eases into place): wait until nothing
      // has changed for a second and a half, eight seconds at most. Only then is a change a flicker.
      {const sig = () => [...document.querySelectorAll('.building-pill.on, #street-pill:not([hidden])')].map(e => {const r = e.getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.top);}).join('|') + text('street-name'); let last = sig(), quiet = performance.now(); const t = performance.now(); while (performance.now() - t < 8000 && performance.now() - quiet < 1500) {await window.navigatorProbe?.picture(); await wait(120); const now = sig(); if (now !== last) {last = now; quiet = performance.now();}} m.settleMs = performance.now() - t - 1500;}
      const shown = (D().labels?.pills || []); m.labelsWanted = shown.length; m.labelsShown = shown.filter(p => p.state === 'shown').length; m.labelsNoRoom = shown.filter(p => /no room/.test(p.state)).length;
      const shift0 = shift;
      const t0 = performance.now(), street = text('street-name'); let changes = 0, was = street;
      const place = () => [...document.querySelectorAll('.building-pill.on, #street-pill:not([hidden])')].map(e => {const r = e.getBoundingClientRect(); return [e, r.left, r.top];});
      const before = place(), lit = [];
      const labels = await watchLabels(async () => {for (let i = 0; i < 16; i++) {const p = await window.navigatorProbe?.picture(); if (p) lit.push(p.mean); await wait(220); const now = text('street-name'); if (now !== was) {changes++; was = now;}}});
      const after = new Map(place().map(([e, x, y]) => [e, [x, y]])); let jitter = 0; for (const [e, x, y] of before) {const q = after.get(e); if (q) jitter = Math.max(jitter, Math.hypot(q[0] - x, q[1] - y));}
      m.stillSeconds = (performance.now() - t0) / 1000; m.layoutShift = shift === null ? undefined : shift - shift0; m.stillToggles = labels.total; m.stillJitter = jitter; m.stillStreetChanges = changes; if (lit.length > 3) m.stillFlicker = Math.max(...lit) - Math.min(...lit);
    }],
    ['Walking by touch', async m => {
      const f = forward(); if (!f) throw new Error('no forward button on screen');
      const a = D().player, t0 = performance.now(); press(f);
      const moved = await until(() => {const p = D().player; return Math.hypot(p.x - a.x, p.y - a.y) > .02;}, 1500, 8); m.latencyMs = moved ? performance.now() - t0 : Infinity;
      const fr = await frames(5000); if (D().follow.asking) settle(); const b = D().player; m.holdSeconds = (performance.now() - t0) / 1000; m.holdMetres = Math.hypot(b.x - a.x, b.y - a.y);
      release(f); await wait(120); const c = D().player; await wait(600); const d = D().player; m.driftMetres = Math.hypot(d.x - c.x, d.y - c.y);
      if (fr) {m.walkFps = fr.fps; m.longShare = fr.longShare; m.worstMs = fr.worst;} settle(); await wait(300);
    }],
    ['Walking: labels and popping', async m => {
      const f = forward(), t0 = performance.now(); let lit = []; press(f);
      const labels = await watchLabels(async () => {lit = await brightness(6000, 60);}); release(f); settle(); m.walkThrash = labels.busiest; m.walkThrashSeconds = (performance.now() - t0) / 1000;
      let pop = 0; for (let i = 1; i < lit.length; i++) pop = Math.max(pop, Math.abs(lit[i] - lit[i - 1])); if (lit.length > 5) m.walkPop = pop; await wait(400);
    }],
    ['Turning by touch', async m => {
      const r = turnRight(); if (r) {const h0 = D().player.heading; press(r); await wait(700); release(r); await wait(200); m.turnDegrees = Math.abs(turnBy(h0, D().player.heading));}
      const map = $('map'), box = map.getBoundingClientRect(), y = box.top + box.height * .45, x0 = box.left + box.width * .3, h1 = D().player.heading;
      map.dispatchEvent(touch('pointerdown', x0, y)); for (let i = 1; i <= 12; i++) {map.dispatchEvent(touch('pointermove', x0 + i * 10, y)); await wait(16);} map.dispatchEvent(touch('pointerup', x0 + 120, y)); map.dispatchEvent(new Event('lostpointercapture')); await wait(250);
      m.dragDegrees = Math.abs(turnBy(h1, D().player.heading)); m.dragOpened = !!document.querySelector('dialog[open]'); for (const d of document.querySelectorAll('dialog[open]')) d.close(); await wait(200);
    }],
    ['Tapping a label', async m => {
      const b = await until(() => document.querySelector('.building-pill.on button'), 2500); if (!b) {m.cardOpened = D().labels?.pills?.some(p => p.state === 'shown') ? false : undefined; return;}
      fingerTap(b); const open = await until(() => $('building-dialog').open, 2500); m.cardOpened = !!open; if (!open) return; await wait(1200);
      const r = $('building-dialog').getBoundingClientRect(); m.cardTitle = text('building-title'); m.cardFits = r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; m.cardNote = `${Math.round(r.width)} by ${Math.round(r.height)} on ${innerWidth} by ${innerHeight}`; $('building-close').click(); await wait(300);
    }],
    ['Flying the drone by touch', async m => {
      const b = $('drone'); if (!b || !visible(b)) {m.droneOpened = false; m.droneClosed = false; return;}
      fingerTap(b); m.droneOpened = !!await until(() => D().drone && !D().drone.rising, 8000, 100); if (!m.droneOpened) {m.droneClosed = false; return;}
      await wait(1200); m.droneCovered = covered(); {const d0 = D().drone; m.droneYou = !!d0.you; m.droneWhere = d0.where;}
      // Drone view held sideways: its line and card must not sit across the middle of the picture either.
      if (innerWidth > innerHeight) {const chrome = [...document.querySelectorAll('#arrival-card, #drone-where')].filter(visible).map(e => e.getBoundingClientRect()); let hit = 0, n = 0; for (let y = .2; y < .72; y += .07) for (let x = .27; x < .74; x += .05) {n++; const px = x * innerWidth, py = y * innerHeight; if (chrome.some(r => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom)) hit++;} m.droneMiddleCovered = hit / n;}
      const a = D().drone, f = forward(); press(f); await wait(2000); m.droneStartSpeed = D().drone.speed; const fr = await frames(7000); m.droneTopSpeed = D().drone.speed; release(f); const z = D().drone; m.droneMetres = Math.hypot(z.x - a.x, z.y - a.y); if (fr) m.droneFps = fr.fps;
      // Let go, then press again: it must be back at its starting speed.
      await wait(300); press(f); await wait(700); m.droneAfterSpeed = D().drone.speed; release(f);
      await wait(300); fingerTap($('drone')); m.droneClosed = !!await until(() => !D().drone && !D().arrival, 12000, 100); await wait(400);
    }],
    ['Finishing', async m => {m.errors = errors.slice(0, 8); m.version = (document.documentElement.innerHTML.match(/0\.1\.\d+/) || [])[0];}]
  ];
}
