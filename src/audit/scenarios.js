// THE AUDIT (v0.1.86). A test platform for the whole app as a person meets it, not for single functions: it drives
// the real page through real places and judges what happened from four points of view.
//
//   play        does it respond, move and turn as asked, at a steady frame rate?
//   experience  is what is on screen clear, timely and unbroken?
//   navigation  can you tell where you are and get where you mean to go?
//   education   does it tell you true and interesting things about the place?
//
// This file is the pure half: the places, the checks (each a judgement on measurements the runner collects), the
// scoring, and the rules that turn measurements into suggested enhancements. runner.js is the half that touches
// the page. Run it at ?audit=full (six places, about ten minutes) or ?audit=quick (two).
export const VIEWS = Object.freeze({play: 'Playability', experience: 'User experience', navigation: 'Navigation aid', education: 'Educational aid'});
// Chosen to differ: density, street pattern, climate, how well mapped, what stands there.
export const PLACES = Object.freeze([
  {id: 'mebane', name: 'West Graham Street, Mebane NC', at: [36.09867, -79.26784], why: 'a small-town street of houses; address labels', quick: true},
  {id: 'manhattan', name: '6th Avenue at 43rd, New York', at: [40.7549, -73.9840], why: 'high-rise grid; sidewalks mapped as paths; heaviest scene', quick: true},
  {id: 'ottawa', name: 'Lisgar Street, Ottawa', at: [45.42076, -75.68881], why: 'driveways and parking aisles with no names'},
  {id: 'rowena', name: 'Rowena Village, Bohol', at: [10.06512, 124.06457], why: 'rural tropics; thin map data; an open-air stage'},
  {id: 'paris', name: 'Arc de Triomphe, Paris', at: [48.8738, 2.2950], why: 'a landmark, a roundabout, twelve avenues'},
  {id: 'lombard', name: 'Lombard Street, San Francisco', at: [37.8021, -122.4187], why: 'switchbacks on a hill'}
]);
export const placesFor = mode => PLACES.filter(p => mode !== 'quick' || p.quick);
const ok = (pass, value, note = '') => ({pass: !!pass, value, note});
const n = (v, d = 0) => Number.isFinite(v) ? Number(v.toFixed(d)) : null;
// Each check: id, the view it belongs to, weight (3 = the app fails its purpose without it, 1 = polish), what it
// asks, and `test(m)` over one place's measurements. A measurement that was never taken is `undefined`, and a
// check whose inputs are missing is skipped, not failed: a probe that could not run says nothing about the app.
export const CHECKS = Object.freeze([
  // ---- arrival
  {id: 'ready-time', view: 'experience', weight: 2, asks: 'The place is on screen within 20 seconds', needs: ['readyMs'], test: m => ok(m.readyMs <= 20000, n(m.readyMs / 1000, 1) + ' s')},
  {id: 'fly-in', view: 'experience', weight: 1, asks: 'Arriving plays the flight from above', needs: ['flyIn'], test: m => ok(m.flyIn, m.flyIn ? 'played' : 'none')},
  {id: 'fly-in-clear', view: 'experience', weight: 2, asks: 'The descent finds a path clear of buildings', needs: ['descentClear'], test: m => ok(m.descentClear, m.descentClear ? 'clear' : 'cut to street')},
  {id: 'arrival-facts', view: 'education', weight: 2, asks: 'The arrival card says what kind of place this is', needs: ['flyIn', 'cardFacts'], test: m => ok(!m.flyIn || (m.cardFacts || '').length > 8, m.cardFacts || '(empty)')},
  {id: 'picture-street', view: 'experience', weight: 3, asks: 'The street view is a picture, not a blank or washed-out screen', needs: ['pictureStreet'], test: m => ok(m.pictureStreet.spread >= 12 && m.pictureStreet.distinct >= 5, `contrast ${n(m.pictureStreet.spread)}, ${m.pictureStreet.distinct} tones`)},
  // ---- where am I
  {id: 'lands-on-road', view: 'navigation', weight: 3, asks: 'You land on a road', needs: ['onRoad'], test: m => ok(m.onRoad, m.onRoad ? 'on a road' : 'off road')},
  {id: 'street-named', view: 'navigation', weight: 2, asks: 'The screen says what street you are on: its name, or what it is and the named street it lies off', needs: ['street'], test: m => ok(!!m.street || (!!m.streetShown && !/^(Unnamed|Street n|Path n)/.test(m.streetShown)), m.street || m.streetShown || 'nothing')},
  {id: 'place-named', view: 'education', weight: 2, asks: 'The header names the place and its setting', needs: ['areaName'], test: m => ok(!!m.areaName && !/°/.test(m.areaName) && !!m.eyebrow, `${m.areaName || '(none)'} · ${m.eyebrow || ''}`)},
  {id: 'labels-shown', view: 'navigation', weight: 2, asks: 'At least one building in view is labelled', needs: ['pills'], test: m => ok(m.pills >= 1, `${m.pills} shown, ${m.pillsNamed ?? 0} by name`)},
  {id: 'overview-names', view: 'navigation', weight: 1, asks: 'The overview circle names streets', needs: ['miniLabels'], test: m => ok(m.miniLabels >= 1, `${m.miniLabels} names`)},
  {id: 'signposts', view: 'navigation', weight: 1, asks: 'A junction signpost is in view somewhere on the walk', needs: ['signBlades'], test: m => ok(m.signBlades >= 2, `${m.signBlades} blades`)},
  // ---- moving
  {id: 'walk-moves', view: 'play', weight: 3, asks: 'Holding forward moves you along the road', needs: ['walkMetres'], test: m => ok(m.walkMetres >= 4 && !m.walkAsked, `${n(m.walkMetres, 1)} m in ${n(m.walkSeconds, 1)} s${m.walkAsked ? ', then asked to leave the road' : ''}`)},
  {id: 'walk-stays', view: 'play', weight: 2, asks: 'Forward keeps you on a road', needs: ['walkOnRoad'], test: m => ok(m.walkOnRoad, m.walkOnRoad ? 'on a road' : 'off road')},
  {id: 'frame-rate', view: 'play', weight: 2, asks: 'At least 30 frames a second while walking', needs: ['fps'], test: m => ok(m.fps >= 30, n(m.fps) + ' fps')},
  {id: 'detail-kept', view: 'experience', weight: 1, asks: 'No buildings are left out to stay within budget', needs: ['omitted'], test: m => ok(!m.omitted, m.omitted ? `${m.omitted} left out, ${m.simplified || 0} simplified` : 'all drawn')},
  {id: 'turn-kept', view: 'play', weight: 3, asks: 'Turn while standing, then walk: you go the way you turned, or are asked', needs: ['turnKept'], test: m => ok(m.turnKept, m.turnNote || '')},
  {id: 'street-offered', view: 'navigation', weight: 2, asks: 'Looking around offers at least one other street to go down', needs: ['offers'], test: m => ok(m.offers >= 1, `${m.offers} offered${m.offersNamed != null ? `, ${m.offersNamed} named` : ''}`)},
  {id: 'street-pick', view: 'navigation', weight: 2, asks: 'Pressing the offer takes you onto that street', needs: ['pickWorked'], test: m => ok(m.pickWorked, m.pickNote || '')},
  // ---- learning
  {id: 'card-opens', view: 'education', weight: 2, asks: 'A building label opens a card', needs: ['cardOpened'], test: m => ok(m.cardOpened, m.cardTitle || 'did not open')},
  {id: 'card-facts', view: 'education', weight: 2, asks: 'The card holds at least three facts', needs: ['cardOpened', 'cardRows'], test: m => ok(m.cardRows >= 3, `${m.cardRows} rows`)},
  {id: 'card-source', view: 'education', weight: 1, asks: 'The card links to its source', needs: ['cardOpened', 'cardLink'], test: m => ok(m.cardLink, m.cardLink ? 'linked' : 'no link')},
  {id: 'passport', view: 'education', weight: 1, asks: 'The passport opens and lists stamps or says how to earn one', needs: ['passportOpened'], test: m => ok(m.passportOpened, `${m.passportStamps ?? 0} stamps`)},
  {id: 'search', view: 'navigation', weight: 2, asks: 'Searching for a known place returns it', needs: ['searchResults'], test: m => ok(m.searchResults >= 1, `${m.searchResults} results in ${n(m.searchMs / 1000, 1)} s`)},
  // ---- drone
  {id: 'drone-up', view: 'play', weight: 2, asks: 'Drone view opens within 5 seconds', needs: ['droneUpMs'], test: m => ok(m.droneUpMs <= 5000, n(m.droneUpMs / 1000, 1) + ' s')},
  {id: 'drone-picture', view: 'experience', weight: 3, asks: 'Drone view stays a picture after flying 60 m', needs: ['pictureDrone'], test: m => ok(m.pictureDrone.spread >= 10 && m.pictureDrone.distinct >= 5, `contrast ${n(m.pictureDrone.spread)}, ${m.pictureDrone.distinct} tones`)},
  {id: 'drone-speed', view: 'play', weight: 1, asks: 'The drone starts at about 15 mph', needs: ['droneSpeed'], test: m => ok(m.droneSpeed > 5.5 && m.droneSpeed < 8, n(m.droneSpeed * 2.23694, 1) + ' mph')},
  {id: 'drone-ramp', view: 'play', weight: 2, asks: 'Held forward, the drone speeds up to about twice its starting speed', needs: ['droneSpeed', 'droneTopSpeed'], test: m => ok(m.droneTopSpeed > m.droneSpeed * 1.7 && m.droneTopSpeed < m.droneSpeed * 2.3, `${n(m.droneSpeed * 2.23694, 1)} to ${n(m.droneTopSpeed * 2.23694, 1)} mph`)},
  {id: 'drone-streets', view: 'navigation', weight: 2, asks: 'Drone view names at least two streets', needs: ['droneStreets'], test: m => ok(m.droneStreets >= 2, `${m.droneStreets} named`)},
  {id: 'drone-landmarks', view: 'education', weight: 1, asks: 'Drone view tags at least one landmark', needs: ['droneLandmarks'], test: m => ok(m.droneLandmarks >= 1, `${m.droneLandmarks} tagged`)},
  {id: 'drone-you', view: 'navigation', weight: 2, asks: 'Drone view shows where you are', needs: ['droneYou'], test: m => ok(m.droneYou, m.droneYou ? 'marked' : 'no marker')},
  {id: 'drone-where', view: 'navigation', weight: 2, asks: 'Drone view says how far away you are and which way', needs: ['droneWhere'], test: m => ok(/\d/.test(m.droneWhere) && /(ahead|behind|left|right|middle)/.test(m.droneWhere), m.droneWhere || 'nothing')},
  {id: 'drone-still', view: 'navigation', weight: 3, asks: 'Flying the drone does not move you', needs: ['droneMovedYou'], test: m => ok(m.droneMovedYou < .5, n(m.droneMovedYou, 2) + ' m')},
  // ---- the lie of the land (v0.1.101)
  {id: 'land-heights', view: 'education', weight: 2, asks: 'The drone view has the land\'s heights, and a second source confirms them', needs: ['landVerdict'], test: m => ok(m.landVerdict === 'confirmed', `${m.landSource || 'no source'}, ${m.landVerdict}`)},
  {id: 'land-street-flat', view: 'play', weight: 2, asks: 'Back on the street the ground near you is flat', needs: ['landStreetLift'], test: m => ok(Math.abs(m.landStreetLift) < .01, n(m.landStreetLift, 2) + ' m')},
  {id: 'drone-back', view: 'play', weight: 2, asks: 'Street view is back within 8 seconds', needs: ['droneBackMs'], test: m => ok(m.droneBackMs <= 8000, n(m.droneBackMs / 1000, 1) + ' s')},
  // ---- the surface
  {id: 'button-names', view: 'experience', weight: 2, asks: 'Every visible button has a name a screen reader can say', needs: ['unnamedButtons'], test: m => ok(m.unnamedButtons === 0, `${m.unnamedButtons} without`)},
  {id: 'tap-targets', view: 'experience', weight: 1, asks: 'Every visible button takes a tap at least 36 px across', needs: ['smallButtons'], test: m => ok(m.smallButtons === 0, m.smallButtons ? `${m.smallButtons} small: ${m.smallButtonNames || ''}` : 'all large enough')},
  {id: 'no-errors', view: 'experience', weight: 2, asks: 'No script errors', needs: ['errors'], test: m => ok(m.errors.length === 0, m.errors.length ? m.errors.slice(0, 3).join(' | ') : 'none')}
]);
// Judge one place. Returns [{id, view, weight, asks, state: 'pass' | 'fail' | 'skipped', value, note}].
export function judge(m, checks = CHECKS) {
  return checks.map(c => {
    const base = {id: c.id, view: c.view, weight: c.weight, asks: c.asks};
    if (c.needs.some(k => m[k] === undefined || m[k] === null)) return {...base, state: 'skipped', value: '', note: 'not measured'};
    try {const r = c.test(m); return {...base, state: r.pass ? 'pass' : 'fail', value: r.value, note: r.note};} catch (e) {return {...base, state: 'skipped', value: '', note: 'check failed: ' + e.message};}
  });
}
// Weighted share of passes among the checks that ran, per view and overall, 0..100; null where nothing ran.
export function score(results, views = VIEWS) {
  const tally = {}; for (const v of [...Object.keys(views), 'all']) tally[v] = {got: 0, of: 0, ran: 0, failed: 0, skipped: 0};
  for (const r of results) for (const v of [r.view, 'all']) {const t = tally[v]; if (r.state === 'skipped') {t.skipped++; continue;} t.ran++; t.of += r.weight; if (r.state === 'pass') t.got += r.weight; else t.failed++;}
  for (const t of Object.values(tally)) t.score = t.of ? Math.round(100 * t.got / t.of) : null;
  return tally;
}
// ENHANCEMENTS. The audit is not only a list of faults. Each rule looks at what was measured across the places and,
// where the evidence is there, proposes a change within the app's scope, with the evidence that prompted it.
// `places` is [{id, name, m}]. A rule returns the evidence (a short string) or a falsy value.
const where = (places, f) => places.filter(p => {try {return f(p.m);} catch {return false;}}).map(p => p.name);
const list = names => names.length ? names.join('; ') : '';
export const IDEAS = Object.freeze([
  {id: 'name-the-unnamed', view: 'navigation', title: 'Say what an unnamed street is', does: 'Where the street has no name, show what it is and what it joins ("Service road off Lisgar Street") in place of "Street name unavailable".', evidence: ps => list(where(ps, m => m.onRoad && !m.street && (!m.streetShown || /^(Unnamed|Street n|Path n)/.test(m.streetShown))))},
  {id: 'prefer-streets', view: 'play', title: 'Prefer the street to its sidewalk', does: 'When following, choose a named carriageway over a footway beside it, so turns in cities mapped with separate sidewalks do not strand you on a nameless path.', evidence: ps => list(where(ps, m => m.walkRoadKind && /footway|path|pedestrian/.test(m.walkRoadKind)))},
  {id: 'drone-more-tags', view: 'education', title: 'Tag more than buildings from the air', does: 'In drone view, name parks, water, squares, stations and districts as well as landmark buildings; from above these are what orient you.', evidence: ps => list(where(ps, m => m.droneUpMs != null && (m.droneLandmarks || 0) === 0))},
  {id: 'drone-few-streets', view: 'navigation', title: 'Name smaller streets from the air', does: 'Where few streets are named in drone view, include minor and service roads, or lower the drone so their names fit.', evidence: ps => list(where(ps, m => m.droneUpMs != null && (m.droneStreets || 0) < 2))},
  {id: 'richer-cards', view: 'education', title: 'Say more on a building card', does: 'Where a card has under three facts, add what the map does know: year built, architect, use, heritage listing, a line from Wikipedia where one is linked.', evidence: ps => list(where(ps, m => m.cardOpened && m.cardRows < 3))},
  {id: 'nothing-to-open', view: 'education', title: 'Give every place something to learn', does: 'Where no building in view can be opened, offer a card for the street or the neighbourhood itself: its name, what kind of area, how old the mapping is.', evidence: ps => list(where(ps, m => m.pills === 0 || m.cardOpened === false))},
  {id: 'faster-arrival', view: 'experience', title: 'Fill the wait before arrival', does: 'Where loading takes over ten seconds, start the lift-off or show the place card while the area loads, so the wait is part of the arrival.', evidence: ps => list(where(ps, m => m.readyMs > 10000))},
  {id: 'steadier-frames', view: 'play', title: 'Hold the frame rate in dense places', does: 'Where walking drops under 45 frames a second, lower the near-detail radius sooner or thin distant trees.', evidence: ps => list(where(ps, m => m.fps != null && m.fps < 45))},
  {id: 'no-side-streets', view: 'navigation', title: 'Show the ways on from where you stand', does: 'Where turning full circle offers no other street, show the junctions ahead on the road (distance and name), so you know a turn is coming.', evidence: ps => list(where(ps, m => m.offers === 0))},
  {id: 'name-the-place', view: 'education', title: 'Name the place you arrive at by link', does: 'Arriving by coordinates (a shared link, the passport, the audit) leaves the header as bare numbers. Use the street you land on and its neighbourhood or town.', evidence: ps => list(where(ps, m => /°/.test(m.areaName || '')))},
  {id: 'small-targets', view: 'experience', title: 'Enlarge the small controls', does: 'Some buttons are under 36 px, hard to hit on a phone.', evidence: ps => {const s = new Set(); for (const p of ps) for (const b of (p.m.smallButtonNames || '').split(', ').filter(Boolean)) s.add(b); return [...s].join(', ');}}
]);
// Changes worth weighing that no measurement here can prompt: each names what it would add and how the audit
// would know it worked, so a later version can check it.
export const CANDIDATES = Object.freeze([
  {view: 'navigation', title: 'A destination to walk to', does: 'Pick a place (from search, a card, or a tag in drone view) and get a pin, a distance, and an arrow on the compass until you arrive.', check: 'a "reach the pin" task: time and metres walked against the straight-line distance'},
  {view: 'navigation', title: 'A trail of where you have been', does: 'Draw your path on the overview circle and in drone view.', check: 'after a walk, the trail length matches the metres walked'},
  {view: 'navigation', title: 'Tap a street in drone view to go there', does: 'From the air, tap a street tag to be set down on that street.', check: 'the street-pick check, run from drone view'},
  {view: 'education', title: 'Ask "what am I looking at?"', does: 'A button that names the nearest thing in the centre of the view and opens its card, for buildings with no label showing.', check: 'the share of views in which a card can be opened rises'},
  {view: 'education', title: 'A short quiz from the passport', does: 'Once a few places are stamped, ask one question about one of them, answered from its card.', check: 'a question can be drawn for any stamped place with three or more facts'},
  {view: 'experience', title: 'A living sky', does: 'Light and sky by local time at the place, already agreed in principle.', check: 'the picture check passes at noon and at night'},
  {view: 'play', title: 'Buildings you cannot walk through', does: 'Stop at walls, with doors where the map has entrances.', check: 'walking at a wall for five seconds leaves you outside the footprint'},
  {view: 'experience', title: 'Drone view with GPS on', does: 'Let the drone rise from your real position.', check: 'the drone checks, run in GPS mode'}
]);
export function ideasFor(places, ideas = IDEAS) {return ideas.map(i => ({id: i.id, view: i.view, title: i.title, does: i.does, evidence: i.evidence(places) || ''})).filter(i => i.evidence);}
// The whole report from the runner's raw results: [{id, name, m}] -> scores, failures and ideas.
export function summarise(places, {checks = CHECKS, views = VIEWS, ideas = IDEAS, candidates = CANDIDATES} = {}) {
  const per = places.map(p => {const results = judge(p.m, checks); return {id: p.id, name: p.name, results, score: score(results, views)};});
  const all = per.flatMap(p => p.results.map(r => ({...r, place: p.name})));
  const failures = all.filter(r => r.state === 'fail').sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
  return {places: per, score: score(all, views), failures, ideas: ideasFor(places, ideas), candidates};
}

