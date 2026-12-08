import test from 'node:test';
import assert from 'node:assert/strict';
import {homeStyle, HOME_LOOKS} from '../src/home-style.js';
import {climateAt} from '../src/climate.js';
import {areaContext} from '../src/context.js';

test('where a square is decides what its houses look like, to a degree', () => {
  const at = (lng, lat) => homeStyle([lng, lat], climateAt([lng, lat]));
  const places = {
    'Rowena Village, Cebu': [124.067, 10.064, 1], 'Lagos': [3.38, 6.45, 1], 'Manaus': [-60.02, -3.1, 1],
    'Cairo': [31.24, 30.04, 2], 'Phoenix': [-112.07, 33.45, 2],
    'Seville': [-5.98, 37.39, 3], 'Athens': [23.73, 37.98, 3], 'Bogotá': [-74.07, 4.71, 3],
    'London': [-0.13, 51.51, 4], 'Paris': [2.35, 48.86, 4], 'Munich': [11.58, 48.14, 4],
    'Tokyo': [139.69, 35.69, 5], 'Seoul': [126.98, 37.57, 5],
    'Stockholm': [18.07, 59.33, 6], 'Tromsø': [18.96, 69.65, 6], 'Fairbanks': [-147.72, 64.84, 6],
    'Mebane, NC': [-79.27, 36.1, 0], 'Chicago': [-87.63, 41.88, 0], 'Auckland': [174.76, -36.85, 0]
  };
  for (const [name, [lng, lat, look]] of Object.entries(places)) assert.equal(at(lng, lat).look, look, `${name}: ${at(lng, lat).name} (${climateAt([lng, lat]).label})`);
  assert.equal(HOME_LOOKS.length, 7);
  const cebu = at(124.067, 10.064), cairo = at(31.24, 30.04), london = at(-0.13, 51.51);
  assert.deepEqual([cebu.low, cebu.flat], [true, false]); assert.deepEqual([cairo.low, cairo.flat], [true, true]); assert.deepEqual([london.low, london.flat], [false, false]);
  assert.equal(homeStyle(null, null).look, 0, 'no climate, no claim');
  assert.equal(areaContext({lat: 51.51, lng: -0.13, footprints: []}).homes.look, 4, 'carried on the area context');
});
