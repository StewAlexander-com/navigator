import test from 'node:test';
import assert from 'node:assert/strict';
import {VIEWS, PLACES, CHECKS, IDEAS, CANDIDATES, placesFor, judge, score, ideasFor, summarise, MOBILE_VIEWS, MOBILE_CHECKS, MOBILE_PLACES, MOBILE_KIT, PHONE, ORIENTATIONS, orientationOf} from '../src/audit/scenarios.js';

const picture = {mean: 120, spread: 40, distinct: 14};
// A visit in which everything went right.
const good = () => ({readyMs: 9000, flyIn: true, descentClear: true, cardFacts: 'CITY · CONTINENTAL · HOUSES: BRICK', pictureStreet: picture, onRoad: true, street: 'Main Street', areaName: 'Ottawa', eyebrow: 'CITY · CONTINENTAL', pills: 3, pillsNamed: 2, miniLabels: 2, signBlades: 2,
  walkMetres: 14, walkSeconds: 6, walkAsked: false, walkOnRoad: true, walkRoadKind: 'residential', fps: 60, omitted: 0, turnKept: true, turnNote: 'kept the turn', offers: 2, offersNamed: 1, pickWorked: true, cardOpened: true, cardRows: 5, cardLink: true, passportOpened: true, passportStamps: 1,
  searchResults: 3, searchMs: 900, droneUpMs: 2500, pictureDrone: picture, droneSpeed: 6.6, droneTopSpeed: 13.4, droneStreets: 4, droneLandmarks: 2, droneYou: true, droneWhere: 'You are 240 m behind left', droneMovedYou: 0, droneBackMs: 3000, landVerdict: 'confirmed', landSource: 'aws', landStreetLift: 0, unnamedButtons: 0, smallButtons: 0, errors: []});

test('the audit covers all four views, every check belongs to one, and ids are unique', () => {
  assert.deepEqual(Object.keys(VIEWS), ['play', 'experience', 'navigation', 'education']);
  for (const v of Object.keys(VIEWS)) assert.ok(CHECKS.filter(c => c.view === v).length >= 5, `${v} has at least five checks`);
  assert.equal(new Set(CHECKS.map(c => c.id)).size, CHECKS.length); assert.ok(CHECKS.every(c => c.view in VIEWS && c.weight >= 1 && c.weight <= 3 && c.asks && c.needs.length));
  assert.ok(PLACES.length >= 6 && placesFor('quick').length === 2 && placesFor('full').length === PLACES.length); assert.equal(new Set(PLACES.map(p => p.id)).size, PLACES.length);
  assert.ok(IDEAS.every(i => i.view in VIEWS && i.title && i.does) && CANDIDATES.every(c => c.view in VIEWS && c.check));
});
test('a visit where everything went right scores 100 in every view; one failure costs its weight', () => {
  const all = judge(good()); assert.ok(all.every(r => r.state === 'pass'), all.filter(r => r.state !== 'pass').map(r => r.id + ':' + r.state).join(', '));
  const s = score(all); for (const v of [...Object.keys(VIEWS), 'all']) assert.equal(s[v].score, 100, v);
  const bad = judge({...good(), turnKept: false, turnNote: 'swung back'}), sb = score(bad); assert.equal(bad.find(r => r.id === 'turn-kept').state, 'fail'); assert.ok(sb.play.score < 100 && sb.navigation.score === 100); assert.equal(sb.play.failed, 1);
});
test('what was not measured is skipped, never failed', () => {
  const none = judge({}); assert.ok(none.every(r => r.state === 'skipped')); assert.equal(score(none).all.score, null);
  const noDrone = judge({...good(), droneUpMs: undefined, pictureDrone: undefined, droneSpeed: undefined, droneTopSpeed: undefined, droneStreets: undefined, droneLandmarks: undefined, droneYou: undefined, droneWhere: undefined, droneMovedYou: undefined, droneBackMs: undefined});
  assert.ok(noDrone.filter(r => r.id.startsWith('drone')).every(r => r.state === 'skipped')); assert.equal(score(noDrone).all.score, 100);
});
test('the faults already met in use would each have been caught', () => {
  const caught = (m, id) => assert.equal(judge({...good(), ...m}).find(r => r.id === id).state, 'fail', id);
  caught({landVerdict: 'unavailable', landSource: ''}, 'land-heights'); caught({landVerdict: 'single'}, 'land-heights'); caught({landStreetLift: 3.2}, 'land-street-flat');   // v0.1.101: no heights, unchecked heights, a street left tilted
  caught({pictureDrone: {mean: 220, spread: 3, distinct: 2}}, 'drone-picture');        // v0.1.84: washed out away from you
  caught({turnKept: false}, 'turn-kept');                                               // v0.1.79: swung back after a standing turn
  caught({street: '', streetShown: 'Unnamed road'}, 'street-named'); assert.equal(judge({...good(), street: '', streetShown: 'Service road off Lisgar Street'}).find(r => r.id === 'street-named').state, 'pass');                                                 // "Street name unavailable"
  caught({flyIn: false}, 'fly-in');                                                     // v0.1.74: no fly-in at all
  caught({walkMetres: 0}, 'walk-moves');                                                // v0.1.69: stuck on Lombard Street
  caught({droneMovedYou: 12}, 'drone-still'); caught({droneTopSpeed: 6.7}, 'drone-ramp'); caught({errors: ['x is not defined']}, 'no-errors');
});
test('enhancements are proposed only where the measurements point to them, with the places named', () => {
  const places = [{id: 'a', name: 'Ottawa', m: {...good(), street: '', droneLandmarks: 0}}, {id: 'b', name: 'Paris', m: good()}, {id: 'c', name: 'New York', m: {...good(), walkRoadKind: 'footway', fps: 38}}];
  const ideas = ideasFor(places), by = id => ideas.find(i => i.id === id);
  assert.equal(by('name-the-unnamed').evidence, 'Ottawa'); assert.equal(by('drone-more-tags').evidence, 'Ottawa'); assert.equal(by('prefer-streets').evidence, 'New York'); assert.equal(by('steadier-frames').evidence, 'New York');
  assert.equal(by('richer-cards'), undefined); assert.equal(ideasFor([{id: 'b', name: 'Paris', m: good()}]).length, 0, 'nothing to propose where nothing points to it');
  const sum = summarise(places); assert.equal(sum.places.length, 3); assert.ok(sum.failures.every(f => f.place)); assert.equal(sum.failures[0].weight, Math.max(...sum.failures.map(f => f.weight)), 'worst first'); assert.ok(sum.candidates.length >= 6);
});