// THE MOBILE AUDIT (v0.1.91). The same idea for the phone: the page at phone size, driven by touch, judged on what
// spoils play on a small screen. Four views of its own:
//
//   layout     does everything fit, apart, within reach of a thumb, with the picture still showing?
//   touch      do the on-screen controls, taps and drags do what they should, and stop when let go?
//   timing     how soon is there a picture, how quickly does a touch act, how even are the frames?
//   stability  does anything flicker, pop, jump or thrash while you stand still or walk?
//
// Run it at ?audit=mobile. On a wide screen the app is put in a phone-sized frame (390 by 844) so its phone layout is
// the one tested; on a phone it runs as it is.
export const MOBILE_VIEWS = Object.freeze({layout: 'Layout on a phone', touch: 'Touch play', timing: 'Timing', stability: 'Stability (flicker, popping)'});
export const PHONE = Object.freeze({width: 390, height: 844, tap: 44});
// Both ways up (v0.1.97): each place is visited upright (390 by 844) and then on its side (844 by 390).
export const ORIENTATIONS = Object.freeze({portrait: [PHONE.width, PHONE.height], landscape: [PHONE.height, PHONE.width]});
export const MOBILE_PLACES = Object.freeze(Object.keys(ORIENTATIONS).flatMap(o => ['mebane', 'manhattan', 'paris'].map(id => {const p = PLACES.find(q => q.id === id); return {...p, id: `${p.id}-${o}`, name: `${p.name} · ${o}`, orientation: o};})));
export const orientationOf = (w, h) => w > h ? 'landscape' : 'portrait';
export const MOBILE_CHECKS = Object.freeze([
  // ---- layout
  {id: 'phone-size', view: 'layout', weight: 1, asks: 'The test ran at phone size, the way up it was meant to', needs: ['viewport'], test: m => ok(Math.min(...m.viewport) <= 500 && (!m.orientation || orientationOf(...m.viewport) === m.orientation), `${m.viewport[0]} by ${m.viewport[1]}${m.orientation ? ', ' + m.orientation : ''}`)},
  {id: 'no-sideways-scroll', view: 'layout', weight: 3, asks: 'Nothing makes the page scroll sideways', needs: ['overflowX'], test: m => ok(m.overflowX <= 1, m.overflowX > 1 ? `${m.overflowX} px too wide` : 'fits')},
  {id: 'controls-on-screen', view: 'layout', weight: 3, asks: 'Every control is wholly on screen', needs: ['offscreen'], test: m => ok(m.offscreen.length === 0, m.offscreen.length ? m.offscreen.join(', ') : 'all on screen')},
  {id: 'controls-apart', view: 'layout', weight: 2, asks: 'No two controls overlap', needs: ['overlaps'], test: m => ok(m.overlaps.length === 0, m.overlaps.length ? m.overlaps.slice(0, 4).join('; ') : 'none overlap')},
  {id: 'controls-clear', view: 'layout', weight: 3, asks: 'No panel lies across a control, in street view or in drone view', needs: ['covered'], test: m => {const all = [...m.covered, ...(m.droneCovered || []).map(c => c + ' (drone view)')]; return ok(all.length === 0, all.length ? all.slice(0, 4).join('; ') : 'all clear');}},
  {id: 'blocks-apart', view: 'layout', weight: 3, asks: 'The fixed blocks of the screen (header, place, compass, overview, readout, pad, footer) do not run into one another', needs: ['blocksOverlap'], test: m => ok(m.blocksOverlap.length === 0, m.blocksOverlap.length ? m.blocksOverlap.slice(0, 4).join('; ') : 'all apart')},
  {id: 'drone-middle', view: 'layout', weight: 2, asks: 'Held sideways in drone view, its line and hint do not lie across the middle of the picture', needs: ['droneMiddleCovered'], test: m => ok(m.droneMiddleCovered <= .1, `${Math.round(m.droneMiddleCovered * 100)}% of the middle covered`)},
  {id: 'tap-size', view: 'layout', weight: 2, asks: `Every control takes a tap at least ${PHONE.tap} px across`, needs: ['smallTaps'], test: m => ok(m.smallTaps.length === 0, m.smallTaps.length ? m.smallTaps.slice(0, 6).join(', ') : 'all large enough')},
  {id: 'labels-fit', view: 'layout', weight: 2, asks: 'Every control\'s label fits inside it', needs: ['spilling'], test: m => ok(m.spilling.length === 0, m.spilling.length ? m.spilling.join(', ') : 'all fit')},
  {id: 'labels-shown', view: 'layout', weight: 2, asks: 'Where buildings in view have labels, at least one finds room on the screen', needs: ['labelsWanted'], test: m => ok(m.labelsWanted === 0 || m.labelsShown >= 1, `${m.labelsShown} shown of ${m.labelsWanted}, ${m.labelsNoRoom} with no room`)},
  {id: 'text-size', view: 'layout', weight: 1, asks: 'No text on the screen is under 11 px', needs: ['tinyText'], test: m => ok(m.tinyText.length === 0, m.tinyText.length ? m.tinyText.slice(0, 5).join(', ') : 'all legible')},
  {id: 'thumb-reach', view: 'layout', weight: 1, asks: 'The movement pad is in the lower half, within reach of a thumb', needs: ['padCentre'], test: m => ok(m.padCentre >= .5, `${Math.round(m.padCentre * 100)}% down the screen`)},
  {id: 'thumbs-corners', view: 'layout', weight: 2, asks: 'Held sideways, the pad is by one thumb and the view buttons by the other, with the middle clear', needs: ['padSide', 'viewSide', 'middleClear'], test: m => ok(m.padSide <= .3 && m.viewSide >= .7 && m.middleClear >= .85, `pad ${Math.round(m.padSide * 100)}% across, view buttons ${Math.round(m.viewSide * 100)}%, middle ${Math.round(m.middleClear * 100)}% clear`)},
  // ---- folds (v0.1.95): the screen opens uncluttered, and what is folded away comes back on a tap
  {id: 'screen-clear', view: 'layout', weight: 3, asks: 'With everything folded, at least 70% of the screen is uncovered picture', needs: ['clearShare'], test: m => ok(m.clearShare >= .7, `${Math.round(m.clearShare * 100)}% clear`)},
  {id: 'few-controls', view: 'layout', weight: 1, asks: 'No more than 14 of the screen\'s own controls show at once', needs: ['controlCount'], test: m => ok(m.controlCount <= 14, `${m.controlCount} showing`)},
  {id: 'core-controls', view: 'layout', weight: 3, asks: 'Folding hides nothing you play with: pad, drone, recenter, menu and search are all there at 44 px', needs: ['coreMissing'], test: m => ok(m.coreMissing.length === 0, m.coreMissing.length ? m.coreMissing.join(', ') : 'all there')},
  {id: 'street-stays', view: 'layout', weight: 2, asks: 'The street name stays on screen when everything is folded', needs: ['streetShown'], test: m => ok(m.streetShown, m.streetShown ? 'shown' : 'hidden')},
  {id: 'credit-stays', view: 'layout', weight: 2, asks: 'The map credit stays readable when everything is folded', needs: ['creditShown'], test: m => ok(m.creditShown, m.creditShown ? 'shown' : 'hidden')},
  {id: 'folds-work', view: 'layout', weight: 3, asks: 'Each fold hides its contents, shows them on a tap, and hides them again', needs: ['foldArea', 'foldInfo'], test: m => {const bad = [['place', m.foldArea], ['info', m.foldInfo]].filter(([, f]) => !(f.present && f.hidden && f.opened && f.closed)).map(([n, f]) => `${n}: ${!f.present ? 'no button' : !f.hidden ? 'not folded to begin with' : !f.opened ? 'did not open' : 'did not close'}`); return ok(bad.length === 0, bad.length ? bad.join('; ') : 'both open and close');}},
  {id: 'picture-share', view: 'layout', weight: 2, asks: 'At least 45% of the screen is picture, not panels', needs: ['pictureShare'], test: m => ok(m.pictureShare >= .45, `${Math.round(m.pictureShare * 100)}% picture`)},
  {id: 'card-fits', view: 'layout', weight: 2, asks: 'A building card fits on the screen', needs: ['cardFits'], test: m => ok(m.cardFits, m.cardNote || '')},
  // ---- touch
  {id: 'tap-lands', view: 'touch', weight: 2, asks: 'A tap during the survey lands', needs: ['tapLanded'], test: m => ok(m.tapLanded, m.tapLanded ? 'landed' : 'did not land')},
  {id: 'hold-forward', view: 'touch', weight: 3, asks: 'Holding the on-screen forward button walks', needs: ['holdMetres'], test: m => ok(m.holdMetres >= 3, `${n(m.holdMetres, 1)} m in ${n(m.holdSeconds, 1)} s`)},
  {id: 'release-stops', view: 'touch', weight: 3, asks: 'Letting go stops you within half a second', needs: ['driftMetres'], test: m => ok(m.driftMetres < .5, `${n(m.driftMetres, 2)} m after release`)},
  {id: 'turn-button', view: 'touch', weight: 2, asks: 'The on-screen turn button turns the view', needs: ['turnDegrees'], test: m => ok(m.turnDegrees >= 20, `${n(m.turnDegrees)}°`)},
  {id: 'drag-look', view: 'touch', weight: 2, asks: 'Dragging a finger across the picture turns the view', needs: ['dragDegrees'], test: m => ok(m.dragDegrees >= 8, `${n(m.dragDegrees)}°`)},
  {id: 'drag-not-tap', view: 'touch', weight: 1, asks: 'A drag does not also open something', needs: ['dragOpened'], test: m => ok(!m.dragOpened, m.dragOpened ? 'a dialog opened' : 'nothing opened')},
  {id: 'label-tap', view: 'touch', weight: 2, asks: 'Tapping a building label opens its card', needs: ['cardOpened'], test: m => ok(m.cardOpened, m.cardTitle || 'did not open')},
  {id: 'drone-touch', view: 'touch', weight: 2, asks: 'The drone button opens drone view and brings you back', needs: ['droneOpened', 'droneClosed'], test: m => ok(m.droneOpened && m.droneClosed, `${m.droneOpened ? 'up' : 'did not open'}, ${m.droneClosed ? 'back' : 'did not return'}`)},
  {id: 'drone-fly-touch', view: 'touch', weight: 1, asks: 'The forward button flies the drone', needs: ['droneOpened', 'droneMetres'], test: m => ok(m.droneMetres >= 10, `${n(m.droneMetres)} m`)},
  {id: 'drone-ramp-touch', view: 'touch', weight: 2, asks: 'Held forward by touch, the drone speeds up to about twice its starting speed, and slows again when let go', needs: ['droneOpened', 'droneStartSpeed', 'droneTopSpeed', 'droneAfterSpeed'], test: m => ok(m.droneTopSpeed > m.droneStartSpeed * 1.7 && m.droneTopSpeed < m.droneStartSpeed * 2.3 && m.droneAfterSpeed < m.droneStartSpeed * 1.15, `${n(m.droneStartSpeed * 2.23694, 1)} to ${n(m.droneTopSpeed * 2.23694, 1)} mph, then ${n(m.droneAfterSpeed * 2.23694, 1)} after letting go`)},
  // ---- timing
  {id: 'first-picture', view: 'timing', weight: 2, asks: 'The place is on screen within 20 seconds', needs: ['readyMs'], test: m => ok(m.readyMs <= 20000, n(m.readyMs / 1000, 1) + ' s')},
  {id: 'touch-latency', view: 'timing', weight: 3, asks: 'You start moving within 150 ms of touching forward', needs: ['latencyMs'], test: m => ok(m.latencyMs <= 150, n(m.latencyMs) + ' ms')},
  {id: 'frame-rate', view: 'timing', weight: 3, asks: 'At least 30 frames a second while walking', needs: ['walkFps'], test: m => ok(m.walkFps >= 30, n(m.walkFps) + ' fps')},
  {id: 'even-frames', view: 'timing', weight: 2, asks: 'Under 5% of frames take over 50 ms while walking', needs: ['longShare'], test: m => ok(m.longShare < .05, `${n(m.longShare * 100, 1)}% long frames`)},
  {id: 'no-stall', view: 'timing', weight: 2, asks: 'No frame takes over a quarter of a second while walking', needs: ['worstMs'], test: m => ok(m.worstMs <= 250, n(m.worstMs) + ' ms worst')},
  {id: 'drone-frames', view: 'timing', weight: 1, asks: 'At least 30 frames a second in drone view', needs: ['droneFps'], test: m => ok(m.droneFps >= 30, n(m.droneFps) + ' fps')},
  // ---- stability
  {id: 'still-picture', view: 'stability', weight: 3, asks: 'Standing still, the picture does not flicker', needs: ['stillFlicker'], test: m => ok(m.stillFlicker < 2, `brightness varies by ${n(m.stillFlicker, 1)} of 255`)},
  {id: 'still-labels', view: 'stability', weight: 3, asks: 'Standing still, no label blinks on or off', needs: ['stillToggles'], test: m => ok(m.stillToggles === 0, `${m.stillToggles} changes in ${n(m.stillSeconds, 1)} s`)},
  {id: 'still-hud', view: 'stability', weight: 2, asks: 'Standing still, no label or panel moves', needs: ['stillJitter'], test: m => ok(m.stillJitter < 2, `${n(m.stillJitter, 1)} px`)},
  {id: 'still-street', view: 'stability', weight: 2, asks: 'Standing still, the street name does not change', needs: ['stillStreetChanges'], test: m => ok(m.stillStreetChanges === 0, `${m.stillStreetChanges} changes`)},
  {id: 'walk-labels', view: 'stability', weight: 2, asks: 'Walking, no label blinks more than three times', needs: ['walkThrash'], test: m => ok(m.walkThrash <= 3, `busiest label changed ${m.walkThrash} times in ${n(m.walkThrashSeconds, 1)} s`)},
  {id: 'walk-popping', view: 'stability', weight: 2, asks: 'Walking, the picture does not flash or pop', needs: ['walkPop'], test: m => ok(m.walkPop < 25, `biggest jump in brightness ${n(m.walkPop, 1)} of 255`)},
  {id: 'layout-shift', view: 'stability', weight: 2, asks: 'Standing still, the page layout does not jump (shift score under 0.1)', needs: ['layoutShift'], test: m => ok(m.layoutShift < .1, n(m.layoutShift, 3))},
  {id: 'no-errors', view: 'stability', weight: 2, asks: 'No script errors', needs: ['errors'], test: m => ok(m.errors.length === 0, m.errors.length ? m.errors.slice(0, 3).join(' | ') : 'none')}
]);
export const MOBILE_IDEAS = Object.freeze([
  {id: 'm-bigger-taps', view: 'layout', title: 'Enlarge the small controls on a phone', does: `Controls under ${PHONE.tap} px are easy to miss with a thumb. Give them a larger hit area, or fold rarely used ones into the menu.`, evidence: ps => {const s = new Set(); for (const p of ps) for (const b of p.m.smallTaps || []) s.add(b); return [...s].slice(0, 8).join(', ');}},
  {id: 'm-room-for-labels', view: 'layout', title: 'Make room for building labels on a phone', does: 'Where labels exist but none finds room, let them sit over the lower panels\' margins, shrink them, or show the nearest one in the street pill.', evidence: ps => list(where(ps, m => m.labelsWanted > 0 && m.labelsShown === 0))},
  {id: 'm-declutter', view: 'layout', title: 'Give the picture more of the screen', does: 'Collapse the place block and the position readout to one line on a phone, and show them in full on a tap.', evidence: ps => list(where(ps, m => m.pictureShare < .5))},
  {id: 'm-separate', view: 'layout', title: 'Keep controls from overlapping', does: 'Where two controls share space on a narrow screen, stack them or hide the lesser one.', evidence: ps => {const s = new Set(); for (const p of ps) for (const b of p.m.overlaps || []) s.add(b); return [...s].slice(0, 5).join('; ');}},
  {id: 'm-steady-labels', view: 'stability', title: 'Stop labels blinking', does: 'Hold a label for a moment before hiding it, and do not re-place labels while nothing is moving.', evidence: ps => list(where(ps, m => m.stillToggles > 0 || m.walkThrash > 3))},
  {id: 'm-smooth-loading', view: 'stability', title: 'Fade new scenery in', does: 'Where the picture jumps as you walk, blend newly loaded blocks in over a few frames.', evidence: ps => list(where(ps, m => m.walkPop >= 25))},
  {id: 'm-lighter-scene', view: 'timing', title: 'Lighten the scene on a phone', does: 'Where frames are slow or uneven, draw a shorter near-detail radius and fewer trees at phone size.', evidence: ps => list(where(ps, m => m.walkFps < 45 || m.longShare >= .05 || m.worstMs > 250))},
  {id: 'm-quicker-touch', view: 'timing', title: 'Answer a touch sooner', does: 'Where movement starts late after a touch, begin moving on the first frame.', evidence: ps => list(where(ps, m => m.latencyMs > 150))}
]);
export const MOBILE_CANDIDATES = Object.freeze([
  {view: 'touch', title: 'A thumb stick in place of six buttons', does: 'One drag-anywhere stick for walking and turning, freeing the lower screen.', check: 'the hold, release and turn checks, run on the stick'},
  {view: 'touch', title: 'Pinch or two-finger drag for the drone', does: 'Fly the drone by dragging the map itself.', check: 'a two-finger drag moves the drone and never the walker'},
  {view: 'timing', title: 'Test on a slow phone', does: 'Frame timings here come from whatever device runs the audit. Run it on an older phone for a floor.', check: 'the timing checks, on the device'},
  {view: 'stability', title: 'Haptic tick on arrival and on a stamp', does: 'A short vibration where supported.', check: 'none: needs a hand'}
]);
export const MOBILE_KIT = Object.freeze({checks: MOBILE_CHECKS, views: MOBILE_VIEWS, ideas: MOBILE_IDEAS, candidates: MOBILE_CANDIDATES});
