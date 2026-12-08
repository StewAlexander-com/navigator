// What an ordinary house looks like here (v0.1.66). OpenStreetMap almost never says what a house is built of, so the
// look is a regional default chosen from where the square is: its climate (the bundled Köppen map) and, coarsely,
// its part of the world. It is a default "to a degree": it tells a Philippine village from a Swedish one, not one
// street from the next, and a stated material, height or roof always wins.
//   look  walls                              roofs
//   0     clapboard, light colours           shingles                  (North America, Oceania, elsewhere)
//   1     painted block, pastels             corrugated sheet          (tropics)
//   2     earth and render                   flat                      (deserts and steppe)
//   3     white and ochre render             clay tile                 (Mediterranean climates, Latin America)
//   4     brick and render                   slate and tile            (temperate Europe)
//   5     pale render                        dark glazed tile          (East Asia)
//   6     painted timber                     dark sheet                (the far north)
export const HOME_LOOKS = Object.freeze(['clapboard and shingle', 'painted block and sheet roof', 'earth and render, flat roof', 'render and clay tile', 'brick and tile', 'render and dark tile', 'painted timber']);
const inBox = ([lng, lat], [w, s, e, n]) => lng >= w && lng <= e && lat >= s && lat <= n;
const REGION = {europe: [-25, 35, 45, 72], eastAsia: [97, 18, 150, 54], latinAmerica: [-118, -56, -34, 24]};
// {look, name, low (single-storey houses by default), flat (flat roofs unless one is tagged)}.
export function homeStyle(point, biome) {
  const group = biome?.group, key = biome?.key, at = Array.isArray(point) && point.every(Number.isFinite) ? point : [0, 0];
  let look = 0;
  if (group === 'tropical') look = 1;
  else if (group === 'arid') look = 2;
  else if (group === 'polar' || key === 'subarctic' || (inBox(at, REGION.europe) && at[1] >= 58)) look = 6;
  else if (key === 'mediterranean' || inBox(at, REGION.latinAmerica)) look = 3;
  else if (inBox(at, REGION.europe)) look = 4;
  else if (inBox(at, REGION.eastAsia)) look = 5;
  return {look, name: HOME_LOOKS[look], low: look === 1 || look === 2, flat: look === 2};
}