// A phone visit in which everything went right.
const phone = () => ({viewport: [390, 844], overflowX: 0, offscreen: [], overlaps: [], smallTaps: [], spilling: [], blocksOverlap: [], clearShare: .78, controlCount: 12, coreMissing: [], streetShown: true, creditShown: true, foldArea: {present: true, hidden: true, opened: true, closed: true}, foldInfo: {present: true, hidden: true, opened: true, closed: true}, covered: [], droneCovered: [], labelsWanted: 3, labelsShown: 2, labelsNoRoom: 1, tinyText: [], padCentre: .85, pictureShare: .6, cardFits: true, tapLanded: true, holdMetres: 9, holdSeconds: 5, driftMetres: 0, turnDegrees: 45, dragDegrees: 21, dragOpened: false,
  cardOpened: true, droneOpened: true, droneClosed: true, droneMetres: 70, droneStartSpeed: 6.7, droneTopSpeed: 13.4, droneAfterSpeed: 6.7, readyMs: 8000, latencyMs: 40, walkFps: 60, longShare: 0, worstMs: 30, droneFps: 60, stillFlicker: 0, stillToggles: 0, stillSeconds: 4, stillJitter: 0, stillStreetChanges: 0, walkThrash: 1, walkThrashSeconds: 6, walkPop: 6, layoutShift: 0, errors: []});
