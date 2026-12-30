// The audit's hands and eyes (see scenarios.js). It drives the page the way a person does: key presses, button
// presses, and reading what is on screen, plus navigatorDiagnostics() for what cannot be read off the DOM and
// navigatorProbe.picture() for whether the 3D view is a picture at all. Each place is its own page load, so one
// place's state cannot leak into the next; progress is kept in sessionStorage across the loads.
import {placesFor, summarise, VIEWS, MOBILE_KIT, MOBILE_PLACES, PHONE, ORIENTATIONS, orientationOf} from './scenarios.js';
import {mobileProbes} from './mobile.js';
const KEY = 'navigator-audit', $ = id => document.getElementById(id), D = () => window.navigatorDiagnostics();
// A probe that runs out of time is abandoned, and must then stop touching the page: every wait checks that the
// probe it belongs to is still the live one (v0.1.87: an abandoned arrival probe went on pressing keys under the next).
let live = 0;
const wait = ms => {const mine = live; return new Promise((go, stop) => setTimeout(() => mine === live ? go() : stop(new Error('abandoned')), ms));};
const until = async (f, ms, every = 150) => {const t0 = performance.now(); for (;;) {let v; try {v = f();} catch {v = false;} if (v) return v; if (performance.now() - t0 > ms) return null; await wait(every);}};
// Land the way a person does: a tap. (v0.1.86 pressed a letter key, which the page ignores, so every visit walked
// and turned while still in the air.)
const tap = () => window.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, isPrimary: true, pointerId: 7}));
const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, {code, key: code, bubbles: true}));
const hold = async (code, ms) => {key('keydown', code); await wait(ms); key('keyup', code);};
const turnBy = (a, b) => ((b - a + 540) % 360) - 180, norm = h => ((h % 360) + 360) % 360;
const text = id => ($(id)?.textContent || '').trim();
const errors = [];
addEventListener('error', e => errors.push(String(e.message || e.error || 'error').slice(0, 140)));
addEventListener('unhandledrejection', e => errors.push(('promise: ' + (e.reason?.message || e.reason)).slice(0, 140)));
// A dialog the app opens mid-probe ("Go off road?", "You have reached the edge") is answered the cautious way.
const settle = () => {let asked = false; if ($('offroad-dialog')?.open) {$('offroad-no').click(); asked = true;} if ($('edge-dialog')?.open) $('edge-stay').click(); return asked;};
async function turnTo(target, ms = 6000) {const dir = turnBy(D().player.heading, target) >= 0 ? 'ArrowRight' : 'ArrowLeft'; key('keydown', dir); await until(() => Math.abs(turnBy(D().player.heading, target)) < 8, ms, 16); key('keyup', dir); await wait(250);}
// The probes, in the order a visit goes. Each adds measurements to `m`; one that throws is noted and the visit goes on.
const PROBES = [
  ['Arriving', async (m, first) => {
    // "On screen" is the survey starting, or, where there is no flight, the place's own roads under you.
    const survey = await until(() => D().arrival?.phase === 'survey', 70000); m.flyIn = !!survey; m.readyMs = performance.now();
    if (!survey) {if (!D().ready) throw new Error('never ready'); return;}
    await wait(1500); m.cardName = text('arrival-name'); m.cardFacts = text('arrival-facts'); m.pictureSurvey = await window.navigatorProbe?.picture();
    tap(); await wait(150); const a = D().arrival; m.descentClear = a ? !!a.plan?.clear : false; if (!await until(() => !D().arrival, 12000)) throw new Error('did not land');
    await wait(700);
  }],
  ['Reading the scene', async m => {
    const d = D(); m.onRoad = !!d.follow?.at?.on; m.street = d.follow?.at?.name || ''; m.streetShown = text('street-name'); m.areaName = text('area-name'); m.eyebrow = text('area-eyebrow');
    const shown = (d.labels?.pills || []).filter(p => p.state === 'shown'); m.pills = shown.length; m.pillsNamed = shown.filter(p => p.tier === 'name').length;
    m.miniLabels = d.mini?.labels?.length ?? (Array.isArray(d.mini) ? d.mini.length : undefined); m.signBlades = d.pick?.blades?.length || 0;
    m.pictureStreet = await window.navigatorProbe?.picture(); m.start = {x: d.player.x, y: d.player.y, heading: d.player.heading};
  }],
  ['Walking', async m => {
    const a = D().player, t0 = performance.now(), fps = []; key('keydown', 'ArrowUp');
    for (let i = 0; i < 12; i++) {await wait(500); const d = D(); if (d.metrics.fps) fps.push(d.metrics.fps); m.signBlades = Math.max(m.signBlades || 0, d.pick?.blades?.length || 0); if (d.follow.asking) break;}
    key('keyup', 'ArrowUp'); m.walkAsked = settle(); const d = D(); m.walkSeconds = (performance.now() - t0) / 1000; m.walkMetres = Math.hypot(d.player.x - a.x, d.player.y - a.y);
    m.walkOnRoad = !!d.follow.at?.on; m.walkRoadKind = d.follow.on?.highway || ''; m.fps = fps.length ? fps.sort((x, y) => x - y)[Math.floor(fps.length / 2)] : undefined; m.omitted = d.metrics.omitted || 0; m.simplified = d.metrics.simplified || 0; await wait(300);
  }],
  ['Turning while standing', async m => {
    const h0 = D().player.heading; await turnTo(norm(h0 + 90)); const h1 = D().player.heading; if (Math.abs(turnBy(h0, h1)) < 45) {m.turnKept = false; m.turnNote = 'the view did not turn'; return;}
    key('keydown', 'ArrowUp'); await until(() => D().follow.asking, 2000, 100); key('keyup', 'ArrowUp'); const asked = settle(); const h2 = D().player.heading;
    const toNew = Math.abs(turnBy(h2, h1)), toOld = Math.abs(turnBy(h2, h0));
    m.turnKept = asked || toNew <= toOld; m.turnNote = asked ? 'asked before leaving the road' : toNew <= toOld ? `kept the turn (${Math.round(toNew)}° from it)` : `swung back toward the old road (${Math.round(toOld)}° from it)`; await wait(300);
  }],
  ['Looking for other streets', async m => {
    const seen = new Map(); let best = null;
    for (let i = 0; i < 12; i++) {await hold('ArrowRight', 420); await wait(450); const o = D().pick?.offer; m.signBlades = Math.max(m.signBlades || 0, D().pick?.blades?.length || 0); if (o?.shown && !seen.has(o.text)) {seen.set(o.text, o); if (!best || (o.name && !best.name)) best = {...o, heading: D().player.heading};}}
    m.offers = seen.size; m.offersNamed = [...seen.values()].filter(o => o.name).length; m.offerTexts = [...seen.keys()].slice(0, 6);
    if (!best) return;
    // Turn back to it in small steps until the same offer is showing again.
    await turnTo(best.heading); let o = await until(() => D().pick?.offer?.shown && D().pick.offer, 1200);
    // Any street on offer will do for this check: the point is that pressing the button takes you there.
    for (let i = 0; i < 30 && !o; i++) {await hold('ArrowLeft', 180); await wait(420); const now = D().pick?.offer; o = now?.shown ? now : null;}
    if (!o) {m.pickWorked = false; m.pickNote = `"${best.text}" was offered once and nothing was offered on a second full turn`; return;}
    const before = D().player; $('street-go').click(); await until(() => D().pick.gliding, 1500, 50); await until(() => !D().pick.gliding, 5000); await wait(300); const d = D();
    const moved = Math.hypot(d.player.x - before.x, d.player.y - before.y), on = d.follow.at?.name || '';
    m.pickWorked = moved > 1 && (!o.name || on === o.name); m.pickNote = `${o.text}: moved ${Math.round(moved)} m, now on ${on || 'an unnamed way'}`;
  }],
  ['Opening a building card', async m => {
    const button = await until(() => document.querySelector('.building-pill.on button'), 2500); if (!button) {m.cardOpened = D().labels?.pills?.length ? false : undefined; return;}
    button.click(); const open = await until(() => $('building-dialog').open, 2500); m.cardOpened = !!open; if (!open) return;
    await wait(2500); m.cardTitle = text('building-title'); m.cardRows = $('building-info').children.length; m.cardLink = !!$('building-osm')?.href; m.cardCheck = text('building-status').slice(0, 120); $('building-close').click(); await wait(300);
  }],
  ['Opening the passport', async m => {$('passport-open').click(); const open = await until(() => $('passport-dialog').open, 2000); m.passportOpened = !!open; if (open) {m.passportStamps = $('passport-list').children.length; $('passport-close').click();} if ($('guide')?.open) $('close-guide')?.click(); await wait(300);}],
  ['Searching', async (m, first) => {
    if (!first) return; $('place-open').click(); if (!await until(() => $('place-dialog').open, 2000)) return;
    const input = $('place-input'), t0 = performance.now(); input.value = 'Eiffel Tower'; input.dispatchEvent(new Event('input', {bubbles: true})); $('place-form').requestSubmit ? $('place-form').requestSubmit() : $('place-form').dispatchEvent(new Event('submit', {cancelable: true, bubbles: true}));
    const got = await until(() => $('place-choices').children.length > 0 && $('place-choices').children.length, 12000); m.searchResults = got || 0; m.searchMs = performance.now() - t0; m.searchFirst = ($('place-choices').children[0]?.textContent || '').slice(0, 80); $('place-cancel').click(); await wait(300);
  }],
  ['Flying the drone', async m => {
    const you = D().player, t0 = performance.now(); $('drone').click(); const up = await until(() => D().drone && !D().drone.rising, 8000, 100); if (!up) {m.droneUpMs = Infinity; return;} m.droneUpMs = performance.now() - t0;
    // The first 2.5 s for its starting speed (it does not speed up before 3 s), then on to 9 s for its top speed.
    await wait(1200); const a = D().drone, t1 = performance.now(); key('keydown', 'ArrowUp'); await wait(2500); const mid = D().drone, tm = performance.now(); m.droneSpeed = Math.hypot(mid.x - a.x, mid.y - a.y) / ((tm - t1) / 1000); await wait(6500); m.droneTopSpeed = D().drone.speed; key('keyup', 'ArrowUp'); const b = D().drone; m.droneHeight = b.height;
    await wait(1500); const d = D().drone; m.droneStreets = d.streets.length; m.droneLandmarks = d.landmarks.length; m.droneYou = !!d.you; if (d.where !== undefined) m.droneWhere = d.where; m.droneTags = [...d.streets, ...d.landmarks].slice(0, 8); m.pictureDrone = await window.navigatorProbe?.picture();
    // v0.1.101: where the land's heights came from and what a second source made of them (asked for when the drone went up).
    {const t = D().terrain; if (t?.enabled) {await until(() => !D().terrain.near?.loading && D().terrain.near?.verdict, 6000, 200); const near = D().terrain.near || {}; m.landVerdict = near.verdict || 'no answer yet'; m.landSource = near.source || ''; m.landLift = D().terrain.lift100;}}
    const t2 = performance.now(); $('drone').click(); await until(() => !D().drone && !D().arrival, 12000, 100); m.droneBackMs = performance.now() - t2; const p = D().player; m.droneMovedYou = Math.hypot(p.x - you.x, p.y - you.y); await wait(400); if (m.landVerdict) m.landStreetLift = D().terrain.lift100;
  }],
  ['Checking the controls', async m => {
    const seen = [...document.querySelectorAll('button')].filter(b => {const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden' && !b.closest('#audit-panel') && !b.closest('dialog:not([open])');});
    const name = b => (b.getAttribute('aria-label') || b.textContent || b.title || '').trim();
    // The area that takes a tap: the button, plus any invisible margin it gives itself (an absolutely placed ::after with a negative inset).
    const reach = b => {const r = b.getBoundingClientRect(), a = getComputedStyle(b, '::after'), grow = a.content !== 'none' && a.position === 'absolute' ? Math.max(0, -(parseFloat(a.top) || 0)) : 0; return Math.min(r.width, r.height) + 2 * grow;};
    m.buttons = seen.length; m.unnamedButtons = seen.filter(b => !name(b)).length; const small = seen.filter(b => reach(b) < 36);
    m.smallButtons = small.length; m.smallButtonNames = small.map(b => name(b).slice(0, 24) || b.id || '(unnamed)').slice(0, 6).join(', '); m.errors = errors.slice(0, 8); m.version = (document.documentElement.innerHTML.match(/0\.1\.\d+/) || [])[0];
  }]
];
function banner(html) {let b = $('audit-banner'); if (!b) {b = document.createElement('div'); b.id = 'audit-banner'; b.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:50;padding:8px 14px;border-radius:10px;background:#101d24f0;color:#eaffff;font:600 13px Inter,system-ui,sans-serif;border:1px solid #9ffff8;pointer-events:none;max-width:90vw;text-align:center'; document.body.append(b);} b.innerHTML = html;}
async function visit(place, first, n, of, probes = PROBES, title = 'Audit') {
  const m = {}, notes = [];
  for (const [label, probe] of probes) {banner(`${title} · ${n} of ${of} · ${place.name}<br><span style="font-weight:400">${label}…</span>`); const mine = ++live, cap = label === 'Arriving' ? 95000 : 45000; try {await Promise.race([probe(m, first, place), new Promise((_, stop) => setTimeout(() => mine === live && stop(new Error(`took over ${cap / 1000} s`)), cap))]);} catch (e) {live++; notes.push(`${label}: ${e.message}`); settle(); for (const c of ['ArrowUp', 'ArrowRight', 'ArrowLeft']) key('keyup', c);}}
  if (m.readyMs !== undefined && m.readyMs !== null) m.readyMs = Math.round(m.readyMs);
  return {id: place.id, name: place.name, why: place.why, notes, m};
}
const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));
function report(state) {
  // Inside the phone frame: hand the result to the page that holds the frame, which shows the report at full size.
  if (window.parent !== window) {try {window.parent.postMessage({navigatorAudit: state}, location.origin); banner('Mobile audit · done'); return;} catch {/* shown here instead */}}
  const mobile = state.mode === 'mobile', views = mobile ? MOBILE_KIT.views : VIEWS, sum = summarise(state.places, mobile ? MOBILE_KIT : undefined), full = {mode: state.mode, started: state.started, finished: Date.now(), version: state.places.at(-1)?.m.version, score: sum.score, failures: sum.failures, ideas: sum.ideas, candidates: sum.candidates, places: state.places.map((p, i) => ({...p, results: sum.places[i].results, score: sum.places[i].score}))};
  // Against the last full run on this browser, so a change shows as better or worse on each marker.
  let last = null; try {last = JSON.parse(localStorage.getItem(KEY + '-last') || 'null');} catch {/* none */}
  if (last?.mode !== state.mode) last = null; full.previous = last;
  try {localStorage.setItem(KEY + '-last', JSON.stringify({mode: state.mode, version: full.version, finished: full.finished, score: Object.fromEntries(Object.entries(sum.score).map(([k, v]) => [k, v.score])), failed: sum.failures.map(f => f.id + '@' + f.place)}));} catch {/* private mode */}
  const was = k => last && last.score?.[k] != null && sum.score[k].score != null ? ` <small style="opacity:.75">(${sum.score[k].score - last.score[k] >= 0 ? '+' : ''}${sum.score[k].score - last.score[k]} since v${esc(last.version)})</small>` : '';
  const fixed = last ? last.failed.filter(f => !sum.failures.some(n => n.id + '@' + n.place === f)) : [], broke = last ? sum.failures.filter(n => !last.failed.includes(n.id + '@' + n.place)) : [];
  full.changes = {fixed, broke: broke.map(b => b.id + '@' + b.place)};
  window.navigatorAudit = full; $('audit-banner')?.remove();
  const bar = (label, t, delta) => `<div style="margin:6px 0"><div style="display:flex;justify-content:space-between"><span>${label}</span><b>${t.score ?? '–'}${t.score == null ? '' : ' / 100'}${delta || ''}</b></div><div style="height:8px;border-radius:4px;background:#ffffff22"><div style="height:8px;border-radius:4px;width:${t.score || 0}%;background:${t.score >= 85 ? '#7fe3b0' : t.score >= 65 ? '#f0cf7a' : '#f08a7a'}"></div></div><small style="opacity:.75">${t.ran} checks ran, ${t.failed} failed, ${t.skipped} not measured</small></div>`;
  const panel = document.createElement('div'); panel.id = 'audit-panel'; panel.style.cssText = 'position:fixed;inset:0;z-index:60;overflow:auto;background:#0c171dfa;color:#edf4f5;font:14px/1.45 Inter,system-ui,sans-serif;padding:24px';
  panel.innerHTML = `<div style="max-width:880px;margin:0 auto"><h1 style="font-size:22px;margin:0 0 4px">Navigator ${mobile ? 'mobile audit' : 'audit'} · v${esc(full.version)}</h1>${mobile ? `<p style="margin:0 0 6px;opacity:.8">Run by touch at ${esc([...new Set(state.places.map(p => (p.m.viewport || []).join(' by ')))].join(' and '))} px.</p>` : ''}<p style="margin:0 0 14px;opacity:.8">${state.places.length} places, ${Math.round((full.finished - full.started) / 1000)} s. Overall <b>${sum.score.all.score ?? '–'} / 100</b>.</p>
  ${Object.entries(views).map(([k, label]) => bar(label, sum.score[k], was(k))).join('')}
  ${last ? `<p style="margin:10px 0;opacity:.9">Since v${esc(last.version)}: <b style="color:#7fe3b0">${fixed.length} now pass</b>${fixed.length ? ` (${esc(fixed.slice(0, 8).join(', '))}${fixed.length > 8 ? ', …' : ''})` : ''}; <b style="color:${broke.length ? '#f08a7a' : '#7fe3b0'}">${broke.length} newly fail</b>${broke.length ? ` (${esc(broke.slice(0, 8).map(b => b.id + '@' + b.place).join(', '))})` : ''}.</p>` : ''}
  <h2 style="font-size:17px;margin:22px 0 6px">What failed</h2>${sum.failures.length ? `<table style="width:100%;border-collapse:collapse">${sum.failures.map(f => `<tr style="border-top:1px solid #ffffff22"><td style="padding:5px 8px 5px 0;white-space:nowrap;opacity:.8">${esc(views[f.view])}</td><td style="padding:5px 8px">${esc(f.asks)}<br><small style="opacity:.75">${esc(f.place)}: ${esc(f.value)}${f.note ? ' · ' + esc(f.note) : ''}</small></td></tr>`).join('')}</table>` : '<p>Nothing.</p>'}
  <h2 style="font-size:17px;margin:22px 0 6px">Enhancements the measurements point to</h2>${sum.ideas.length ? sum.ideas.map(i => `<p style="margin:8px 0"><b>${esc(i.title)}</b> <small style="opacity:.7">${esc(views[i.view])}</small><br>${esc(i.does)}<br><small style="opacity:.75">Seen at: ${esc(i.evidence)}</small></p>`).join('') : '<p>None.</p>'}
  <h2 style="font-size:17px;margin:22px 0 6px">Worth weighing, not measurable yet</h2>${sum.candidates.map(c => `<p style="margin:8px 0"><b>${esc(c.title)}</b> <small style="opacity:.7">${esc(views[c.view])}</small><br>${esc(c.does)}<br><small style="opacity:.75">How the audit would check it: ${esc(c.check)}</small></p>`).join('')}
  <h2 style="font-size:17px;margin:22px 0 6px">By place</h2>${full.places.map(p => `<details style="margin:6px 0"><summary><b>${esc(p.name)}</b> · ${p.score.all.score ?? '–'} / 100 <small style="opacity:.7">${esc(p.why)}</small></summary>${p.notes.length ? `<p style="color:#f0cf7a">Probes that could not finish: ${esc(p.notes.join('; '))}</p>` : ''}<table style="width:100%;border-collapse:collapse;font-size:13px">${p.results.map(r => `<tr style="border-top:1px solid #ffffff18"><td style="padding:3px 8px 3px 0;color:${r.state === 'pass' ? '#7fe3b0' : r.state === 'fail' ? '#f08a7a' : '#9aa'}">${r.state}</td><td style="padding:3px 8px">${esc(r.asks)}</td><td style="padding:3px 0;opacity:.8">${esc(r.value)} ${esc(r.note)}</td></tr>`).join('')}</table></details>`).join('')}
  <p style="margin:22px 0"><button id="audit-save" style="padding:8px 14px">Download results (JSON)</button> <button id="audit-close" style="padding:8px 14px">Close</button> <button id="audit-again" style="padding:8px 14px">Run again</button></p></div>`;
  document.body.append(panel);
  $('audit-save').onclick = () => {const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(full, null, 1)], {type: 'application/json'})); a.download = `navigator-audit-${full.version}.json`; a.click();};
  $('audit-close').onclick = () => panel.remove(); $('audit-again').onclick = () => {sessionStorage.removeItem(KEY); location.assign(`${location.pathname}?audit=${state.mode}`);};
}
// On a wide screen the mobile audit runs the app inside a phone-sized frame, so that the phone layout (the CSS for
// narrow screens) is what gets tested. The frame runs the audit; this page waits for its result and shows the report.
function phoneFrame() {
  const wrap = document.createElement('div'); wrap.id = 'audit-phone';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:70;background:#0a1318;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;font:600 13px Inter,system-ui,sans-serif;color:#eaffff';
  wrap.innerHTML = `<div id="audit-phone-note"></div><div id="audit-phone-case" style="border-radius:26px;overflow:hidden;border:3px solid #9ffff8;box-shadow:0 10px 40px #000a"><iframe title="Navigator at phone size" style="border:0;transform-origin:0 0" src="${location.pathname}?audit=mobile&framed=1"></iframe></div>`;
  document.body.append(wrap);
  // The frame is turned between visits: the audit inside says which way up the next place wants it.
  const turn = o => {const [w, h] = ORIENTATIONS[o] || ORIENTATIONS.portrait, scale = Math.min(1, (innerHeight - 70) / h, (innerWidth - 20) / w), box = wrap.querySelector('#audit-phone-case'), f = wrap.querySelector('iframe');
    box.style.width = w * scale + 'px'; box.style.height = h * scale + 'px'; f.style.width = w + 'px'; f.style.height = h + 'px'; f.style.transform = `scale(${scale})`;
    wrap.querySelector('#audit-phone-note').textContent = `Mobile audit · the app at ${w} by ${h} (${o}), driven by touch. Keep this tab in front.`;};
  turn('portrait');
  addEventListener('message', e => {if (e.origin !== location.origin) return; if (e.data?.navigatorAuditTurn) turn(e.data.navigatorAuditTurn); if (e.data?.navigatorAudit) {wrap.remove(); report(e.data.navigatorAudit);}});
}
export async function startAudit(mode) {
  mode = mode === 'quick' ? 'quick' : mode === 'mobile' ? 'mobile' : 'full';
  if (mode === 'mobile' && window.parent === window && innerWidth > 520) {sessionStorage.removeItem(KEY); phoneFrame(); return;}
  const framedNow = window.parent !== window;
  // In the frame both ways up are tested. On a real phone the audit cannot turn it, so it tests the way it is held.
  const mobile = mode === 'mobile', plan = mobile ? MOBILE_PLACES.filter(p => framedNow || p.orientation === orientationOf(innerWidth, innerHeight)) : placesFor(mode), probes = mobile ? mobileProbes({wait, until, D, $, text, settle, tap, errors}) : PROBES, framed = mobile && window.parent !== window ? '&framed=1' : ''; let state = null;
  try {state = JSON.parse(sessionStorage.getItem(KEY) || 'null');} catch {/* start afresh */}
  const q = new URLSearchParams(location.search), at = q.get('at');
  if (!state || state.mode !== mode || !at) state = {mode, started: Date.now(), places: []};
  const turnTo = o => {if (o && framedNow) try {window.parent.postMessage({navigatorAuditTurn: o}, location.origin);} catch {/* stays as it is */}};
  const go = i => {turnTo(plan[i].orientation); location.assign(`${location.pathname}?audit=${mode}${framed}&at=${plan[i].at[0]}%2C${plan[i].at[1]}`);};
  if (state.places.length >= plan.length) {if (q.get('show') === null && at) {report(state); return;} state = {mode, started: Date.now(), places: []};}
  const i = state.places.length, place = plan[i], here = at && at.split(',').map(Number);
  sessionStorage.setItem(KEY, JSON.stringify(state));
  if (!here || Math.abs(here[0] - place.at[0]) > 1e-4 || Math.abs(here[1] - place.at[1]) > 1e-4) {go(i); return;}
  if (place.orientation && framedNow && orientationOf(innerWidth, innerHeight) !== place.orientation) {turnTo(place.orientation); await new Promise(r => setTimeout(r, 600));}
  const result = await visit(place, i === 0, i + 1, plan.length, probes, mobile ? 'Mobile audit' : 'Audit'); state.places.push(result); sessionStorage.setItem(KEY, JSON.stringify(state));
  if (state.places.length < plan.length) go(state.places.length); else report(state);
}