test('the mobile audit has its own four views, and a perfect phone visit scores 100 in each', () => {
  assert.deepEqual(Object.keys(MOBILE_VIEWS), ['layout', 'touch', 'timing', 'stability']); assert.equal(new Set(MOBILE_CHECKS.map(c => c.id)).size, MOBILE_CHECKS.length);
  for (const v of Object.keys(MOBILE_VIEWS)) assert.ok(MOBILE_CHECKS.filter(c => c.view === v).length >= 6, `${v} has at least six checks`);
  assert.equal(MOBILE_PLACES.length, 6, 'three places, each both ways up'); assert.ok(MOBILE_PLACES.every(p => p && p.at && p.orientation)); assert.equal(PHONE.width, 390);
  assert.deepEqual(ORIENTATIONS.landscape, [844, 390]); assert.equal(orientationOf(844, 390), 'landscape'); assert.equal(orientationOf(390, 844), 'portrait'); assert.equal(new Set(MOBILE_PLACES.map(p => p.id)).size, 6);
  const sum = summarise([{id: 'a', name: 'Mebane', m: phone()}], MOBILE_KIT); for (const v of [...Object.keys(MOBILE_VIEWS), 'all']) assert.equal(sum.score[v].score, 100, v); assert.equal(sum.ideas.length, 0); assert.ok(sum.candidates.length >= 4);
});
test('what spoils play on a phone is caught: a stuck control, a slow touch, flicker, blinking labels, popping, overlap', () => {
  const caught = (m, id) => assert.equal(judge({...phone(), ...m}, MOBILE_CHECKS).find(r => r.id === id).state, 'fail', id);
  caught({driftMetres: 4}, 'release-stops'); caught({droneTopSpeed: 6.7}, 'drone-ramp-touch'); caught({droneAfterSpeed: 13.4}, 'drone-ramp-touch'); caught({holdMetres: 0}, 'hold-forward'); caught({latencyMs: 400}, 'touch-latency'); caught({walkFps: 22}, 'frame-rate'); caught({longShare: .2}, 'even-frames'); caught({worstMs: 900}, 'no-stall');
  caught({stillFlicker: 9}, 'still-picture'); caught({stillToggles: 3}, 'still-labels'); caught({stillJitter: 6}, 'still-hud'); caught({walkThrash: 9}, 'walk-labels'); caught({walkPop: 60}, 'walk-popping'); caught({layoutShift: .4}, 'layout-shift');
  caught({overflowX: 30}, 'no-sideways-scroll'); caught({spilling: ['Drone view']}, 'labels-fit'); caught({clearShare: .55}, 'screen-clear'); caught({controlCount: 19}, 'few-controls'); caught({coreMissing: ['search (not shown)']}, 'core-controls'); caught({creditShown: false}, 'credit-stays'); caught({streetShown: false}, 'street-stays'); caught({foldInfo: {present: true, hidden: true, opened: false, closed: true}}, 'folds-work'); caught({foldArea: {present: false}}, 'folds-work'); caught({blocksOverlap: ['VIRTUAL POSITION / © OpenStreetMap (22 px)']}, 'blocks-apart'); caught({droneCovered: ['Move forward under You are 176 m behind']}, 'controls-clear'); caught({labelsShown: 0, labelsNoRoom: 3}, 'labels-shown'); caught({offscreen: ['Expand']}, 'controls-on-screen'); caught({overlaps: ['Recenter / Expand']}, 'controls-apart'); caught({smallTaps: ['Change place (30)']}, 'tap-size'); caught({pictureShare: .3}, 'picture-share'); caught({viewport: [1280, 800]}, 'phone-size');
  const ideas = summarise([{id: 'a', name: 'New York', m: {...phone(), walkFps: 24, stillToggles: 2, smallTaps: ['Menu (36)']}}], MOBILE_KIT).ideas.map(i => i.id); assert.deepEqual(ideas, ['m-bigger-taps', 'm-steady-labels', 'm-lighter-scene']);
});

test('v0.1.97: a phone held sideways is judged too: its size, and that the thumbs\' controls sit in the corners with the middle clear', () => {
  const side = {...phone(), viewport: [844, 390], orientation: 'landscape', padSide: .1, viewSide: .88, middleClear: .97, droneMiddleCovered: 0}, run = m => judge(m, MOBILE_CHECKS), state = (m, id) => run(m).find(r => r.id === id).state;
  assert.ok(run(side).every(r => r.state === 'pass'), run(side).filter(r => r.state !== 'pass').map(r => r.id).join(', '));
  assert.equal(state({...side, padSide: .5}, 'thumbs-corners'), 'fail', 'the pad in the middle of the screen'); assert.equal(state({...side, middleClear: .5}, 'thumbs-corners'), 'fail', 'panels across the middle');
  assert.equal(state({...side, viewport: [390, 844]}, 'phone-size'), 'fail', 'asked for landscape, ran upright'); assert.equal(state({...side, viewport: [1280, 720]}, 'phone-size'), 'fail');
  assert.equal(state(phone(), 'thumbs-corners'), 'skipped', 'not asked of an upright phone'); assert.equal(state({...side, droneMiddleCovered: .4}, 'drone-middle'), 'fail');
});
