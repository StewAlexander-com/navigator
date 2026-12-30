# Navigator

A first-person explorer of real OpenStreetMap streets, built as an educational tool: go anywhere, land on a named street, and walk it. It runs in the browser as a GitHub Pages PWA. **v0.1.102 · Prototype G.** Sensors are off until you enable them; the app never requests a camera and does not provide route guidance.

What it does today:

- **Go anywhere.** Search a place or a street address (loose spellings work, e.g. "104 Elizabeth Ln"), or use your own location. You always land on a named street when one is within 250 m.
- **Arrive from the air.** A short survey of the area from above, then a descent checked against every building outline, landing so you look down the street.
- **Walk the road.** Forward follows the road round any bend. To take another street, tap its name on a signpost, or turn toward it and press the **Go down …** button that appears on it. Leaving the road asks first.
- **Buildings as the data describes them.** Real footprints, measured heights where open data has them, houses drawn as houses, and a house style picked from the region (seven looks).
- **Landmarks as what they are.** Pavilions, obelisks, towers, lighthouses, domes, arches, forts and pagodas get their own shapes instead of office blocks.
- **Names everywhere.** Street signs, building labels (name, address or type, with inferred ones marked), house numbers filled from open address registers, and an overview circle with readable street names that opens OpenStreetMap.
- **Drone view.** A button lifts the view above where you stand; fly it level at 15 mph to see the layout, with street names lying along their streets and landmarks tagged. You stay where you are on the ground.
- **Small pleasures.** A quiet footstep while walking, and a passport that stamps each named place whose card you open.

Each change is described under its version heading in [Level of detail (Prototype G)](#level-of-detail-prototype-g), newest first, with its limits.

Known limits at v0.1.102: the land's heights (v0.1.101) shape the view from the air and the horizon, not the street you walk, which stays level (see *The lie of the land*); where sidewalks are mapped as their own paths (midtown Manhattan), a turn made with the keys can put you on the sidewalk rather than the street, and the street name then reads blank (the **Go down** button prefers the named street); there is no on-screen sign that a tapped turn is pending; picking a street carries you to it in a straight line, through anything in between; the arrival flight can approach from the side of the street it lands on; trees and bridges are not treated as flight obstacles; there is no collision with buildings.

[![Navigator showing sunlit OSM buildings, a floating South Spring Street label, and a cyan compass chevron in the Los Angeles demo](docs/images/navigator-hero.png)](https://stewalexander-com.github.io/navigator/)

- Live app: https://stewalexander-com.github.io/navigator/
- Architecture: https://stewalexander-com.github.io/navigator/architecture.html
- Local: `npm ci`, `npm run dev`, open the printed URL at `/navigator/`.
- Production: `npm test && npm run build`, then `npm run preview`.

## Controls

**Walking.** W or Arrow Up walks forward and S or Arrow Down walks back; A and D step sideways; Arrow Left and Right turn; Page Up and Page Down tilt the view; dragging looks around. Touch buttons do the same, and holding a move button speeds up, to 35 mph. On a road, forward follows the road rather than the camera. A tap on Left or Right takes the next junction on that side (remembered for 80 m or 30 seconds); turning the view 18 degrees or more toward a side street within 60 m, then walking forward, takes it too. **Picking a street:** tap a street's name on a signpost and you are carried onto that street, facing down it. Or turn the view toward any other street within 70 m: a **Go down …** button appears on it (for a street with no name it asks, e.g. **Go down this unnamed path?**); press it to be carried there, ignore it to stay. Stepping off the road's edge opens **Go off road?**: Yes lets you roam, No puts you back on the centre of the road. Recenter restores the starting pose. At the edge of the loaded area you are offered the next 800 m square; the scene is drawn to 180 m.

**Drone view.** **Drone view** (beside Recenter) looks down from above your position. The same keys and buttons fly it: forward, back and sideways at 15 mph (holding forward past three seconds builds to 30), Left and Right or a drag to turn. There is no up or down. **Street view** (the same button) or Escape flies you back down to first person where you stood.

**Places.** **Change place** searches places and addresses. Arriving plays the fly-in; any key or tap during the survey lands at once. Tap a building label for its card and an online cross-check; opening a named place's card stamps the passport. Hover or tap the overview circle to enlarge it; it opens OpenStreetMap at the spot.

**Use my location** (header or field guide) opens an explicit prompt, then requests Geolocation and, on iPhone, motion & orientation permission from that tap. While enabled, your real position moves the camera and your compass turns it; movement buttons hide. Drag left or right to look through a full 360° circle; release to ease back to the latest phone heading. A sweep across 80% of the screen covers one turn. GPS and compass keep updating while you hold the view. Tap **View: compass** to enter **View: free look**: drag or use the turn buttons while GPS keeps moving your position. Compass readings continue unchanged, and the chevron keeps its resolved compass bearing while you look around. Tap the same button to ease the view back to compass-follow. If the compass is denied or absent, drag and the turn buttons keep controlling heading. Recenter becomes **Snap** (jump to the latest fix). Toggling the button again returns to manual controls at the current place.

While the app is waiting on something — the bundled area at startup, a live square (download, parse, geometry build), the next square being prepared ahead, or the first GPS fix — the notice pill shows a tqdm-style progress strip: a label, a bar (filled when the total is known, sweeping when it is not) and a status line with percent, bytes read, transfer rate, an elapsed clock and the current phase or the reason a fix is still being waited for. The road-package footer line carries a thin fill bar while packages download.

The app starts with a bundled, real OSM area. The field guide offers an explicit live Overpass refresh, falling back to the OSM API if Overpass is unavailable (but never on a rate limit). Overpass can be unavailable or rate-limited; a failed refresh retains the current scene and the next live attempt waits 30 s, doubling per failure to 5 min with ±20 % jitter and never less than a readable `Retry-After`. Refreshed and GPS-downloaded building areas last for the current session. Road packages are independently downloaded from OSM via Overpass and stored locally in IndexedDB. The bundled area and shell work offline after the service worker finishes installation.

## Architecture and scope

Read `public/architecture.html` for the complete staged architecture, explicit adaptations, privacy model and platform limitations. MapLibre controls the true 1.65 m eye-height camera. A single Three.js custom layer batches extruded OSM footprints, ground and roads into three world draw calls, plus four for the hovering chevron. GPU shaders enforce distance fog and cutoff. OSM conversion and building triangulation run in a worker. Native `fill-extrusion` is deliberately replaced by this inspectable bounded renderer.

Buildings use real OSM footprints, including polygon holes. Missing height tags use simple defaults (12 m for a generic footprint; 6.5 m for a small generic footprint in residential context; per-type values for house-like types and outbuildings). Windows, road widths and the gable drawn on small rectangular homes are illustrative. No surveyed façade, terrain, collision detection, camera heading correction, or route engine is claimed in this stage. Sun correction requires the explicit shadow alignment described below.

## Budgets

90,000 building vertices (building counts are only a 4,000 sanity cap); 18,000 road vertices; 180 m rendered radius; 1.5 maximum device pixel ratio (dynamic down to 0.75); 8 MiB response cap; one GPS square loaded at a time — 800 m centred on the fix at walking pace, growing 30 m of half-size per m/s above 3 m/s to a 2 km square centred six seconds of travel ahead at 13 m/s and above, stepping down 800 m → 500 m when a response is oversized or Overpass times out; the worker keeps up to eight parsed squares (16 MiB of source responses) for the session and, above 3 m/s, prefetches the next square eight seconds (at least 100 m) before the view radius reaches the edge. Under pressure buildings step down to façades and bounding boxes before the furthest are omitted, and omissions are reported on screen (v0.1.42). Geometry replacement disposes old GPU buffers. Prototype E reuses cached chunk geometry; Prototype F supplies ingest-time street sectors for the bundled snapshot; broader buffer pooling remains future work.

Sensor thresholds (`src/sensors.js`): fixes worse than ±60 m are ignored; motion implying more than 15 m/s beyond the combined accuracy radii is rejected, recovering after three consecutive rejections or 30 s; position eases with a 0.55 s time constant and snaps above 45 m; heading eases with a 0.22 s time constant. When the receiver reports its own speed, the plausibility gate widens to 1.5 × that speed and the snap threshold to three fix intervals of travel, whichever is larger than the walking values; below 10 m/s and 15 m/s respectively nothing changes. Above 3 m/s the camera aims at the last fix advanced along the GPS course (dead reckoning, at most 2 s) and its heading blends from the compass toward the course, fully from 7 m/s or whenever the platform reports compass accuracy worse than 25°; at walking pace both rules are inert. The render loop sleeps once the pose settles within 1 cm and 0.05°, so a stationary user costs no frames.

Performance UI shows measurements, not hardcoded success values. Geometry byte counts exclude road buffers, browser and GPU overhead. The frame interval is requestAnimationFrame timing while moving, not GPU execution time. Total GPU memory is unavailable. Physical-device 15–20 minute sessions remain untested until recorded.

## Deployment

The Pages workflow installs the lockfile, runs tests, builds, uploads `dist`, and deploys. GitHub repository Settings → Pages must use GitHub Actions. Vite base, PWA scope and service worker scope are `/navigator/`. No API keys or environment secrets are required. App dependencies are bundled locally, not loaded from a CDN at runtime.

## Data and assets

OpenStreetMap data is © OpenStreetMap contributors, available under the ODbL: https://www.openstreetmap.org/copyright. The fixed snapshot's provenance is in `public/osm-provenance.json`; the raw OSM download is preserved in `public/osm-snapshot.json`. Do not replace this with fabricated data under an OSM label. `tests/fixtures/mebane-800m.json` is a second real Overpass response (fetched 2026-09-23, OSM base 2026-09-22T08:45:51Z) for the 800 m square Navigator requests around Elizabeth Lane, Mebane, NC — 153 buildings, 151 of them bare `building=yes` from `microsoft/BuildingFootprints` with no height, level or address tags — used by the unit and browser checks as a tag-poor suburban case; it is likewise © OpenStreetMap contributors under the ODbL. GPS areas are live Overpass/OSM API downloads of the square around your fix (800 m at walking pace, up to 2 km and centred ahead when driving); when a fix lies inside the bundled Los Angeles box, the bundled snapshot is reused instead of downloading, and a square already downloaded this session is reused without a request.

Terrain heights (v0.1.101) are fetched at run time, not bundled: Terrain Tiles by Mapzen, hosted by AWS Open Data (https://registry.opendata.aws/terrain-tiles/, sources and their attribution at https://github.com/tilezen/joerd/blob/master/docs/attribution.md); Mapterhorn (https://mapterhorn.com/attribution); and Open-Meteo's elevation API (https://open-meteo.com/en/docs/elevation-api, CC BY 4.0, Copernicus DEM GLO-90, free for non-commercial use). The footer credits all three.

The supplied reference image is preserved unchanged and displayed rotated 90° clockwise on the architecture page using CSS. It is a reference, not the 3D scene background. It is excluded from the offline shell cache.

## Reproduce browser validation

Run `npx playwright install chromium`, start `npm run preview -- --port 4173` after building, then run `npm run test:browser`. Screenshots and raw measurements go to ignored `test-results/`. For Prototype C occlusion checks, also start `npm run dev -- --port 5173` and run `npm run test:chevron`; this checks partial/full/behind-wall cases and a real OSM wall through the production renderer. These checks cover movement, recenter, mouse look, dialogs, narrow-screen layout, same-origin startup requests, and a real offline reload. A second browser context grants geolocation and drives the real Geolocation API with Playwright fixes plus synthetic `deviceorientationabsolute` events: opt-in dialog, first fix, eased movement and travel course, temporary compass look-around with spring-back, an inaccurate fix being ignored, a walk that re-anchors a live square (Overpass answered with the bundled real snapshot), and stopping. A third context denies geolocation and must stay usable manually. A fourth context drives 30 s due north at 27 m/s (60 mph) with ±4 m fixes at 1 Hz and an in-car compass swinging ±30° at 10 Hz; because Playwright drops `coords.speed`/`coords.heading`, those fixes are dispatched through a page-side `watchPosition` shim. It asserts every fix is accepted, the view heading stays within 5° of the GPS course, a per-frame probe never sees a step above 10 m or any backwards motion, and the drive costs at most five Overpass requests. Results are recorded in `docs/validation.md`.

## Hovering chevron

A thin cyan chevron floats parallel to the ground at 0.75 m, 4.5 m ahead of the view. The camera remains at 1.65 m, so the horizontal glyph is visible from above. Body, edges, glow and ground shadow are depth-tested against the same building geometry as the world. It consumes the smoothed compass heading when available, including during free look; otherwise it uses manual view heading. Compass-follow uses the same smoothing for the camera. Free look changes only view direction, while retaining GPS position, compass observations and the chevron’s compass direction. GPS travel course remains separate and does not override the chevron. Prototype D can add a user-applied shadow-alignment offset to this same heading; camera fusion is deferred. This is heading indication, not route guidance or a measured travel direction. The total draw-call budget remains seven, including four for the chevron. See [Organic Maps ideas and implementation](docs/organic-maps-reference.md).

## GPS and compass (Prototype B)

Position uses `navigator.geolocation.watchPosition` with high accuracy; the Geolocation API exposes no polling rate, so adaptivity comes from filtering and from the idle render loop rather than from sensor duty cycling. Heading uses `deviceorientationabsolute` where available, otherwise `deviceorientation`; iOS supplies `webkitCompassHeading` and requires `DeviceOrientationEvent.requestPermission()` inside the enabling tap. Non-absolute `alpha` values are never treated as a compass. The facing direction is derived from the device rotation matrix by projecting the screen-up axis (device flat) or the rear-camera axis (device upright) onto the ground, whichever is longer, and correcting for `screen.orientation.angle`.

GPS course (`coords.heading`, used when `coords.speed` ≥ 0.6 m/s) sets the travel bearing for chunk prefetch at any pace. From 3 m/s it also enters the camera heading: the compass and course are blended on the circle with a weight that reaches 1 at 7 m/s, or immediately when reported compass accuracy is worse than 25°, because a magnetometer inside a moving car is the less reliable of the two. The chevron shares the fused heading, the Performance panel shows the blend, and the heading source reads GPS COURSE when the course dominates. Walking keeps the pure compass heading.

Hiding the tab stops the position watch and orientation listener; returning restarts them. Raw sensor samples live only in memory. Road-package coverage centers and map data are persisted on this device; no server of ours receives them. Enabling GPS sends the scene bounding box (an 800 m to 2 km square around or ahead of the fix) and requested areas within the 25-mile road target to Overpass or the OSM API, as stated in the prompt. Without an applied shadow alignment, compass heading is uncorrected and can be disturbed indoors or near vehicles. Camera correction remains deferred. Physical iPhone and Android walking results are not yet recorded; Chromium-driven checks are not a substitute.


## Sun cross-check (Prototype D)

Tap **Check with a shadow**. With GPS and compass enabled, stand still by a clear shadow from an upright object on level ground. Hold the phone flat, screen up, with its top edge pointing from the object's base toward the shadow tip. Tap **I'm aligned — check compass**. No need to look at the Sun. When shadows are unclear, indoors or under cloud, skip the check.

NOAA's approximate solar equations predict the true-north shadow bearing from position and UTC time. This independent user alignment enables comparison with the raw compass. Differences of 15° or more get a visible disagreement indicator; the difference may include magnetic declination, interference and alignment error. It is a recorded comparison, not continuous detection of compass drift or a heading-accuracy estimate.

**Apply temporary correction** is a separate, optional action. It adds the observed offset to the compass before existing circular smoothing; both camera and chevron consume that result. **Clear check and correction** restores the uncorrected compass. The check and correction clear on stale sensors, 10 minutes, 100 m displacement, screen rotation, disabling GPS or hiding the app. No camera, network, storage or new permissions are added.

Observation gates: GPS age ≤30 s; compass age ≤2 s; phone tilt under 20° on both axes; at least three readings spanning 400 ms with under 5° spread; solar elevation 10–75°. iOS-reported compass accuracy worse than 20° rejects recording. These thresholds are prototype choices, not calibrated accuracy guarantees. Readings are held in a bounded window (at most 16); solar math runs on status/input refresh, never in the render loop. A stationary GPS session refreshes status once per second; hidden/manual sessions have no timer.

Run `npm run test:sun` against production preview on port 4173 for the controlled daylight/disagreement/apply/clear/stale/night/offline flow. Its clock, GPS fixes and orientation are simulated; physical-phone accuracy remains unvalidated. Math source: [NOAA equations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF). Independent numeric check: [NREL SPA Table A5.1](https://docs.nlr.gov/docs/fy08osti/34302.pdf). Navigator implements the lightweight NOAA approximation, not NREL SPA's precision algorithm.


## Chunk streaming (Prototype E)

The worker partitions the downloaded OSM area into 128 m buckets. Each building and road segment has one owning bucket; selection uses expanded feature bounds so large features crossing bucket boundaries remain candidates. At most 24 chunks intersecting the 180 m view radius plus a 12 m movement margin are active. Up to four additional chunks are prepared ahead of travel, within a 308 m reach. GPS course or accepted manual displacement supplies travel direction, with viewing heading used before movement.

Resident building geometry is cached and reused. Chunks outside the active/prefetch set lose their cache references and become eligible for garbage collection. Changed active geometry is transferred into a single building batch; roads into one road batch. The renderer disposes the previous GPU meshes on replacement. An unchanged active set sends no new geometry; under aggregate budget pressure, priority-order changes may trigger a new batch. The 180 m shader cutoff remains fixed. Initial active chunks are prepared before the bounded prefetch work in the same worker request.

Caps: 28 resident chunks; each cached building chunk ≤9,000 vertices; each road chunk ≤600 vertices. Active batches still obey ≤90,000 building vertices and ≤18,000 road vertices (the current 24-chunk road cap is 14,400). Since v0.1.42 buildings step down to façades and boxes under the per-chunk vertex cap, and whole chunks that cannot fit the aggregate budget become silhouettes. The status line under the data source and the Performance panel report anything simplified or not drawn. Chunk selection runs after roughly 12 m of movement or a 45° travel-direction change while the movement loop is active, not every frame. Draw calls remain seven.

Performance reports active/prefetched/resident counts, cache bytes, evictions/promotions, disposed meshes, source numeric-payload estimate and chunk update time. The geometry estimate is cached building typed arrays plus twice active building/road arrays (CPU plus an assumed GPU copy). It excludes temporary build/transfer copies, JS object overhead, shaders, textures, ground/chevron, MapLibre and driver allocations; it is not total memory. Source data is still parsed and retained for one whole downloaded area. This pass streams geometry within that area, not network chunks. Prototype F adds a precomputed sector graph for the bundled area; PMTiles range reads remain later work. The existing GPS download/re-anchor and failure behavior are retained.

Run `npm run test:stream` against production preview on port 4173 for an actual worker/renderer walk with browser-supplied GPS fixes. This verifies promotion, eviction, bounded counts, GPU disposal counters, idle reuse, same-origin requests and desktop/mobile performance layout. See `docs/validation.md` for measured results and physical-device limits.


## Level of detail (Prototype G)

Per chunk, not per building, so prepared geometry stays cacheable. Chunks within 120 m (plus the 12 m chunk margin) get full extrusion; a full chunk stays full until 144 m (24 m hysteresis), so walking along the boundary does not flicker. Chunks out to 300 m become silhouette prisms: the outer ring simplified (Visvalingam, corners under 1.5² m² dropped, at most 10 corners), walls and a flat roof, no holes or façade. Heights match the near field; a small gabled home's flat roof sits halfway up its near-field ridge. All silhouettes share one draw call (8 world draw calls, was 7), capped at 40,000 vertices, 3,000 vertices per chunk (the 900-building cap was removed in v0.1.42).

Transition: the full-detail shader fades windows, doors, fascias and siding out between 90 and 150 m, and silhouettes use the same lighting with no façade, so crossing the boundary changes outline slightly, not surface. One fog curve now spans 105–294 m (was 63–176 m). Roads keep their 180 m reach and blend into the ground colour from 130 m so no road edge shows in the wider view.

Resource rule: a near chunk that would exceed the 90,000-vertex full-detail budget is downgraded to silhouettes instead of being omitted. Bundled LA at the start pose: 12 full chunks (45 buildings, 5,463 vertices), 20 silhouette chunks (57 buildings, 3,150 vertices, 105 KiB), chunk update 21.6 ms cold / 1.8 ms warm in Node. Silhouettes are the "flat silhouette" option from the brief; textured billboard impostors are not used (they need offscreen rendering per building and add texture memory). OSM supplies no façade data, so distant façade detail is not lost information.

### The lie of the land (v0.1.101)

Topography: the drone view and the arrival flight show the shape of the land, and from the street hills and mountains stand on the horizon. Heights are fetched and checked in `src/terrain-data.js` (pure, tested in Node) and drawn by `src/terrain.js`.

- **Three sources, tried in order, each checked against another.** (1) Terrain Tiles (Mapzen, hosted by AWS Open Data): bare earth where a country publishes it, SRTM elsewhere, as PNG. (2) Mapterhorn: Copernicus GLO-30 with national lidar where there is any, as WebP. (3) Open-Meteo's elevation API: Copernicus GLO-90, as numbers. None needs a key. The first to give a believable grid is used, then compared with another at sixteen points: they agree when the middle (median) difference is within 30 m, or 12% of the grid's own relief in steep country. If they disagree a third breaks the tie, and two that agree outvote the one that does not (its grid is replaced by one of theirs). The performance panel's **Terrain** line says which source was used and whether it was *confirmed*, *unchecked* (only one source answered) or *disputed* (all that answered differ; the first is used).
- **Believable** means: every value a finite height between −450 m and 8,900 m, no more than 2% of the grid without data (small holes are filled from around them), and no scatter of impossible steps between neighbouring cells. That last test is what catches a decoding fault: one wrong red value in a tile is a 256 m spike. Terrain Tiles are decoded from the PNG bytes directly, with no canvas, because a canvas may alter pixels (colour management, anti-fingerprinting noise in some browsers).
- **Best effort, and nothing waits on it.** Every request has a 9 s limit. A failure is noted and the next source tried. With no source at all, or offline, the world stays flat exactly as before; a grid that could not be had is not asked for again for a minute. The scene never waits: relief grows in over about a second when heights arrive.
- **When heights are asked for.** Once you are somewhere of your own choosing (a place you went to, or a refreshed area), or when you open the drone view. Never for the bundled start, which still makes no request at all; not while GPS is driving the view; not when `localStorage` has `navigator-terrain-enabled` set to `false`.
- **Two grids.** *Near*: 4.8 km square, 256 × 256 samples (18.75 m), the land the drone flies over. *Far*: 76.8 km square (300 m), the country to the horizon. A grid's centre is rounded (0.01° and 0.1°), so the same grid is asked for again from anywhere nearby and a source learns your position to about a kilometre, not a metre. A new near grid is fetched once the view is 1 km from the centre of the one in use (12 km for the far one). A grid is one to four tiles, roughly 0.1 to 0.8 MB for a place.
- **On the street nothing moves.** Heights are drawn relative to the ground under you, so you always stand at zero, and on foot the ground is level out to 320 m, reaching its true shape by 900 m. Walking, road following, labels, signs and every height in the app mean what they did. What you gain on foot is the horizon: land that stands more than 0.15° above it is drawn, so Innsbruck has the Nordkette over its roofs and a plain has nothing (and costs nothing).
- **From the air the land takes its true shape.** As the camera climbs through 10 to 70 m (the drone going up, an arrival coming down) every vertex of the ground, roads, land cover, trees and signs is lifted by the land under it. A building is lifted whole, by the height at the middle of its outline (a new `anchor` attribute, 4 bytes a vertex; a 3D part uses its owner's), so it stands upright on a slope. Roads and land cover are cut into pieces no longer than 30 m so they follow the ground. The drone keeps its height above the higher of the land it looks at and the land it is over; its tags and street names sit on the land.
- **Two cues make shape readable**, as on a relief map, because true shape alone is hard to read from above: slopes take the scene's afternoon sun (drawn 2.5× steeper for the light only), and ground below you is a little darker and cooler, ground above you a little lighter and warmer. Level ground at your own height is unchanged.
- **The country beyond the scene** is two shaded meshes (near and far) drawn before the scene with depth of their own, so a ridge hides the valley behind it; the depth buffer is then cleared and the scene drawn over them. The earth's curve is included, which is what hides a far range behind a near one.
- **Its colour is the ground's (v0.1.102).** The country beyond the scene is drawn in the scene's own ground colour: the climate's first earth tone, patched with its second in patches hundreds of metres across, and the second tone (bare ground) wherever it is steep. In v0.1.101 it was an even blend of the two washed with haze and lightened for height, which at Red Rocks came out pale yellow behind green ground. Only the first stretch beyond the scene is hazed, to meet the scene's own edge; the height tint there is a third of the scene's. It is still not the land's real colour: heights say nothing of rock, forest or snow, so red rock is drawn as the climate's earth.
- **Cost.** At most two more draw calls (reported apart, as *land*, beside the scene's own 14), about 84,000 triangles, two 256 × 256 half-float textures. The scene's ground is now 128 × 128 cells instead of one. None of it is drawn from the street where no land stands above the horizon.
- **Checks.** `tests/terrain.test.mjs` (11 tests): the PNG decoder against every row filter; heights read back through invented tiles to the metre; each source failing in turn; a wrong source outvoted; sea floor against sea level; the feed's asking, keeping, replacing and backing off; relief nil where you stand and flat on foot; draping; anchors. `npm run test:terrain` (`scripts/terrain-check.mjs`) runs the page in a browser against an invented world answered by the script, eight ways: all three sources, each failure, a wrong first source, none, and switched off. It checks that the bundled start asks for nothing, that you stand at the height the world says (400 m), that ground 100 m east is lifted by what the world says (19.5 m), and that the street is flat again afterwards. The audit gained two checks: `land-heights` and `land-street-flat`.

Known limits. You do not walk up hills: the street is level, and the 320 to 900 m band on foot is a blend, not true. The drone looks about 39 degrees down, so it shows the land under it and not the horizon. Heights are 18.75 m samples of 10 to 30 m data: no kerbs, cuttings or embankments. A building on a steep slope stands proud of the ground on its downhill side. A bridge is lifted whole by the land under its middle, so on steep ground its ends may not meet the road. Ground, land cover and roads still have no depth among themselves, so a ridge in the scene does not hide a road behind it. Terrain Tiles include the sea floor, so heights below sea level are levelled to zero unless the whole grid is below it (a polder or a basin beside higher land is drawn at sea level from that source). Sources 2 and 3 are surface models and include buildings and trees. Open-Meteo's free API is for non-commercial use. From the far grid alone (the near one missing) the scene stays flat and only the horizon is drawn.

### The mobile audit (v0.1.91)

The audit above drives the desktop layout with the keyboard. A phone is a different app in the hand: a narrow layout, on-screen buttons, a thumb in the way, a slower chip. The mobile audit tests that.

**Run it:** open the app with `?audit=mobile`. On a wide screen it puts the app in a phone-sized frame, 390 by 844, so the phone layout is the one tested, and shows the report at full size when the frame has finished. On a phone it runs as it is. Three places (Mebane, Manhattan, the Arc de Triomphe), each visited upright (390 by 844) and then on its side (844 by 390): six visits, about five minutes. The frame is turned between visits. On a real phone the audit cannot turn it, so it tests the way the phone is held; run it twice.

**Everything is done by touch**: pointer events of type touch on the on-screen buttons and on the picture. The keyboard is never used.

**Four views, 45 checks** (`MOBILE_CHECKS` in `src/audit/scenarios.js`, probes in `src/audit/mobile.js`):

- **Layout on a phone.** Nothing scrolls sideways; every control is wholly on screen; no two controls overlap; every control takes a 44 px tap; no text under 11 px; the movement pad is in the lower half; at least 45% of the screen is picture and not panels (measured by what a finger would land on across a grid); a building card fits the screen.
- **Touch play.** A tap lands you; holding the forward button walks; **letting go stops you within half a second** (a stuck control is the worst fault a touch game can have); the turn button turns; a finger dragged across the picture turns the view and opens nothing; a tapped label opens its card; the drone button takes you up and back, and the forward button flies it.
- **Timing.** The place on screen within 20 s; movement within 150 ms of the touch; at least 30 frames a second walking; under 5% of frames over 50 ms; no frame over a quarter of a second; 30 frames a second in drone view. Frame times are the page's own animation frames, timed one to the next.
- **Stability.** Standing still: the picture's brightness does not vary from frame to frame (flicker), no label turns on or off, none moves, the street name does not change. Walking: no label blinks more than three times in six seconds, and brightness never jumps by more than 25 of 255 between samples (scenery popping in, or a flash). The browser's own layout-shift score stays under 0.1. No script errors.

As with the desktop audit, the report ends with enhancements the measurements point to (seven rules: larger taps, more picture, steadier labels, faded-in scenery, a lighter scene, a quicker touch, controls kept apart) and candidates it cannot measure yet (a thumb stick, dragging the map to fly the drone, a slow-phone floor, a haptic tick).

**In the app (v0.1.91):** an on-screen control's press used to depend on the browser granting pointer capture, and threw before the key was set when it was refused. A press now counts either way, and letting go is heard on pointer-up and pointer-cancel as well as on lost capture, so a control cannot be left held down.

**The first run (v0.1.91, 137 s) scored 86:** touch play 100, timing 100, layout 82, stability 67.

What was true, and is fixed in v0.1.92:
- **"Drone view" spilled out of its button over Recenter** on a phone. Seen in a screenshot of the frame; the audit missed it, because it compared the buttons' boxes and the text had left its box. The button shows an arrow at phone size, as its neighbours show icons, and the audit has a check for a label that does not fit.
- **Four controls took under a 44 px tap**: Use my location and Change place (36), Check with a shadow (32), the menu (43). All 44 now.
- **Text under 11 px**: the STREET caption (8), the "Crosses …" line (9), MANUAL on the compass (6), the compass point (10), Use my location (10), address lines on labels (10.5). All 11 now.
- **No building label found room at the Manhattan stop** on a phone: both were "no room on screen". Not fixed; the audit now checks it and proposes it.

What was the audit's fault:
- "A label blinks while you stand still" (Manhattan, Paris) and "a label moves" (all three) were the scene settling in the first seconds after landing. Watching the same spot by hand for seven seconds, nothing changed. It now waits for the scene to settle before the still test, and reports how long that took.
- The layout-shift score (0.33 to 0.65) counted every label that moved as you walked, which is what labels do. It is now taken only while standing still.
- Tap size counted the brand link and the map attribution as controls. It counts buttons.

Measured and passing: movement began 13 ms after the touch; letting go stopped you dead; 120 frames a second with no frame over 10 ms (this computer, not a phone); no flicker and no popping in the picture; a drag turned the view 22 degrees and opened nothing; the drone went up, flew 27 m and came back by touch.

**The second run (v0.1.92, 126 s) scored 89:** touch play 100, timing 100, stability 83 (from 67), layout 79. The drone button, the 44 px taps and the first batch of small text were confirmed fixed. Looking at the frame while it ran found more than the checks did, and v0.1.93 acts on both:

- **In drone view on a phone, three things lay across the movement pad**: the "Drone view" hint card, the "You are 176 m behind" line and the edge diamond. Seen in a screenshot; no check caught it, because those panels let touches through and the browser's hit test ignores them. They are now placed above the controls wherever a screen puts the controls, and a new check finds a panel lying across a control by geometry.
- **No building label on screen at two of three stops**, both "no room": a label could only slide up and down its own column, which on a phone is often full. It now tries half its width to either side.
- **More text under 11 px** (the setting line, the data line, the discovery chip, the position caption) and one more 36 px control (Performance). Raised.
- The audit's "a panel moved 8 px while standing still" at all three stops was its own doing: the app draws only when something changes, the street name eases into place over several frames, and the audit's picture samples were what produced those frames. It now samples while it waits for the scene to settle.

**The third run (v0.1.93, 130 s) scored 95:** touch play 100, timing 100, stability 96, layout 87. In drone view the pad was clear; a label found room at the Manhattan stop. It also caught a fault v0.1.93 itself introduced, and the frame showed three more:

- **A label blinked 26 times in six seconds while walking** (Manhattan). Letting a label step sideways (v0.1.93) let it hop between columns from frame to frame. It now tries the side it stood on last first, and a label that loses its place stays away for 1.2 s.
- **The label sat on top of the signpost**, and so did the "Discovered" chip. Labels now treat signpost blades as taken; the chip moves to the left column on a phone.
- **"Eye height · View radius" was cut off by the footer**, pushed down by the larger caption above it (v0.1.93). It is hidden on a phone.
- **A landmark tag in drone view ran off the left edge.** Tags are kept on screen, and stay above the distance line.
- A shrunken label's "i" took a 37 px tap; its invisible margin is larger on a phone. The last text under 11 px (the overview scale, the road status, the attribution, Performance) is raised.
- Audit fault: "a control's label does not fit" fired on that "i" because its tap margin inflates the button's scroll size. Fit is now measured from the text itself.

**The fourth run (v0.1.94, 130 s) scored 99, and the score was too kind.** One check failed (no label found room at the Manhattan stop). But a screenshot of the frame showed the coordinates cut in half by the footer, which no check saw: the third time a change to text size at the foot of the screen pushed the readout under the footer, and the third time it was found by eye. The cause was one assumption, that the footer is 36 px tall. v0.1.95 removes the assumption (the bottom panel rests on the footer's measured height) and adds the check that would have caught all three: the fixed blocks of the screen must not run into one another. On a phone a label may now sit up to 70 px further from its wall to find room.

A score of 99 with a visible fault on screen is the reminder that the checks measure what I thought to measure. Each run so far has needed eyes on the frame as well.

**Folds (v0.1.95).** On a phone the screen is the picture, and the panels were taking it. What you do not play with is folded away and opens on a tap:

- **The place block** shows the place's name, with search beside it as an icon and a ▾. Behind the ▾: the setting line, the data line, the full Change place button, Check with a shadow, and the discovery count.
- **The foot of the screen** shows "© OpenStreetMap" and an ⓘ. Behind the ⓘ: your coordinates, eye height and view radius, the road status line, the full credit, and Performance.
- **Use my location** is its dot, with its name kept for screen readers.
- **Never folded**: the movement pad, drone view, recenter, expand, the menu, the compass, the overview circle and the street name. The pad and view buttons are more transparent.

Desktop is unchanged. The audit holds the folds to their purpose with six layout checks: with everything folded at least 70% of the screen is uncovered (measured against every panel's outline, not only what takes a tap); no more than 14 controls show; pad, drone, recenter, menu and search are all present at 44 px; the street name stays; the map credit stays readable; and each fold is really folded, opens on a tap, and closes again.

**The fifth run (v0.1.95, 132 s), with the folds: 96.** Uncovered screen went from about 62% to 78 to 80% at all three stops; both folds were folded, opened and closed at each; every control you play with was present at 44 px; the street name and the map credit stayed; both labels found room at the Manhattan stop; the readout is clear of the footer. Touch, timing and stability stayed at 100. All eight failures were the audit misreading the new icon-only buttons (a name kept for screen readers counted as spilling text, text at size 0 counted as tiny, a label's "i" counted among the screen's controls), corrected in v0.1.96. In drone view the edge diamond's own distance caption is dropped, since the line below it says the same.

**Held sideways (v0.1.97).** A phone on its side is 844 by 390: too wide for the phone layout's rule (700 px and under), so it was given the desktop layout in 390 px of height. Looked at in a frame of that size, panels covered nearly all of the picture: the place block, the compass, a button, a hint, the pad and three wide buttons in a band across the middle, and a readout and footer below. It now has its own layout, with the phone's folds, 44 px taps and 11 px text, arranged like a game controller: the movement pad in the lower left corner, the view buttons in the lower right, the place and the overview in the top corners with the compass beside the overview, and the middle of the screen left to the picture. The audit visits every place both ways up, and has a check for the sideways arrangement: the pad within the left 30% of the screen, the view buttons within the right 30%, and at least 85% of the middle half uncovered.

**The first run both ways up (v0.1.97, six visits, 272 s) scored 95.** Upright: 100 at all three places, the first clean sheet. On its side: 89 to 91, with touch, timing and stability at 100 and four layout faults, fixed in v0.1.98:

- **The pad's six buttons were 42 px**, the desktop size. 44 now.
- **Only 64 to 67% of the screen was clear** (target 70): the NAVIGATOR wordmark, a footer strip the full width of the screen and a place block 40% wide. The wordmark is dropped (the mark stays), the credit sits in the middle of the lower edge between the two sets of controls with no strip behind it, and the place block is as wide as its contents.
- **In drone view the hint card and the "You are 168 m behind" line lay across the middle of the picture**, seen in a screenshot. They were placed above the controls, which upright is the foot of the screen and sideways is the middle. Sideways they now go low between the two corners, and a new check holds them out of the middle.
- "The middle is clear" read 84% against 85 at two places because it counted the street name and building labels, which belong to the scene. It now counts only the screen's own panels.

**The second run both ways up (v0.1.98, 286 s) scored 99.** Upright 100 at all three places again. On its side 98 at all three: the pad is 44 px, 78 to 79% of the screen is clear (from 64 to 67), the middle is 97 to 99% clear of panels. The one failure, at all three: in drone view the hint card still covered a quarter of the middle for its six seconds. v0.1.99 makes it a single slim line at the top edge on a sideways phone.

Limits. In the frame, timings are this computer's, not a phone's: run it on a real phone for real numbers. Touch here is synthetic: it cannot test a real finger's size, two fingers at once, the browser's own gestures (pull to refresh, the back swipe) or rotation. Flicker is judged from 49 points of the picture, so a flicker confined to one small area can be missed.

### The audit: a test platform for the whole experience (v0.1.86)

The unit tests check functions. Most of the faults found in use were not in any one function: forward snapping back after a standing turn, the drone's picture washing out, no fly-in at all. They only show when the real page is driven through a real place. The audit does that, and judges the result from four points of view: **playability**, **user experience**, **navigation aid** and **educational aid**.

**Run it:** open the app with `?audit=full` (six places, about ten minutes) or `?audit=quick` (two places). Leave the tab in front; it drives itself and ends on a report. Each place is its own page load. The report can be downloaded as JSON and is also at `window.navigatorAudit`.

**The places** differ on purpose: a small-town street (Mebane), a high-rise grid (Manhattan), nameless driveways (Ottawa), thinly mapped rural tropics (Rowena Village), a landmark on a roundabout (Paris), switchbacks (Lombard Street).

**What a visit does** (`src/audit/runner.js`), using only what a person can: keys, buttons, and what is on screen. Arrive and land; read the scene; walk forward; turn while standing and walk; look round for streets on offer and take one; open a building card; open the passport; search; fly the drone out and come back; inspect the controls. Two extra instruments: `navigatorDiagnostics()` for state the screen does not show, and `navigatorProbe.picture()`, which samples the 3D view straight after a frame is drawn and reports its contrast, so a blank or washed-out picture is caught.

**The 38 checks** (`src/audit/scenarios.js`) each belong to one view and carry a weight from 1 (polish) to 3 (the app fails its purpose without it). A view's score is the weighted share of its checks that passed, among those that ran. A check whose measurement could not be taken is reported as not measured, never as a failure.

**Beyond faults.** The report has two further sections. *Enhancements the measurements point to*: ten rules that propose an in-scope change where the evidence is there, naming the places it was seen (an unnamed street under you, no landmark to tag from the air, a card with under three facts, following a sidewalk in place of its street, a wait over ten seconds). *Worth weighing, not measurable yet*: eight candidate features (a destination to walk to, a trail, tap a street in drone view, "what am I looking at?", a passport quiz, the living sky, solid buildings, the drone with GPS), each with the check that would show it worked.

**The first run (v0.1.86, six places, 470 s) scored 75, and most of what it failed was the audit's own fault.** Recorded here because an instrument has to be checked before its readings are believed:

- It "landed" with a letter key, which the page ignores, so every visit walked and turned while still in the air: walking measured 0 m at all six places, and "the descent finds a clear path" failed at all six. Walking by hand on the same page moved 23 m. It now lands with a tap, as a person does.
- A probe that ran out of time was abandoned but kept running, pressing keys under the next probe. Abandoned probes now stop at their next wait.
- Having seen a street offered while turning, it could not always turn back to it. It now steps back until the same offer shows.

What it found that was true: the drone view named one street or none at four of six places and tagged no landmark at any, because the view looked 50 degrees down and held little ground (fixed in v0.1.87: 39 degrees, and tags are chosen among the places along each street that are actually in the picture); arriving by coordinates leaves the header as bare numbers (now an enhancement rule); the place took 34 to 39 s to appear at four places; the streets under you at Ottawa and Rowena Village have no name; five buttons are under 36 px.

**The second run (v0.1.87, 448 s) scored 86:** playability 93, experience 88, navigation 86, education 71. This is the first run whose readings can be believed, and v0.1.88 works on the markers it failed:

| Marker (weight) | Failed at | What v0.1.88 does |
|---|---|---|
| Header names the place (2) | all six: bare coordinates | Arriving by coordinates, the header names the street you land on, then adds the town or district from one reverse lookup (`localityAt`). |
| Standing turn is kept (3) | Ottawa, Paris: swung back | The road is followed only within 55 degrees of its direction (was 75). On a bend, a quarter turn from where you were looking could still be inside 75 degrees of the road. |
| On screen within 20 s (2) | three places, 33 to 38 s | A slow Overpass was given its full 35 s before the OSM API was tried. After 8 s both are asked and the first to finish is used (`world.worker.js`, `downloadLive`). |
| Street you stand on is named (2) | Ottawa, Rowena Village | A way with no name says what it is and what it lies off: "Service road off Lisgar Street" (`street-label.js`, `describeUnnamed`). The check accepts that; bare "Unnamed road" still fails. |
| Buttons take a 36 px tap (1) | all six | Use my location, Change place and the Performance toggle are 36 px high. The "i" on a building label already took taps 10 px beyond its edge, which the audit now measures. |
| Offered street can be taken (2) | Rowena Village, Paris | Audit fault: it looked for the same offer again. It now takes any street on offer. |

Not addressed: drone view names one street or none where few are in the picture (three places) and tags no landmark where none is within reach (four places); the overview circle showed no names at Paris and Rowena Village; no signpost at Rowena Village.

The report now compares each run with the last full run on the same browser: the change in each score, which checks now pass and which newly fail.

**The third run (v0.1.88, 367 s) scored 95:** playability 97, experience 100, navigation 93, education 91 (from 93, 88, 86, 71). Twelve checks failed, from 31. The header named the place at five of six; the place was on screen in 2 to 11 s at every stop (33 to 38 s at three stops the run before; some of that is the map servers having a better day); every button took a 36 px tap. What it still failed, and what v0.1.89 does:

- **No names in the overview circle at the Arc de Triomphe.** A real bug: the circle laid names along the road cache's two-point pieces, and on a roundabout no piece is long enough. It now uses whole streets.
- **Header still bare numbers at Rowena Village.** No named street to land on, and the lookup's answer was under a key the app did not read. More keys are read.
- **"Street named" failed at Ottawa though the screen said "Lisgar Street".** The check's fault: it accepts a name on screen now.
- Still failing, not addressed: a standing turn on the Paris roundabout swings back; Rowena Village has no named road for the pill, the signposts or the drone to show; no landmark within the drone's reach at four places.

**Where you are, from the drone (v0.1.89).** Your spot is a pulsing diamond. When it is out of the picture the diamond waits at the edge on your side with an arrow and your distance. A line under the picture always reads, for example, "You are 240 m behind left", with an arrow, measured from the middle of the view. The audit checks that line.

**The fourth run (v0.1.89, 353 s) scored 96:** playability 97, experience 100, navigation 93, education 94. Eleven checks failed. The one weight-3 failure, three runs old, was a standing turn at the Arc de Triomphe swinging back, and it is now found and fixed (v0.1.90): replaying the app's own road-following on the mapped geometry showed that, turned to face the middle of the Place, you stand on the last 3 m of Avenue Carnot, which runs that way. It was taken up, ended at once, and the ring it joins swung you 74 degrees back. A road is now taken up only if, four metres on, it has not turned you more than 70 degrees from where you face (`road-follow.js`, `peek`, `swing`). The test uses the mapped coordinates and fails on the old code.

Also in v0.1.90: at the edge of the drone's picture the diamond sat under the distance line; it now stops above it.

Limits. It judges what can be measured: it cannot tell whether a label is true, a landmark looks right, or the walk feels good; those still need eyes. It needs the network and the tab in front (browsers slow timers in background tabs). The places are fixed points, so a score is comparable between versions, not a grade of the whole world. Timings include the map servers' own speed.

### Drone view (v0.1.84)

An aid to finding your way and to seeing how a place is laid out: a second viewpoint above where you are (`drone.js`; camera, button and tags in `main.js`).

- **It is not you.** The drone is a point the camera looks at. Flying it never changes your position; leaving puts you back in first person exactly where you stood, facing as you were. A "You are here" marker stays on your spot.
- **Level flight, 15 mph.** 6.7 m/s forward, back or sideways, turning at the ground's rate. No climbing or diving: the height is set for you, 130 m or 40 m above the general skyline nearby (the height 85% of buildings stand under), to 260 m, eased as the skyline changes. The view looks about 39 degrees down (50 until v0.1.86).
- **It speeds up when you hold forward (v0.1.100).** For the first three seconds it flies at 15 mph. Keep holding and over the next five it gathers speed smoothly to 30 mph, twice its starting speed, and stays there. Letting go, flying backward or flying only sideways returns it to 15 mph; turning while flying forward does not. Both audits check it: the starting speed, the top speed, and by touch that it is back at its starting speed after letting go.
- **It flies round what is taller.** A lone tower does not lift the drone over itself. Any building that reaches within 15 m of the drone's height is an obstacle: the camera keeps 14 m from its outline, and where it is blocked it slides along the outline, keeping to the side it first took, until it is past (`avoid`, `droneFly`).
- **Going up.** Pressing the button climbs straight up from your own eyes in 2.4 s to look ahead from above your spot. If a building is in the way of the climb (you are inside one, or against a wall) the climb leans just clear of it. Straight after the climb you are below the picture, so the marker waits at the edge on your side ("You are this way").
- **Coming back.** Leaving holds above your spot, facing as the drone did, until the buildings around you are loaded again, then makes the same building-checked descent as an arrival in 2.6 s, landing you where you stood. With reduced motion both are a cut.
- **Street names on the streets.** Each named street within 320 m of the point looked at is tagged along its own line, turned to read left to right, bigger roads first, repeated every 170 m on a long street (three at most), 22 tags at most. Overlapping tags give way.
- **Landmarks.** Up to eight landmarks (public venues and notable sights, the same test the street-level pins use) and up to four other named buildings, each tagged above its roof. Addresses and food places are left out.
- The scene streams around the drone, with tall roofs drawn (v0.1.81), and returns to you on leaving. First-person overlays are hidden while it is up.

v0.1.85, from the first live check (Ottawa and midtown Manhattan). The climb, level flight at 6.6 m/s, the unmoved position, the tags, sliding round a tower and the 2.6 s return all worked. Four faults, fixed:

- **The picture washed out to flat beige as the drone left you.** Haze and the draw radius were measured from where you stand, not from where the drone looks, so 300 m away nothing was left. They are now centred on the point the drone looks at (`renderer.js`, `setFocus`).
- **Shops were tagged as landmarks** ("Universal Jewelers"). The "other named buildings" now take only a building's own name, not one borrowed from a shop or office mapped inside it.
- **The "Drone view" card stayed on the picture.** It now fades after six seconds.
- **Tags ran under the panels.** They keep clear of the place block, compass, overview circle and controls.

Limits: manual mode only (with GPS on the button explains); the drone stops at the edge of the loaded 800 m square and does not offer the next one; tags are text over the picture, so a tower can stand in front of the street a tag names; the landmark list covers 220 m around the drone, the reach of the building labels.

### Open structures, and default heights that fit the footprint (v0.1.82)

Found at Rowena Village, Cebu: an open-air stage ("Rowena Stage", mapped as `building=yes` + `amenity=arts_centre`, 239 m², its name on a point inside it) was drawn as a glazed two-storey block, and beside it a 66 m² `building=school` as a 12 m brick block. Two general causes, fixed generally:

**Open structures were drawn as closed blocks.** Anything mapped as a roof was extruded as solid walls. Now (`structures.js`, shapes `canopy` and `stage`):

- `building=roof`, `building=carport` and `amenity=shelter` are a roof on posts: carports, filling-station canopies, covered courts, bus shelters, market roofs. You can see through and under them.
- A stage is the same with a 0.9 m floor and its two ends walled. It is recognised by name: a name ending in "Stage" (or containing bandshell, amphitheatre, entablado) on a plain building, or "covered court", "waiting shed", "carport" for a canopy. The name can be the building's own or that of a point mapped inside it (`landmarks.js`, `shapeFromPlaces`), small footprints without a shopfront only.

**Typed buildings ignored their own size.** Only untyped and house-type buildings were sized from their footprint; a school, office or shop with no stated height took its type's default however small it was. Now a default height (never a stated one) is at most 1.2 times the side of a square of the building's area, and where local houses are single-storey a small building of any type is one storey up to 150 m² and two up to 400 m² (`world.js`, `height`). Towers, churches, mosques, temples and other types that are tall by nature are exempt.

v0.1.83: the live check of v0.1.82 found Rowena Stage still a block. Its name is on a point tagged `amenity=stage`, which is neither a landmark nor a food place, so it reached the building's label by another route (`poi`) that `shapeFromPlaces` did not read. It reads both now; a building with several named points inside is left alone.

Limits. Which side of a stage the audience sits on is not in the data, so both long sides are open. Still drawn as ordinary blocks, because nothing tells the renderer otherwise yet: theatres and cinemas, stadiums and grandstands, sports halls, greenhouses, train stations, hospitals, hotels, malls, multi-storey car parks, market halls not mapped as roofs, ruins, and Hindu and Jain temples.

### Roofs for the view from above (v0.1.81)

From the street, a flat roof higher than about 26 m can never be seen, so it was never built; that saves vertices where they are scarcest, among tall buildings. The arrival looks down from 150 m and more, and those buildings showed as open boxes. While you arrive (from the area's load until you land), buildings are now built with those roofs, near geometry and distant silhouettes alike (`world.js`, `aerial`; `chunks.js` rebuilds its cached chunks when the flag changes). The first rebuild after landing, once you have moved 12 m, drops them again, so the street view's budget is as before.

Limits: during the arrival in a dense high-rise district the extra roof triangles count against the same 90,000-vertex budget, so a few more distant blocks may step down to silhouettes for those seconds. With reduced motion or GPS on there is no arrival and no extra roofs.

### Turn, then walk: forward goes the way you turned (v0.1.80)

The fault behind "I cannot go down this street": road following remembers your place on the road between steps (v0.1.69), and nothing dropped that memory when you turned **while standing still**, because no step is taken then. So you stopped at a side street, turned to look down it, pressed forward, and were swung back onto the road you came along. Found at a driveway and parking aisle off Lisgar Street, Ottawa, and reproduced there in the browser. It affected every junction, and is very likely why turning toward a street "still didn't work" after v0.1.78.

Two changes (`road-follow.js`):

- The remembered place is dropped when the view is more than 2 degrees from where following left it. Forward then starts from where you are looking.
- When you have turned away from the road you stand on, a road whose centre line is within 10 m and runs within 30 degrees of your view is taken as the one you mean, even if you are not yet on its surface; you slide across onto it. This is what lets you stop a few metres short of a side street, face down it, and walk.

Unchanged: with no turn you carry straight on past side streets; facing across a road with nothing that way still asks before you leave it.

### Picking a street (v0.1.79)

Turning toward a side street and walking forward (v0.1.78) still failed in use. Steering is a poor way to say "that one", so the street is now chosen by pointing at it (`road-follow.js`, `streetNamed`, `streetTowards`):

- **Tap a name on a signpost.** You are carried to that street beside the sign and turned to face down it, toward the side the sign stands on. Forward then follows it.
- **Turn toward a street.** When the view is turned 15 degrees or more off your own road and another street lies within 70 m along it, a button appears on that street: **Go down W 43rd St**, or for a street with no name **Go down this unnamed path?** (or road, service road, track). Press it to go; ignore it and nothing happens. This is the only way a nameless way can be chosen, since it has no sign.

What counts as "another street": not the one you are on (by name), and not a way running within 25 degrees of it, so the sidewalk beside your own road is never offered. Where a nameless path lies in front of a named street along the view (a sidewalk in front of the street it belongs to), the named street within 12 m behind it is offered instead. Off every road, the first road in view is offered, which is also a quick way back.

The trip is a glide of 0.6 to 2.6 seconds (instant with reduced motion); any movement key stops it. It works in manual mode only: with GPS on, your position is the receiver's.

Limits: the glide is a straight line and does not avoid buildings; "in view" is measured along the centre of the view on the map, not by what is actually visible, so a street behind a building can be offered; a signpost carries two names, and where their blades overlap on screen the nearer blade to the tap wins. `navigatorDiagnostics().pick` reports the offer and the blade positions.

### Turning at a junction (v0.1.78)

While you walk a road, a tap on Left or Right means "take the next left / right". The request is remembered for 80 m or 30 seconds, whichever ends first, and the next junction with a road on that side is taken: you are carried round the corner and the view swings into the new street (`road-follow.js`, `branch`). If the next junction has no road on that side you carry straight on and the request stays live until it runs out.

Before this, a tap only nudged the view; the road pulled it straight again and carried you through the junction. Turning needed the key held through most of a quarter turn, and by then the junction was usually behind you.

Looking works too. Turn the view 18 degrees or more toward a side street that is within 60 m ahead, with a key or by dragging, and walking forward takes that street. With no side street in sight on that side (looking at a building in the middle of a block), the road carries on as before.

Holding a turn key still steers by hand exactly as before. Once you have turned more than 40 degrees yourself, nothing is remembered, so a hand turn is never followed by a second, unasked one. Dragging the view never requests a turn.

Limits: a junction is a point where another road's centre line meets the one you are on, which is how OpenStreetMap draws them; two roads that cross without sharing a point (a bridge over a street) are rightly not a junction. Where several roads leave on the same side, the one nearest a square turn is taken. There is no on-screen sign that a turn is pending; `navigatorDiagnostics().follow.intent` shows it.

### Arrivals, footsteps and a passport (v0.1.71)

Three small pleasures, none of which adds a control (`delight.js`):

- **Arrival.** Going somewhere new used to cut straight to the street. Now the view starts 190 m up and 60 m behind the landing spot, looking down at it, and over 2.6 s comes down and round to standing in the street, facing the way you will walk. Any key works during it. Not in GPS mode.
- **Footsteps.** While you move, the eye rises and falls by two centimetres a step, eased in and out, with the cadence capped at 2.2 steps a second so a run does not rattle.
- **Passport.** The first time you open the card of a named place, it is stamped: "Stamped", the place and the date, a little crooked, thumped on. Later visits show "In your passport" with the first date. The Field Guide has a Passport button listing the stamps, each with "Go back". Stamps are kept in this browser's local storage only, at most 400, and hold the place's name, the area's name, the date and a position rounded to about 10 m.

All three are off, or still, when the device asks for reduced motion (the stamp still appears, without the thump).

Browser check of v0.1.71, stepping the arrival frame by frame with the clock held: it ran, and the stamp worked (stamped once, "In your passport" the second time). The fly-in itself was not clear. It opened looking straight down from 190 m, which is a flat plan of grey roofs with no horizon; its ease barely moved for the first third (0.8 m of descent in the first tenth); and the street pill, labels and the "Exploring…" notice floated across the middle of the aerial view, pointing at nothing. v0.1.72:

- it opens as an aerial view, 150 m up and 150 m back, about 45° down, so the neighbourhood is in perspective, and turned 32° to one side; it comes round and down in one sweep with a sine ease (moving from the first frame), the height falling faster than the distance closes so the last moments run along the street;
- the street pill, building labels and notices are hidden while it runs and fade back in on landing;
- 3.0 s instead of 2.6 s;
- a stamp no longer prints coordinates as its place when you arrived by coordinates.

Browser check of v0.1.72 at Magellan's Cross, held at five frames. The opening is right: the plaza, its trees, the street grid and the buildings in perspective, with nothing floating over them. The ending was not: at 60 % a roof filled the lower half of the picture, and at 82 % the camera was inside a building. The approach came from "behind you", and you face the place you asked for, usually across the street, so behind you is the building opposite. v0.1.73:

- **The approach follows the road you land on** (in whichever direction is nearer your heading): the street is the open air between buildings, so the low part of the flight runs down it. The view turns evenly to face the way you will walk as it lands. With no road under you it uses the side-on swing.
- **A title card rides with the flight**: the place name, then what the area already knows about itself (setting, climate, house style), for example "CITY · TROPICAL MONSOON · HOUSES: PAINTED BLOCK AND SHEET ROOF". It fades with the landing.

Browser check of v0.1.73 in Cebu, held at 0, 62 and 84 %: the aerial opening with its title card, then low over the plaza's trees along the road, then street level. No building was crossed there. Two requirements followed, and v0.1.74 meets them by construction, not by that one clean example:

- **A survey before landing.** The arrival now holds in the air, circling the landing spot at 9° a second (a full circle in 40 s) at the aerial distance, looking at the spot. Any key or a tap lands; left alone it lands after 14 s. The card says so. The survey height is 150 m, or 40 m above the tallest building within 220 m, whichever is higher.
- **The flight never passes through a building.** The page holds the outline and height of every building within 220 m of you. When you land, candidate ways down are tried in order of how good they look (along the road, nearer your heading first; then every 30° round; then the same coming in steeper; last, straight down onto the road you stand on) and the first whose whole path is clear is flown. "Clear" means every point of the path, checked every metre, is at least 2.5 m outside every outline or 2.5 m above its roof. The test flies 300 random towns of forty buildings up to 84 m tall, plus a street canyon, a street blocked by a tower and a walled courtyard, and re-checks each chosen path independently. If nothing at all is clear, the flight is skipped and the view cuts to the street.
- The fly-in now waits for the new area's building outlines before it starts (it used to start on the old area's), and the card shows the street you land on when you arrived by bare coordinates.

Browser check of v0.1.74 in midtown Manhattan: no fly-in at all. The page set a "fly in when the outlines arrive" flag *below* the line that checked it, in the same message, so the arrival that set it never started it; it would then have fired at the next map update, some metres into your walk. v0.1.75 starts the fly-in in the arriving message when that message carries the outlines, otherwise at the next message that does, and drops the pending flight the moment you press a movement key.

v0.1.76, two changes to the landing. **You land parallel to the road**, looking down the street, in whichever of its two directions is nearer the place you asked for (so the place is ahead of you to one side). Since v0.1.59 you landed facing the place itself, which on a street means facing a wall across it; the descent already came down the road, so the flight and the landing now agree and there is no last-moment turn. **The descent takes 4.4 s**, up from 3.0 s. The survey before it is unchanged.

Browser check of v0.1.76 on 6th Avenue, Manhattan. The survey ran, 220 m up (40 m over a 180 m tower), and the landing looked down the avenue. But the flight did not come down the avenue: it chose a way in from the side, and one held frame near the end was a flat grey screen, a wall filling the view or the inside of one. I could not tell which, and that is the point: the check was running on the wrong outlines. It used the label system's occluders, which simplify every outline to at most twelve points; fine for hiding a label, metres out round a large block. So the claim above ("checked against every building") was not true to the buildings as drawn. v0.1.77 sends the page the exact outline of every building and building part within 260 m, with nothing left out for being low, and the flight is planned on those. The card's second line (setting, climate, houses) was empty there; it now fills in as soon as the area knows them.

Limits: buildings beyond 260 m are not in the check (the path stays within 150 m), and trees and bridges are not obstacles.

Still a wait before it: the flight cannot start until the new area's map has arrived, which took 35 s for Cebu in this check, with the old place on screen. The living sky (light by local time of day) is separate work.

### Following the road as a curve (v0.1.68)

Road following (v0.1.62) steered your heading toward the nearest road segment at up to 50° a second, and still moved you along the camera. That lags on any real curve: on a tight bend, a roundabout, or a mapped corner sharper than its 55° limit, the heading could not keep up and you walked off the outside of the bend into the "Go off road?" dialog.

Now forward moves you along the road itself. The centre line is treated as a curve measured by distance: each step advances you by the distance you would have walked, along the line, across its vertices, round a closed loop, and through the join onto the next road. Three things ride on that position:

- **Sideways offset** decays toward the centre line (time constant 0.6 s) and is carried round the bend with you.
- **Heading** turns toward a point 6 m further along the curve, so the view sweeps into a bend before you reach it.
- **The next road.** At the end of a way you continue onto whichever road leaves that point with the smallest turn (up to 120°, same name preferred), which is how a street mapped in pieces, or an approach meeting a roundabout, is followed. At a dead end you stop.

Because position comes from the curve, speed and sharpness do not matter: the tests walk and run (2.5 and 10 m/s) round roundabouts of 6 and 12 m radius for more than a lap and a half, a right angle, a hairpin, an S-bend and a zigzag, and never leave the road surface.

Leaving is still yours to choose: holding a turn key or dragging the view suspends following, and so does facing more than 75° across the road; then forward goes where you look, and the edge asks. The road you are on keeps you while you face along it, so a side street leaving at a shallow angle does not capture you; to take it, turn toward it.

Browser check of v0.1.68: half-way round Place Charles de Gaulle in Paris (212 m, heading swinging from 173° to 359°) without leaving the road or being asked. Lombard Street's crooked block in San Francisco failed: you stood still, shuffling, with the heading swinging 25° either way. Cause: your place on the curve and your direction of travel were re-derived from the heading on every step; at each switchback the road reverses by about 150°, the heading lags by more than 90°, and the direction flipped back and forth. v0.1.69 remembers the place on the curve (road, segment, distance along it, direction) from step to step. You stay on that curve in that direction until you steer: a turn key, a drag, or any movement that is not plain forward releases it, and forward then picks the road up again the way you now face. The switchback case is a test (eight 150° reversals with legs closer together than the road is wide), and it fails on v0.1.68.

Browser check of v0.1.69: Lombard Street still left you standing still at one spot. Replaying the walk on the same OpenStreetMap ways outside the app followed the whole crooked block at every speed tried, so the curve logic is sound on whole ways; the app, though, follows the roads the page holds, which can come from the tile-by-tile road cache and need not be whole ways. The stuck spot was the foot of Montclair Terrace, a side street ending on Lombard. **The exact cause there is not confirmed**; what is certain is that a road which appeared to end left you standing with the key held down, and there were two ways a road could wrongly appear to end. v0.1.70 fixes all three:

- a road's continuation was looked for only at the other road's *vertices*; it is now found anywhere along the other road's centre line (within 1.5 m, or its half width);
- pieces of the same named street whose cut ends do not meet (roads loaded by map tile) are bridged, up to 30 m, when the next piece lies ahead;
- at a true dead end, following lets go: forward walks on as you look, and the edge asks.

The diagnostics now report which road, segment and direction you are following, so the next browser check can see what happens at that spot.

Not handled: which way round a roundabout (you take the smaller turn, not the legal direction).

### Landing on a named street (v0.1.67)

Going anywhere (a search, a link, a landmark) puts you on a road near the place. The rule preferred named streets only by 15 m, so in a dense block the nearest unnamed lane won: in Setagaya, Tokyo, you began wedged in a 6 m lane with a wall on each side. Now the nearest named street within 250 m always wins (footpaths and motorways excluded; a service road counts as 12 m further), and you still face the place you asked for when it is within 150 m. If you are already standing on a named street you stay where you are.

The cost: where streets are mostly unnamed on the map, as in much of Japan, you can start up to 250 m from the place, on the nearest named road, and beyond 150 m you face along that road, not at the place. With no named street within 250 m, the nearest road of any kind is used, as before.

### Location decides the house style, to a degree (v0.1.66)

v0.1.65 gave tropical homes their own look with one switch. That switch is now a small table, `home-style.js`, chosen from the square's climate (the bundled Köppen map) and, coarsely, its part of the world:

| Look | Where | Walls | Roofs | Defaults |
|---|---|---|---|---|
| 0 | North America, Oceania, anywhere else | clapboard, light colours | shingles | as before |
| 1 | tropical climates | painted block, pastels | corrugated sheet | one storey |
| 2 | deserts and steppe | earth and render | flat | one storey |
| 3 | Mediterranean climates; Latin America outside the tropics and deserts | white and ochre render | clay tile | |
| 4 | temperate Europe | brick and render | slate and tile | |
| 5 | East Asia | pale render | dark glazed tile | |
| 6 | subarctic and polar climates; Europe north of 58° | painted timber (red, yellow, white, blue) | dark sheet | |

Climate is tested first, then region, so Phoenix is look 2, Seville 3, London 4, Tokyo 5, Stockholm 6, Cebu 1 and Mebane 0 (these and a dozen more are in `tests/home-style.test.mjs`).

"To a degree" is the honest size of it: the regions are three boxes on the map, a look covers a whole square, and it tells a Philippine village from a Swedish one, not one street from the next. It changes colour and surface, not form: no stilts, verandas, thatch or courtyard plans. Stated materials, heights and roofs still win. New in this version besides the looks: desert and steppe houses default to one storey, as tropical ones did.

### Houses that are houses, and tropical ones that look it (v0.1.65)

Rowena Village, Cebu, was a row of four-storey apartment blocks. What the map has: 71 buildings, 20 of them `building=residential`, 50 to 245 m² (median 79 m²), none with storeys or a height. `residential` was read as "flats", at a default 12 m, scaled up to 15.6 m.

- **Type.** `building=residential` says someone lives there, not that it is a block of flats. With a footprint of 250 m² or less and no storeys or height stated it is a house. This applies everywhere, not only in the Philippines; a larger one, or one with `building:levels`, is still flats.
- **Height.** A house-sized residential building defaults to 6.5 m, not 12 m. In a tropical climate (from the bundled Köppen map) an ordinary house is one storey: 3.4 m up to 150 m², 6.2 m above; this also applies to untyped homes and to `house`, `detached`, `bungalow` there. Stated heights and storeys always win.
- **Look.** In a tropical square, homes have painted block walls (cement grey, white, pastels) with no clapboard lines, under corrugated sheet roofs in bare zinc, rust, red oxide, green or blue. This is one switch for the whole square, from its climate.

These are regional defaults, not surveys: a nipa or bamboo house, a two-storey concrete one and a bungalow all get the same treatment, and a tropical city's houses do too. The 47 `building=yes` there are handled by the existing rules and were not re-examined.

### Arrow keys walk (v0.1.64)

The up and down arrow keys tilted the view, so on a road "up" did not go forward; only W and S walked, although the on-screen hint says "Use the arrows or W A S D". Now Up and W go forward (down the road, with the road following of v0.1.62), Down and S go back, Left and Right turn. Tilting the view is a drag, or Page Up and Page Down.

### Staying on the road (v0.1.62)

It was hard to stay on a road: "forward" meant "along the camera heading", so any bend or a few degrees of error walked you off the carriageway. In manual mode (GPS off), while you are on a road:

- **Forward follows the road.** Holding forward steers you along the road (up to 50° a second, while you face within 55° of its direction) and eases you toward the centre line, so it carries you round bends. Holding a turn key or dragging the view suspends the steering, so you can still turn onto a cross street; where two roads cross you follow the one you face along.
- **Leaving the road asks first.** A step that would take you off every road surface (half a metre past the edge) is not taken. A dialog asks "Go off road?". *Yes*: you walk freely until you step back onto any road, then following resumes. *No* (the default, also Escape): you are put back on the centre line, facing along the road.
- A start that is not on a road (a park, a square) is free from the start.

Footpaths count as roads. Sideways and backward movement do not steer, but the edge rule applies to them too. Nothing changes in GPS mode. `road-follow.js` is pure and tested on a street with a 45° bend and a crossing.

Browser check of v0.1.62: following, steering back from a 24° skew, the dialog at the kerb and "No" all worked. "Yes" did not: the page reset the off-road state every time road data was re-sent, which happens as you move, so the next step asked again and you could never leave. v0.1.63 removes that reset; stepping onto a road is the only thing that ends off-road walking.

### Landmarks mapped in 3D keep their parts, in stone (v0.1.61)

Browser check of v0.1.60. The Washington Monument (`man_made=obelisk`, 169 m) is a tapering masonry shaft on a low base. The Arc de Triomphe was a cluster of glazed office blocks: it is mapped as `building=triumphal_arch` with sixteen `building:part` ways, and a building with parts is drawn from its parts, which took the outline's style, a neutral kind with windows. The type massing never applied.

The parts are the truer shape (they include the real opening, as parts that start 18 m up), so they are kept. What changes is the surface: a building with a landmark type carries a wall surface (plain masonry; church stone for churches; white for lighthouses; timber for pagodas), used wherever it is drawn as plain extrusions: its 3D parts, a footprint the massing does not suit, and the far silhouettes. Sheds, barns and tanks are unchanged.

**Six named landmarks, by what their map data says.** None is special-cased; each fix is a rule about the data.

| Landmark | What OpenStreetMap has | What was wrong | Rule now |
|---|---|---|---|
| Louvre pyramid | `height=21.65`, `roof:height=21.65`, pyramidal, glass | roof capped at 60 % of the height: a pyramid on a windowed block | a stated roof height is used whole; a building that is all roof is a pyramid from the ground, in its roof material (glass) |
| Pyramids of Giza | `height=138.8`, `roof:height=138`, pyramidal, `roof:material=brick` | the same, 55 m of office wall under a pyramid | the same rule; masonry |
| Eiffel Tower | 27 `building:part`s, `building:material=steel`, no outline building | parts drawn as glazed blocks | a part is drawn in its stated material; steel is a new ironwork surface (dark, cross-braced) |
| Lincoln Memorial | 53 parts, 38 of them `building:part=column`, marble | glazed blocks | marble parts are plain masonry: the colonnade is the mapped columns |
| US Capitol | 31 parts, marble and glass, two `roof:shape=dome` | domes drawn as pyramids, glazed parts | `roof:shape=dome` is a real dome (copper roofs pale green); parts in their materials |
| Arc de Triomphe | outline `triumphal_arch` plus 16 parts | glazed blocks | parts take the outline's landmark surface (above) |

Not done: `roof:shape=skillion` (the Eiffel Tower's twelve sloping leg sections are drawn as flat-topped steps), part colours (`building:colour`), and parts tagged `wall=no`.

Seen but not changed: landmarks fade out with everything else past about 200 m, so a 169 m obelisk is invisible from 214 m.

### The other landmark types, done like the pavilion (v0.1.60)

The fault found on Magellan's Cross applied to the rest: obelisks, towers, domes and forts all used the church's stone surface, on which the shader draws a lancet window every 4 m. They are plain masonry now, and each type has what makes it recognisable:

| Type | From | Drawn as |
|---|---|---|
| obelisk | `man_made=obelisk`, Wikidata obelisk or cenotaph, name | low base, one shaft tapering all the way, pyramidion |
| statue | `memorial=statue`, Wikidata statue, name | stepped masonry plinth, metal figure with a head |
| lighthouse (new) | `man_made=lighthouse`, Wikidata lighthouse, "lighthouse", "faro", "phare" | round white tower narrowing upward, gallery, glazed lantern, small dome |
| tower | bell, clock and watch towers, minarets | masonry shaft, open arched belfry (near), slate spire |
| arch (new) | `building=triumphal_arch`, city gates, gatehouses | block pierced by an arch in each wide face, solid attic above |
| fort | castles, forts | masonry walls with battlements (near, at most about forty merlons), taller corner turrets |
| dome | planetariums, observatories, mausoleums, stupas | masonry drum, dome |

Lighthouses were towers and triumphal arches were forts before. Churches keep their stone and lancets. All are still types, not likenesses: the Arc de Triomphe gets an arch monument of its footprint and height, not its sculpture.

Checked by rendering all seven with the app's own shader outside the app. Not yet seen in the app.

### Browser review fixes (v0.1.59)

Four faults seen in the live check of v0.1.58:

1. **A measured house had one stretched storey and a flat roof.** 104 West Graham Street measured 5.2 m, drawn as a single 5.2 m storey with tall windows. A house's measured height includes its roof, so its walls now stop a roof's height lower, at 2.6 to 3.1 m per storey (a 5.2 m bungalow: 3.1 m walls, one storey; 7.7 m: 6.2 m, two). And L- or T-shaped homes were flat-roofed because only convex outlines were hipped; now any home outline (up to 12 points, 340 m²) with a point inside that sees every wall is hipped to that point. U and courtyard shapes stay flat.
2. **House numbers arrived 20 to 30 s after the scene.** The address-register request waited behind two optional map requests. It now runs on its own track as soon as the square is parsed.
3. **Height tiles downloaded for nothing.** Central Cebu cost four tiles (1.9 MB) and yielded no height. The tile under the middle of the square is read first; if it has no height beyond what OpenStreetMap states, the rest are skipped (Cebu: one tile, 348 KiB). Mebane, Manhattan and Paris are unaffected.
4. **A search landed you on the road facing along it.** The start on the road now faces the place you searched for when it is 4 to 150 m away.

Not fixed here: "Street not identified" at one spot on West Graham Street, and the overview circle omitting the street you are on at Elizabeth Lane.

### Measured heights, and houses that are houses (v0.1.58)

104 West Graham Street in Mebane, a house, was drawn as a three-storey glazed block. What the map has there, measured: all 317 buildings in the square are `building=yes`; none has `building:levels`, `height` or a land-use polygon. So type and storeys were defaults. The one rule that could call it a home stopped at 250 m²; it is 269 m².

**A source that has the answer.** Overture Maps republishes OpenStreetMap's outlines joined with a roof height estimated from aerial imagery (and a floor count where someone recorded one), keyed by the OSM way id, so a building is matched exactly, not by position. For this square: one tile, 109 KiB, about 350 ms; 251 of 317 buildings (79 %) have a height; the median is 4.4 m and the tallest 9.4 m, against the 10 m default.

**What is done with it** (`measured.js`, applied in the worker before anything is drawn; a height or type OpenStreetMap states always wins):

| Evidence | Result | Mebane square |
|---|---|---|
| Measured height | replaces the default; storeys follow from it (a house's height includes its roof) | 251 |
| Untyped, ≤ 300 m², ≤ 9 m, free-standing, in a square of mostly small footprints | a house | 199 |
| Untyped, < 50 m², ≤ 4.5 m | a shed or garage | 3 |
| No measurement, but small, free-standing, and at least two thirds of its six nearest measured neighbours are houses | a house at their median height | 28 (104 West Graham Street is one: 5.2 m, one storey) |
| None of the above | unchanged | 64, mostly over 300 m² |

"Free-standing" is measured outline to outline: on a slanted street the bounding boxes of two separate houses overlap, which at first hid half the houses from the rule. Sheds do not count as neighbours.

**Limits.** The heights are estimates from imagery, not surveys. Coverage varies: checked the same way, central Paris had 1 height for 112 buildings, Tokyo 0 for 28, midtown Manhattan 26 for 106; none of those squares is mostly small footprints, so nothing there is reclassified. The request is capped at 3 s and the scene loads without it on failure. Building type itself is not in this source beyond what OpenStreetMap already says; "house" here is an inference; the building card does not yet say so.

### Pavilions that look like pavilions (v0.1.57)

Browser check of v0.1.55 at Magellan's Cross: the pavilion shape was applied, but it still read as an odd block. Cause: its walls used the church's stone surface, and the shader draws a tall lancet window on that surface every 4 m, so each face carried a dark slit; the roof used the dark temple tile. The real building (octagonal, coral stone, large arched doorways, red-tiled roof, per Wikipedia and visitor descriptions) has none of that.

Now a masonry pavilion has: a plain coursed-masonry surface with no windows (new surface 41); a clay-tile roof (new surface 42); and, near, a real open arch in every face with wall thickness, a floor and a ceiling, so you see through it. A place named for a cross (cross, cruz, croix, kreuz, krus) has a timber cross on a stone base inside. Far away the walls are plain to stay within the vertex budget. The footprint is still OpenStreetMap's octagon, which is the building's true plan.

Checked before the PR by rendering the generated mesh with the app's own fragment shader in headless Chromium, not in the app itself.

### Loose address search (v0.1.56)

Searching `104 Elizabeth LN Mebane, NC 27302` found nothing, and `104 Elizabeth Ln` listed five houses in other states. Cause, measured against the live services: Nominatim has that street, but files it under Haw River (its administrative town, not the postal one) and has no house numbers on it. The house itself is in the National Address Database, which the app already reads through Overture.

So when an address is not found as typed, the search (on submit only, requests a second apart):

1. looks up the place part alone ("Mebane, NC 27302"); with no place typed, uses the area on screen, rounded to 0.1° and never in GPS mode;
2. searches the street within 0.35° of that point;
3. reads the house number on that street from the address register, and lists it first ("104 Elizabeth Lane · Mebane, North Carolina 27302 · from the address register"). If the register has no such number, the street is offered and says the number is not on the map.

Also in this version: the Wikidata landmark lookup of v0.1.55 ran only when the square came from Overpass, so it was skipped whenever the OSM API served it (as it did in the Cebu check); it now runs for both. A house in the results is named by its address ("104 Elizabeth Lane"), not by its bare number.

Limits: spelling mistakes in the street name are not corrected (Nominatim does not, and nothing else here knows this street); the register step only helps where Overture has a register.

### Landmarks as what they are, and a readable overview (v0.1.55)

**Landmarks.** Magellan's Cross in Cebu was drawn as a block with office windows: its OSM outline is tagged only `building=yes`, so it got the default treatment. The app cannot look at photographs, so the fix uses what is written down about a place, from three sources in order:

1. **OSM tags**: `building=pavilion|tower|castle|…`, `man_made=obelisk|tower|lighthouse|…`, `historic=castle|fort|monument|…`, `memorial=statue|obelisk`.
2. **Wikidata class**: for buildings with a `wikidata` tag and no shape yet, one request per area (at most 50 ids, 2.5 s) reads "instance of" (27 classes mapped, each id checked against its label), the English description, and the height if stated. This is disclosed on the privacy line.
3. **A word in the name** ("Pavilion", "Obelisk", "Lighthouse", "Castillo"…), only on a small footprint that is tagged notable and has no shop or office.

Each resolves to one of seven massings in `structures.js`: **pavilion** (low stone walls, tent roof with deep eaves), **obelisk** (stepped plinth, tapering shaft), **statue**, **tower**, **dome**, **fort** (plain stone, corner turrets), **pagoda**. These are types, not likenesses: Magellan's Cross becomes a stone octagon under a tiled tent roof, which is the right kind of thing, not a model of it. A landmark with none of the three sources is still an ordinary building.

**Overview.** The names were 9 px on a 240-pixel bitmap squeezed to 150 (105 on a phone). Now: the canvas matches the screen's pixels; names are 11 px; at most four are shown, the street you are on first and then the nearest; names keep clear of the scale bar and the N; the scale bar is as long as 100 m is drawn. Hovering or tabbing to the circle doubles it (300 px, up to ten names); on a touch screen the first tap enlarges it and the second opens OpenStreetMap.

Not checked in a browser before this PR: the new massings on screen, and the touch behaviour.

### Overview names on real streets (v0.1.54)

Browser check of v0.1.53: the circle is a link and its address is right (`…?mlat=34.05108&mlon=-118.24621#map=18/…`, new tab), but it showed no street names at all. A real street is a chain of short segments and each was measured alone, so none was long enough; the unit test used one long segment per street. A run is now every consecutive piece of a way inside the circle, joined across the ways a street is split into at each junction; the label follows the chord under it, and a spot where the street bends too sharply for the text is skipped. The live case is a test.

### Street names on the overview circle, and a way out to OpenStreetMap (v0.1.53)

- **Names.** The overview in the top right now names the streets on it: one label per street, written along its longest run inside the circle, upright, abbreviated like the street signs ("S Spring St"), wider streets first, at most seven, and never on top of the position arrow or another name. The text is sized to read at about 9 px whether the circle is drawn at 150 px or 105 px. `miniLabels` in `src/minimap.js` is pure and tested.
- **Link.** The circle is a link: clicking or tapping it opens OpenStreetMap in a new tab on the spot you are standing on, with a marker, at zoom 18. The link follows you as you move. It is an ordinary link, so OpenStreetMap learns that position only when you choose to open it.
- **Verified live on v0.1.52 first:** the London cinema labelled "261 High Street +5" now reads "Confirmed: Nominatim also reports 267 High Street (this building)", and the no-register lookup shows in the diagnostics at once.

### International review of v0.1.51, and the tap check made fair (v0.1.52)

Loaded in the app on the live site, each an 800 m square:

| Place | Weakness before → after | What happened |
|---|---|---|
| Sydney, Marrickville | 83.0 → 15.5 | G-NAF used (agrees with OSM on 48 of 51); 487 of 568 buildings numbered |
| Paris 11e | 11.1 → 9.4 | BAN used (787 of 815); OSM already had most |
| São Paulo, Vila Madalena | 59.3 → 59.3 | Register refused: "agrees with OpenStreetMap on only 44 of 87 buildings here"; labels unchanged |
| London, Walthamstow | 39.9 → 39.9 | No register; nothing downloaded; OSM labels as before |
| Tokyo, Setagaya | 92.8 → 89.6 | Register thin and unverifiable; every number from it marked approximate |

Also seen: a type-only building shows as a small-capitals attribute ("APARTMENTS") and its card is headed "Unnamed apartments"; offline, the card opens with its local rows and says nothing was checked.

Faults, all in how the tap check words its verdict:

- A cinema labelled "261 +5" (six address points) was told "Differs: Nominatim reports 267", though 267 is one of the six. A building with several numbers is now confirmed by any of them.
- A register address was told "Differs: Nominatim reports Tuohy Lane", a service road 31 m away with no number. Anything more than 12 m off that does not confirm the label is now reported neutrally: "Nominatim has no address for this building. The nearest it knows is Tuohy Lane (a road), about 31 m away."
- "(this building)" was claimed whenever Nominatim's bounding box held the point. It is now claimed only when Nominatim names the same map element.
- Several unrelated numbers read "324B +2 Marrickville Road"; now "324B Marrickville Road +2".
- Where no register exists the diagnostics did not show that the lookup had run until the next move; they are refreshed at once.

### Live review of v0.1.50, and one wording fix (v0.1.51)

In the browser on the live site: on Elizabeth Lane, Mebane, the 800 m square went from a weakness of 88.2 to 18.2 (106 of 131 buildings numbered: 99 from a register point on the building, 6 beside it, 1 from OSM); every heading shows houses labelled with their numbers ("115 Elizabeth Lane", "113", "111" …) and the card shows "Postal: MEBANE 27302" and the dataset. In Cebu City there is no register (weakness 90.8, unchanged), but the building that read "School" now reads "Colegio del Santo Niño" with "School" beneath it, and unnamed commercial buildings carry the places inside them ("7-Eleven +1").

- **Fix.** Tapping 115 Elizabeth Lane showed "Differs: Nominatim reports 199 Elizabeth Lane (… about 42 m away …)" in the warning colour. Nominatim has no entry for that house; 199 belongs to another object. The card now says "Nominatim has no address for this building. The nearest it knows is 199 Elizabeth Lane, about 42 m away." in the neutral style.

### House numbers from address registers, and a score (v0.1.50)

The survey, measurements and remaining weaknesses are in `docs/address-coverage.md`.

- **Why.** On Elizabeth Lane in Mebane one building in 94 had a house number: OpenStreetMap has none there, so every label read "inferred · Elizabeth Lane".
- **Source.** The Overture Maps addresses theme gathers open national and regional registers (the US National Address Database, France's BAN, the Dutch BAG, Australia's G-NAF and more: 41 countries) and publishes them as one PMTiles archive on a public bucket. `src/overture.js` reads it with range requests, with no key, server or new dependency: the newest release from the bucket listing, a 16 KiB header and root, a directory leaf, then the zoom-14 tiles over the square (at most 6 tiles, 6 MiB each, 12 MiB in all; oversize tiles are skipped, never truncated).
- **When.** Only for live, walking-size squares where OSM numbers fewer than 90 % of the addressable buildings, after the square is on screen. The bundled demo makes no such request.
- **Rules.** OSM's numbers are never replaced. A register point inside a footprint numbers that building. A point outside every footprint numbers one building only when it faces one of that building's walls from within 8 m and no neighbour's wall as closely (a door point on a terrace), or is within 30 m with no other footprint within 1.5× that distance (a drive or parcel point on a detached lot); such numbers are marked **approx**. Each dataset is checked in each square against the numbers OSM does have: with 12 or more buildings in common it must agree on 60 %, otherwise it is refused there. Three families measured as loosely placed (Canada, Brazil, Mexico: under 50 %) are refused where there is too little OSM to check them.
- **Measured** with this branch's own modules on thirteen 600 m squares (table in `docs/address-coverage.md`): mean weakness 54.2 → 31.7. Elizabeth Lane 1 % → 79 % of buildings numbered, downtown Mebane 20 % → 85 %, Katy TX 4 % → 66 %, Sydney 17 % → 86 %, downtown Los Angeles 65 % → 91 %. No gain in London or Munich (no open register), in Toronto, São Paulo or Mexico City (register refused), and little in Tokyo.
- **A type is not a name.** A building tagged only `building=school` was labelled "School" and its card was headed "School", though the school's name was one step away in the data. Now, across the app: an unnamed building first borrows a name from a place mapped as a point inside it (a shop, a clinic; "Pan de Cebu +1" for two) or from the school, hospital, museum or similar grounds it stands in, and the card says where the name came from. If there is none, the pill shows the type as a small-capitals attribute and the card is headed "Unnamed school"; a street-only label is headed "Unnamed building". When the tap check finds that Nominatim has a name for this very building, the card takes it as its heading. On the bundled Los Angeles square 17 more buildings gain a name (56 → 73). Live Overpass squares fetch the named places and grounds in the existing optional request.
- **Card.** A register address shows its dataset and, where the register has it, the postal city and postcode.
- **Score.** `addressScore` weighs each building from 0 (numbered) to 1 (nothing known); `navigatorDiagnostics().labels.addresses` reports the area's score, the count by source, and each dataset's verdict.
- **Privacy and attribution.** The square's tiles (about 2 km across each) are requested from Overture's bucket on Amazon S3, which therefore learns the rough area; the explore and GPS prompts say so. The footer credits Overture Maps Foundation.
- **Tests.** `tests/overture.test.mjs` builds a small archive in memory and reads it back through the same code (tile ids, directories, vector-tile decoding, range requests, release listing). `tests/addresses.test.mjs` covers numbering, the approximate rule, the per-square check and the score.

### A pill moves along its wall, not off it (v0.1.49)

Browser review of v0.1.48 (Los Angeles, eight headings): no label is off screen any more and a fourth name appears at one heading, but two headings still showed nothing, each with one candidate marked "no room on screen". Facing 220 South Spring Street from 17 m, its wall fills the window and it had no label.

- **Why.** At that distance the label point (5 m up) projects onto a HUD button below the compass. The nearest free spot was 35 px lower, and a pill was allowed to move down only 28 px, a limit from when there was one pill beside its wall. v0.1.48 widened the allowance upward only.
- **Root cause.** The limit was a pixel count, not the wall. A pill anywhere between the roofline and a metre above the ground is still on its building.
- **Fix.** `fitPill` in `src/layout.js` takes the wall's stretch on screen and puts the pill at the free spot on it nearest the label point, up or down. It is a pure function, so the live case is now a unit test in `tests/layout.test.mjs` instead of something only a deploy can show.

### Labels fit the view vertically too (v0.1.48)

Browser review of v0.1.47 on the live site (Los Angeles and a live Mebane square, eight headings each): labels in almost every direction, one to three at a time in a 752 × 949 window, whole pills, names with addresses, no console errors, and the card no longer repeats the building type. Two faults, both read straight from the new diagnostics:

- **"No room on screen" for a building you stand beside.** A pill may move up its wall to the roofline, but when the roofline was above the top of the window the allowance fell back to 28 px. It now runs to the top of the window.
- **"Off screen" for a label raised over a roof in between.** The picker knew the view's width but not its height. It now takes `rise`, the tangent of the highest on-screen sight line (`viewRise()` in `src/main.js`, from pitch and the vertical field of view), and will not raise a label past it.
- A café named as an ordinary label because its entrance is out of view is kept to an address's 150 m range; one was shown at 208 m.

### Labels decided in view space (v0.1.47)

The full analysis, seven passes of "why?", is in `docs/label-rca.md`. In short:

- **Root cause.** Labels were chosen on the map with fixed numbers (which walls, a 15° aim, a 39° cone, a distance limit per kind) while what decides whether a label can be read is where the wall falls in the actual view, whose half-width is 16° on a phone and 37° on a desktop. Of 30 building-views checked on the Los Angeles square, 12 were labelled on screen and only 1 lacked data.
- **Picker.** `visibleLabels` takes the view's usable half-width (`viewHalf()` in `src/main.js`, from the camera's field of view and the window, less room for the pill). Each wall facing you is clipped to the view; it qualifies when its visible part is at least `LABELS.minAngle` wide (1.5° for a name to 3° for a street) or you are within 9 m; the label sits at the middle of the visible part. Distance limits per kind remain only as `LABELS.far`.
- **Height.** A lower building in front no longer hides a taller one: blockers carry their height and the label rises up its wall until the sight line clears the roof in between, to 1.2 m below its own roofline.
- **Food places and landmarks** keep their entrance wall and pin when that is in clear view; otherwise they are named like any building on the wall you can see.
- **Placement.** A pill is kept whole inside the window and may move up its wall as far as the roofline to clear the HUD.
- **Card.** A tag row whose value the card already shows is dropped ("Type: Commercial" no longer repeats as "Building type").
- **Checking.** Pull requests now run the tests and the build (`.github/workflows/checks.yml`). `navigatorDiagnostics().labels` reports labels in range by kind, each pill's state and a count of unshown labels by reason. Page loads are network-first in the service worker, so a visit after a deploy gets the new version at once; offline the cached page is served.
- **Tests.** `tests/labels.test.mjs`: every picked label lies inside the view at three window shapes; every anchor is either shown or has a reason; line of sight with heights; the middle of the visible part of a wall.

### Labels that land on screen (v0.1.46)

- **Why.** The browser test of v0.1.45 on the live site found the right labels picked but not drawn: at the Los Angeles start pose "Los Angeles Times Parking Garage" and "220 South Spring Street" were chosen, yet their spots were 35° and 55° off centre, outside a portrait window's roughly 27° half-width. The tower that fills the left of that view, 99 m away, was beyond the 70 m reach of a name. A live Mebane square showed the same: City Hall and Planning & Inspections chosen, neither on screen.
- **Fix.** On a wall you walk alongside, the label point now sits far enough ahead to be about 15° off centre (`LABELS.aim`). A spot outside the view cone (39° off centre, 60° within 9 m; `LABELS.cone`, `LABELS.nearCone`) no longer counts, so it cannot take one of the ten slots. Reach grows with building height, ×1 up to 15 m and ×2 from 30 m (`LABELS.tall`, `LABELS.tallPer`). At the same start pose the pick is now the garage, "Retail", "No. 200" at 13° and "Crawford Addition" at 10°.
- **Also confirmed in the browser on v0.1.45.** Offline, the card opens with its local rows and "Offline: showing only what is already on this device", with no request made. A live square (Mebane town centre, 283 buildings, served by the OSM API) loads with addresses on its labels.

### Labels on the wall you are looking at (v0.1.45)

- **Why.** The first browser test of v0.1.44 on the live site showed the card, the online check and the scrub working, but almost no plain pills: at the bundled start pose only the one food place was labelled, and walking 35 m up South Spring Street added none. Each building had a single anchor on its street wall, and downtown that wall usually faces another street.
- **Fix.** A plain label now carries the building's six longest outer walls (`LABELS.walls`, at least 5 m, the street wall first). The pill goes on the wall that faces you and is nearest the centre of view, at the point where your line of sight meets it; if another footprint hides that spot, the next facing wall is tried. Food places and landmarks keep their one wall. At the same start pose the Los Angeles square now offers three to four labels in each direction (in Node: "Los Angeles Times Parking Garage", "220 South Spring Street", "Retail", "No. 200").
- **Card.** The online check no longer warns that an answer "may belong to a neighbour" when Nominatim's bounding box for the object holds the point, which is what happened for a block-sized building whose centre is 36 m from its wall. A house number with no street in OSM reads "No. 200" instead of a bare "200".
- **Tests.** `tests/labels.test.mjs` adds the facing-wall case. As with v0.1.44, written without the project's dependencies installed; see below for what the live browser test covers.

### Building variety, labels on every building, and an online check (v0.1.44)

- **Variety.** Every building gets a `variant` (1–255) hashed from its OSM id, carried to the shader as one extra byte per vertex (`tone`). It picks the wall tone from a palette per style (five to ten tones: painted siding and brick for homes, brick and buff for apartments, concrete, stone and dark cladding for offices, metal sheeting for sheds; unknown buildings stay in greys and off-whites, so no use is claimed), the roof colour (shingle and tile colours on homes, membrane grey elsewhere; roofs no longer take the wall colour), bay width (±20 %), window width, brick courses, a plinth, door and shopfront-fascia colours, and for offices one of three façades (punched windows, ribbon windows, curtain wall, with blue, green or bronze glass). Near and far geometry share the tone, so nothing changes colour at the level-of-detail boundary. A height that is only a default (no `height` or `building:levels` tag) is scaled by one of `VARIETY.heights` (0.86–1.3), so a street of untagged footprints is not one roofline; tagged heights are untouched. Small homes pick a gable or, one in three and on convex five- to eight-corner footprints that used to be flat, a hipped roof. All of it is illustrative and deterministic: the same building looks the same on every visit.
- **Labels.** A pill no longer needs an OSM name. `src/addresses.js` gives each building the best label the data supports, in this order: its name (or brand or operator); its OSM address, from its own `addr:*` tags or from address nodes inside its footprint (several nodes become a range, "209–213 South Broadway"); a building type ("Warehouse", "Fire station"); and last the one named street it clearly fronts, marked **inferred** with a dashed outline. A named building also shows its address on a second line. Up to ten plain pills show at once (was one), best first, each out to its tier's reach (names 70 m, addresses 55 m, types 35 m, streets 30 m), shrinking with distance; a pill that would overlap a better one or the HUD is hidden. Food places and landmarks: three (was two). Live squares fetch address nodes in a third, optional Overpass request (2 MiB cap, walking-size squares only) and the labels refresh when it lands.
- **What "inferred" means, and the 98 % bar.** The bar is about the inference given the data that is available, not about whether OSM's own numbers are right; the online check on tap is where that gets tested. Two inferences exist, both on, each with a switch in `ADDRESS.infer`, and every inferred label is marked. *House number*: the one number missing from a run, for example 101, 103, ?, 107, 109, only when both neighbours on the same side carry whole-number addresses on that street, a third neighbour confirms the step, the spacing is regular, and the number is not already used nearby. Anything short of that run gets no number. *Street only*: the named street nearest the building's outline, within 40 m, with the next differently named street at least 20 m and 1.6× further; never a service alley, a shed, or a corner lot. `npm run check:addresses -- file.json …` measures both by hiding each known address in turn and inferring it back. On the bundled Los Angeles square the street rule is right 16 times out of 16 (after it was tightened on that same square, where it first scored 15 of 17); the house-number rule finds no qualifying run in either bundled square, so it has been exercised only by the synthetic rows in `tests/addresses.test.mjs`.
- **Mebane.** The fixture square has 153 buildings and no address in OSM at all, so the only honest labels there are one name, five building types and 77 street-only pills; 70 buildings (corner lots, houses set far back or on unnamed drives, sheds) get none. House numbers there need a source other than OSM.
- **Tap a pill.** The whole pill is the tap target. The card opens at once with what the device already has (label, address, where it came from) and never waits on the network. Online, it then asks three sources side by side and adds each answer as it arrives: the OSM element's tags, a Nominatim reverse lookup at a point 2 m inside the wall, compared with the label ("Confirmed", "Street confirmed. Nominatim gives the number as 105", or "Differs", with a warning when the answer is another map object some metres away), and a one-line Wikipedia description when OSM links an article. One 8-second deadline covers all of it. Offline, or when a source fails, the card says so and keeps the local rows. Nominatim learns the position of the building you tapped.
- **Scrubbed on close.** Closing the card (✕, or 2.5 m of movement) aborts anything in flight, removes every row and link, and drops the only reference to what was fetched. Requests use `cache: 'no-store'`, and the service worker stores only the app's own files.
- **Tests.** `tests/addresses.test.mjs` covers the label tiers, address nodes and ranges, every refusal of the house-number rule, street-only labels, the online comparison with scripted responses, and the two bundled squares. `tests/labels.test.mjs` is updated for many pills. Not yet run in a browser: this version was written without the project's dependencies installed, so `npm test`, `npm run build` and the browser checks still need a run; the shaders were compiled, linked and rendered on their own in headless Chromium.

### Hold longer to go faster, up to 35 mph (v0.1.43)

- **Three ramps.** Holding a move arrow (or W A S D) now starts at 2.5 mph (1.1 m/s, was 1.4 m/s). It eases up to 7 mph by 2 seconds, from 7 to 10 seconds to 15 mph, and from 14 to 19 seconds to 35 mph (15.6 m/s). Each step is a smooth ease-in-out with a pause between, so you can stop at walking, jogging or cycling pace, or keep holding to cross a neighbourhood. Letting go still stops at once, and the next press starts again at 2.5 mph. The stages are one list, `MOVE.stages` in `src/world.js`.
- **Tests.** `tests/world.test.mjs` checks each stage's start and end speed, the pauses, and that no frame jumps. In the browser, holding the forward arrow measured 2.5, 7.0, 15.0 and 35.0 mph at 0, 2, 10 and 19 seconds, at 60 fps with buildings streaming in.

### Detail levels instead of silent drops (v0.1.42)

Until v0.1.41 the near field drew at most 16 buildings per 128 m chunk and 160 in all, and the far field at most 120 per chunk and 900 in all, silently dropping the rest, while vertex use stayed around a tenth of the budget. In three dense squares measured offline (Shinjuku, Whitechapel in London, Midtown Manhattan) that meant 155–460 missing near buildings and up to 467 missing silhouettes. v0.1.42 budgets by vertices only, using standard game techniques:

- **Detail levels.** Each building is drawn in full (exact footprint, gable, tower crown, storefront and door edges); as a façade (outer ring simplified to at most 10 corners with a flat top, still with the shader's windows, so it looks the same from the street); or as its bounding box. A building gets full detail only while every building still to come in its chunk can have a façade, and a façade only while the rest can have boxes. Landmark shapes and the nearest buildings come first. Boxes may use at most 75 % of a chunk's budget, so in an overloaded chunk the nearest buildings keep their detail and only the furthest are left out.
- **Hidden roofs are not drawn.** A flat roof above 24.15 m (1.65 m eye height plus three 5.5 m bridge decks, plus 6 m) can't be seen from any eye position, so it is skipped in both the near and far geometry. Sloped roofs, crowns and landmark shapes keep theirs. The bundled LA view drops from 6,891 to 6,141 near vertices.
- **Silhouettes fall back to boxes** near the far-field vertex budget instead of stopping, and the far field's missing-building count now covers whole buildings only, not their parts.
- **Dynamic resolution.** While moving, frames held above 40 ms for 1.5 s lower the render scale by 0.25 (from the device ratio, capped at 1.5, down to 0.75), and frames held under 24 ms for 5 s raise it again.
- **Visible, not silent.** An amber line under the data source reads, for example, "Busy area · 3 simplified" or "Rendering at 50 % resolution for smooth movement". The first time an area has buildings not drawn, a notice says how many. The Performance panel lists near buildings full, façade, box and not drawn; far boxed and not drawn; and the render scale.

Measured on the same squares, nothing is omitted now. Near buildings drawn rose from 154–160 to 322–704 at 16–31 thousand vertices (of 90,000); silhouettes reach 213–599 at 11–22 thousand vertices (of 40,000); a chunk update takes 7–36 ms in Node. Live Shinjuku drew 848 near buildings (3 as façades) at 38,211 vertices. A synthetic overload (400 footprints per chunk) is tested to produce façades and boxes before any omission.

### Bridges, churches, mosques, temples and other building shapes (v0.1.41)

- **Bridges.** Every OSM way tagged `bridge` (roads and footbridges; not tunnels) is drawn as a raised deck: asphalt top, concrete fascia, parapets 1.05 m high on both sides and piers every 24 m where it is more than 2.2 m up. It rises from each end at about 10 % to 5.5 m per OSM `layer` (up to three), so a 20 m creek bridge stays under a metre high and a 120 m river bridge clears 5.5 m. The flat road strip along a raised deck is left out, so water or a road shows passing underneath, and roads crossing under it are kept. Walk or drive onto a bridge from its end and the view rides up onto the deck; walk along the road underneath and you stay at street level. Decks at least 10 m wide keep the double yellow centre line.
- **Building shapes from OSM tags** (`src/structures.js`; illustrative, like the gables and tower crowns):
  - **Churches** (`building=church`, `cathedral`, `chapel` or `basilica`, or a Christian place of worship): a stone nave with tall pointed lancet windows under a steep slate gable, and a square west tower with a spire.
  - **Mosques** (`building=mosque` or a Muslim place of worship): a dome on a drum with a finial, and a minaret with a balcony.
  - **Temples and shrines** (`building=temple`, `shrine` or `pagoda`, or a Buddhist, Shinto or Taoist place of worship): timber walls under a deep hipped tile roof with overhanging eaves. Hindu and Jain temples are towers of a different form, so they keep the ordinary block.
  - **Warehouses and factories**: a shallow metal gable. **Barns**: timber walls and a tall gable. **Silos and storage tanks**: round, a cylinder with a conical or shallow cap.
  - A tagged height is respected. A building mapped with 3D parts keeps its parts, and an L-shaped warehouse or a building with a courtyard keeps the ordinary extrusion. Spires, domes and minarets also appear in the far field.
- **Landmarks always drawn.** Each 128 m chunk draws at most 16 buildings in full detail, nearest its centre first. Shaped buildings now come first, so a church, mosque or temple is never the one left out. Before, the East London Mosque was dropped this way.
- **Faster when held longer.** A move arrow held past 7 seconds ramps from 7 mph to 15 mph (6.7 m/s) by 10 seconds.
- **Tests.** `tests/structures.test.mjs` covers the deck profile and grade, splitting into pieces, which ways count as bridges, climbing onto a deck but staying under it, hiding the road strip under a deck but not a road crossing under it, the deck geometry (never below ground), the tag rules, the oriented box, each shape (spire above the ridge at the west end, dome and minaret, overhanging hipped eaves, warehouse against barn pitch, silo cylinder, fallbacks) and a parsed square near and far. `tests/world.test.mjs` checks both speed stages. Checked in the browser: First Baptist Church of Mebane, the Roberto Clemente Bridge in Pittsburgh (from the river and on the deck), Yasukuni Shrine in Tokyo, the East London Mosque, and an Iowa barn.

### Hold to speed up (v0.1.40)

- **Speed ramp.** Holding a move arrow (or W A S D) starts at walking pace, 1.4 m/s (about 3 mph), and eases up to 7 mph (3.13 m/s) over 2 seconds, so a tap is a small step and a long hold crosses an area quickly. Letting go stops at once, and the next press starts at walking pace again. Before, movement was a constant 3 m/s.
- **Tests.** A unit test (`tests/world.test.mjs`) checks the start and top speeds, that the ramp has no jumps, and its 2 s length. In a phone-sized browser, holding the on-screen forward arrow went from 3.1 mph to 7 mph in 1.9 s and stopped on release.

### Landmark suggestions when you search for a place (v0.1.39)

- **Landmarks in the place you found.** After a place search, Change place lists up to six landmarks in the top match, such as the Eiffel Tower, Louvre, Notre-Dame and Arc de Triomphe for Paris, or Baclayon Church and Tagbilaran Cathedral for Tagbilaran. Tap one to start on the street nearest to it. A place with no landmarks shows no list.
- **Where they come from.** One request to Wikipedia's nearby-article search, centred on the match, with a radius of a quarter of its Nominatim bounding-box diagonal (1–10 km). Wikipedia ranks results by how prominent the article is. Its short description keeps places (towers, churches, museums, parks, stations, historic districts and so on) and drops the city itself, events, governments, companies, schools, settlements and broadcasters. If Wikipedia is busy or unreachable, the place search still works without the list.
- **Privacy.** Only the coordinates of the place found are sent to Wikipedia, with no cookies or referrer; your GPS position is never sent. Nominatim still gets one request per search.
- **Tests.** Unit tests (`tests/places.test.mjs`) cover the description filter on real Wikipedia descriptions, the search radius, ranking, skipping the place itself, the request (coordinates only, no credentials) and failure handling.

### Street signs readable from every angle and distance (v0.1.38)

- **Never edge-on.** A sign blade keeps its real direction along its street while you see it within 35° of face-on; beyond that it turns smoothly toward you, and looking straight down its street it faces you. From any direction the face is within 42° of facing the eye, and the turn has no visible jumps (the 180° flip where it folds is invisible because both faces read left to right). It runs per frame in the vertex shader, so it costs no CPU and the render loop still idles.
- **Readable at a distance.** Up to 12 m the signpost is its drawn size (1.25× real); beyond, it grows with distance up to 4×, so capitals stay about 13–14 CSS px tall on a phone out to 48 m (half a block) instead of shrinking to 6 px. The blades grow about eye height, so a grown sign stays about 12° above the horizon, clear of the top overlays, and the pole stretches to stay on the ground. Lettering is 12 % larger.
- **One sign per crossing.** A split carriageway maps one crossing as two junctions just over 15 m apart; it now gets one signpost per street pair within 40 m instead of two identical ones.
- **Tests.** Unit tests (`tests/wayfinding.test.mjs`) check the turn from every direction, that face-on views are unchanged, continuity while walking around a sign, legible cap height by distance for phone (65° view) and desktop (45° view) viewports, and the eye-height growth. `npm run test:signs` renders the app's own signpost meshes and shaders (`tests/sign-render.html`) from 72 directions at 6–80 m in headless Chromium and fails if a blade is missing, edge-on or has no lettering; it writes a contact sheet to `test-results/sign-angles.png`. `npm run test:browser` now walks up to and away from a signpost in the bundled LA area on a phone and checks both names are on screen at the size the model predicts and at least 10 px tall within 48 m.

### Seven-climate check: flat desert roofs, climate-tinted paving (v0.1.37)

Seven more places were rendered in headless Chromium: Manaus (city · tropical rainforest), Darwin (city · tropical savanna), Marrakech (city · hot steppe), Oia on Santorini (suburb · mediterranean), Reykjavik (city · oceanic), Fairbanks (city · subarctic) and Nuuk (city · tundra). All loaded without console errors or overlay overlaps. Fixes:

- **Paving follows the climate.** City paving was a fixed sandy tan, so Fairbanks read as a desert. It is now concrete grey warmed by the local earth tone: grey in Fairbanks or Nuuk, warm in Marrakech or Mesa.
- **Flat roofs in dry climates.** Small homes no longer get an illustrative gable in an arid (Köppen B) climate, matching adobe, riads and outback houses; a tagged `roof:shape` still wins. The far-field silhouettes follow.
- **Checked, unchanged:** on a 390 px phone the longest label (**CITY · TROPICAL RAINFOREST**) fits on one line; the climate map is bundled only into the world worker (no main-page cost) and decodes in about 2 ms.

Known limits: untagged buildings in a dense old town such as Marrakech's medina still default to 12 m, and Mediterranean homes keep pitched roofs (right for Spain or Italy, not for Santorini's flat white houses).

### Land cover, area context and climate (v0.1.36)

- **Every green and wet cover OSM has.** The area download now asks for all vegetation, farm, wetland, sand and water tags (`landuse`, `leisure`, `natural`, `landcover`, `waterway`), and a second, non-blocking request fetches large multipolygon covers (forests, wetlands, rivers mapped as relations) that are clipped to the area instead of dropped. Codes: grass, wood, water, parking, plaza, wetland (reeds with pools), farmland (crop rows), sand or bare ground, scrub. Rivers and streams mapped only as lines become water strips (river 14 m, canal 8 m, stream 3 m). Woods, orchards and mangroves are filled with illustrative trees.
- **Area context** (`src/context.js`). Building coverage and density within 300 m, plus the nearest OSM place node, classify the square as city, town, suburb, village or rural. In a village or the countryside an untagged footprint is a one-storey home (4 m) or a shed, not a 12 m glazed block, and lanes follow their road class instead of boulevard widths. Towns also default untagged footprints to one or two storeys. Open ground blends from paving (city) to patchy earth (rural), and the countryside gets a scatter of trees away from roads, buildings and water.
- **Climate from position** (`src/climate.js`). Latitude alone cannot tell Mesa's desert from Mebane's deciduous forest at the same 33–36° N, so the app bundles the Köppen–Geiger climate map (Kottek et al. 2006, 0.5° grid, 22 KB run-length encoded in `src/climate-grid.js`, rebuilt with `scripts/climate/build-grid.py`). The lookup is offline: no extra request and no service learns where you explore. Coasts and small islands in an ocean cell use the nearest land cell. Each climate sets the earth tones, foliage tint, palm and conifer shares, tree size and scatter density: dense palms and broadleaf in rainforest, low sparse scrub and red or tan earth in hot deserts (dry places show earth, not paving, even in a city), golden olive ground in a Mediterranean climate, broadleaf with some pines in the humid subtropics, conifers in the subarctic. Mapped OSM features always win: an irrigated park in a desert stays green.
- **Label.** The eyebrow above the place name shows the context, e.g. **VILLAGE · TROPICAL RAINFOREST**, **TOWN · HOT DESERT**, **SUBURB · HUMID SUBTROPICAL**; it stays on one line on phones.
- **Checked against regions:** a village in Bohol (village, tropical rainforest: palms, mangrove, wetland, one-storey homes), Coober Pedy (town, hot desert), Mebane NC (suburb, humid subtropical), Mesa AZ (city, hot desert), downtown Los Angeles (city, Mediterranean) and Tromsø (city, subarctic).

### Change place: clearer, confirmed, and always on a street (v0.1.35)

- **Prominent entry point.** “Change place” is the main feature after walking, so it is now a filled cyan button with a search icon instead of a quiet outline.
- **Legible place name.** The area name, eyebrow and data line carry a three-layer dark halo (tight, 5 px and 12 px), so white text reads over pale facades and bright sky alike.
- **“Did you mean”.** A place name now asks Nominatim for up to five matches with address details and lists them as *name* over *town, region, country* (duplicates removed). The first match is outlined and the main button names it, e.g. **Go to Springfield, Illinois**; any other match is one tap. Editing the text clears the list. Coordinates still go straight there. While the area downloads, progress reads **Going to Springfield, Illinois, United States**. Nominatim’s usage policy forbids search-as-you-type, so matches appear on submit.
- **Arrive on a road.** After a place loads you stand on the nearest street centre line (`roadStart` in `src/places.js`), never inside a building. Named streets are preferred; unnamed ways cost 15 m, service lanes 12 m more, motorways 40 m, and footpaths 80 m, so a path is used only when no street is near. You face along the street, whichever way is closer to the previous heading, and if the centre of the square is already on a street you stay put (the Los Angeles demo start is unchanged). Example: the Empire State Building's coordinates now start you on West 33rd Street, 39 m from the building's centroid.

### Phone layout: compass beside the minimap (v0.1.34)

On phones the compass sat below the area name, which grew when “Change place” was added and grows again when the data line wraps (live areas), so it covered the button; on a 600 px-tall phone the left column (area, compass, sun check, view mode, notice, indoor pill) also ran into the controls. The compass now sits under the minimap and discovery counter on the right, grouping the two orientation tools, and the left column keeps only the area and its two buttons, so the indoor pill keeps full size even at 390 × 600. The cross-street line is hidden below 640 px of height. The resolver also re-runs when the area, bottom bar or a movable pill changes size (ResizeObserver), and the street pill's overlap count is refreshed when it is placed each frame rather than reusing the previous frame's rectangle. `npm run test:browser` passes in full (its phone assertions now expect the indoor pill unmoved and unshrunk).

### Wayfinding: signposts, street-level pins and discoveries (v0.1.33)

![Signpost and pins modelled in Blender](docs/images/wayfinding-assets.png)

Five ideas were weighed for making exploration more engaging on desktop and phone: junction signposts, markers for named places, an exploration trail, live time-of-day lighting and ambient traffic. Time of day and traffic were cut: the first conflicts with the art-directed light and the independent shadow check and hurts legibility at night; the second would be invented data and needs continuous frames, which costs phone battery. The three kept are blended by signal (usability, usefulness) over noise (clutter, cost), and fit inside the v0.1.29 name-pill budget rather than adding to it:

- **Signposts.** Junctions are nodes shared by differently named carriageways in the loaded roads (merged within 15 m). Up to three within 110 m, those ahead first, get a post on the corner nearest you with blades along each street, abbreviated as on real signs (W 2nd St). Signs are 1.25× real size, illustrative like the windows. A sign is small from afar, so the street pill also reads **Crosses West 2nd Street · 52 m** for the next junction ahead on your street (hidden on screens under 640 px tall).
- **Street-level pins.** No new names: each food or landmark name pill that is on screen (at most two) gets a pin on the pavement at its wall, amber for food, cyan for landmarks. The pin grows with distance but always tops out below 2.4 m, the lowest name height, so pin and name never overlap. Tap the pin for the same details card as the name's ⓘ.
- **Discoveries and trail.** Coming within 20 m of a food place or landmark after moving marks it discovered (its pin dims). A new street flashes the street pill. Counts sit under the area name (under the minimap on phones) as a movable overlay, and the minimap draws your trail, the pinned places and the discovered ones. All of this is in memory for the session; nothing is stored or sent.

Models: `scripts/blender/wayfinding.py` builds the signpost, blade and pin in Blender 5.2 (`Blender --background --factory-startup --python scripts/blender/wayfinding.py -- preview.png`) and exports `public/models/wayfinding.glb` (58 KiB, cached offline). Cost: up to three draw calls while shown (instanced pins, instanced poles, one merged blade mesh textured from one canvas atlas), so at most 14 world draw calls. Selection runs on the UI tick, junctions only when the road set changes, and nothing animates, so the render loop still idles.

### Distinctive building shapes (v0.1.32)

Real data first, then a small illustrative touch:

- **Building parts (surveyed).** OSM `building:part` ways (Simple 3D Buildings) are each extruded from `min_height` (or `building:min_level` × 3.2 m) to `height`, styled like their outline. An outline with parts is drawn as its parts. In the bundled LA box, 11 outlines become 31 parts; City Hall now shows its stepped tower. Live areas now also request `building:part`.
- **Roof shapes (surveyed).** `roof:shape` pyramidal/dome/onion/hipped/cone renders as a pyramid and `gabled` as a gable, with `roof:height` or a proportional default (a tagged height includes the roof). City Hall's 138 m tower ends in its pyramid.
- **Tower crowns (illustrative).** A tower ≥ 45 m with no parts or roof shape gets one of three crowns, picked by a hash of its OSM id: a setback top (upper 14 %, inset 22 %), a windowless 4.5 m mechanical penthouse, or both. A crown is used only where it fits inside the footprint. In the LA box this applies to 8 towers (for example, City Hall East, Continental Building and The Trust Building).
- **Skyline.** Far silhouettes carry the same shapes: each tower's crown, plus the two tallest parts of a multi-part building (with its pyramid), simplified to ≤ 10 points.
- **Cost.** No new draw calls, textures or attributes. Near geometry is 6,891 vertices at the start (6,903 before, because outlines are replaced by parts). `tests/towers.html` renders an overhead check.

### Press-and-hold controls on phones (v0.1.31)

Holding a movement or turn button on a phone could start text selection on its arrow glyph. iOS then offered Copy / Look Up / Speak, showed the magnifier, or cancelled the hold.

- **CSS:** the app UI is non-selectable with no touch callout (`user-select: none`, `-webkit-touch-callout: none`). Buttons use `touch-action: manipulation`, and the hold buttons use `none`. Dialogs and inputs keep normal selection, so addresses and details can still be copied.
- **Events:** the hold buttons and the 3D view cancel `contextmenu` and `selectstart`. The hold buttons also cancel `touchstart` (non-passive), which is where iOS begins its long-press gesture; pointer events still drive the hold. Stray `click`s on release are ignored.

### Name ranges widened slightly (v0.1.30)

v0.1.29 was too sparse, so the ranges are widened slightly, with the same caps (two food/landmark names plus one ordinary name):

- **Ranges:** food 60 → 85 m; landmarks 120 → 150 m; ordinary names 5 m (7 m fallback) → 6 m (9 m fallback). Anchors are gathered within 175 m and blockers within 160 m of each rebuild.
- **Small nudges allowed:** a food/landmark name may now shift up to 48 px vertically to clear the HUD; it hides only if it would move further or shrink.
- **Bug fixed:** the pick cache stored an empty result computed before the scene was ready, so names at the start pose never appeared until you moved.

Across the same ten LA poses: names appeared at four of them, never more than one at a time. At the start pose, "(abeautifullife) Jamaican" now shows.

### Name pills: noise budget (v0.1.29)

A pass aimed at signal-to-noise, not features:

- **Fewer names.** At most two food/landmark names plus one ordinary name, so three pills in total (was 3 + 2).
- **Tighter ranges.** Food is named within 60 m, which is across the street and a little beyond; landmarks within 120 m, and they take priority over food.
- **Stricter landmarks.** A landmark needs an explicit public-venue category (library, theatre, museum, place of worship…), or a historic/heritage tag together with a Wikipedia or Wikidata entry. Downtown historic districts tag dozens of ordinary buildings `historic=yes`, and those are no longer landmarks.
- **No flicker.** Each name keeps its own pill instead of pills swapping text between slots. A new name must remain a candidate for 400 ms before it fades in (0.25 s, none with reduced motion), and a shown name survives 700 ms of dropping out before it fades. A 150 ms timer finishes pending fades after the render loop sleeps.
- **Nothing while driving.** No pills above 7 m/s in GPS mode.
- **Less work.** The pick is skipped while position (0.1 m), heading (2°) and anchors are unchanged.
- **Usable.** Names are truncated with an ellipsis at 200 px (56 % of a phone's width). The ⓘ target is 44 px (a 24 px glyph plus a 10 px invisible margin) and is disabled while its details load. Tapping the ⓘ of the open building does nothing, so it never refetches.
- **Short cards.** The card shows the six most useful rows first (cuisine, hours, website, type, built, floors…), with the rest behind one "More" tap. Cuisine lists and opening hours are formatted for reading.

Measured on the bundled LA box across ten walk poses (start, reversed, four cross streets, beside Pan American Lofts, and others): at most one name was ever on screen at a time. The start pose now shows none; the nearest food place there is beyond 60 m.

### Food places and landmarks named from afar (v0.1.28)

An exception to the 5–7 m rule for places people look for. **Food and drink** covers restaurants, cafés, fast food, bars, pubs, food courts, ice cream, beer gardens, markets, bakeries, delis and coffee shops. **Public landmarks** covers town halls, libraries, theatres, cinemas, places of worship, courthouses, arts centres, museums, attractions, galleries, historic or heritage-listed buildings, and cathedral, church, civic, government, museum and train-station buildings. It applies whether the place is tagged on the building or mapped as a point: a point is attached to the footprint that contains it (or lies within 3 m), one per building with landmarks first, and its pill goes on that building's wall nearest the point, which is usually the entrance.

- **Clear view required:** named from up to 120 m, but only when the name area is fully in clear view. The wall must face you and be in front of the camera, and the line of sight to the pill's centre and to 2 m either side along the wall must not cross another footprint. A name that the layout resolver would have to move or shrink to fit around the HUD is hidden rather than displaced.
- **At most three** such names show, nearest first, in addition to at most two ordinary names within 5–7 m. Food pills are warm-toned and landmark pills blue, each with a small dot.
- **Data:** the bundled LA extract gained 243 named places (95 restaurants, 50 fast food, 28 cafés, …), taking `osm-extras.json` from 189 KB to 223 KB. Live squares request the same places in their one Overpass query. Details still load only when ⓘ is tapped.

### Building name pills (v0.1.27)

Buildings with an OSM `name` show a pill with that name on the wall facing the street. That is the storefront or door edge when known; otherwise the wall of at least 4 m whose midpoint is nearest a non-footway road, computed once per building. The pill sits 0.6 m outside the wall at 45 % of the building's height (2.4–5 m). Unnamed buildings show nothing.

- **Which pills show (kept sparse on purpose):** only buildings you are standing next to. The footprint must be within 5 m, widened to 7 m only when nothing is within 5 m. At most two pills show, the nearest first; they must be in front of the camera, on a wall facing you, with no other footprint in the line of sight. Up close, a pill sits on the point of the street wall nearest where you are looking (4 m ahead), 0.6 m outside it and just below eye level, rather than at the wall's midpoint, which can be far to the side or overhead. Line of sight and distance use simplified footprints within 130 m (12 corners each), sent with each worker rebuild and re-checked every 200 ms. The layout resolver keeps pills off the HUD and the street pill.
- **The ⓘ button** appears only when the building's tags carry more than its name: address, type other than `yes`, floors, height, start date, architect, operator, website, Wikipedia or Wikidata, and similar. That check is one boolean per building at parse time; no details are kept.
- **Details on demand:** tapping ⓘ fetches that one element from the OpenStreetMap API (`/api/0.6/way/{id}.json`, a few hundred bytes) and shows it in a non-blocking pop-up with the address joined and safe links (http(s) websites, Wikipedia, Wikidata). Closing with ✕, or moving more than 2.5 m, aborts any pending request and clears the pop-up, so nothing downloaded is retained. The request reveals only that building's OSM id to the OSM API.

### Walk to the edge, then load the next area (v0.1.26)

Manual exploration (the LA demo or any place from Change place) is no longer held to a 120 m circle. You can walk to within 10 m of the loaded area's edge: about 800 m across for a downloaded square, and 673 × 680 m for the bundled LA box. At the edge a dialog says this is the end of the demo area and offers to **Download the next area**. That fetches a new 800 m square centred where you stand, keeps your position, and drops every other square from the worker's session cache (`lean`), so only one area is held in memory. **Stay here** keeps the current area; the prompt returns only after you walk 30 m back in and reach the edge again. Next areas skip the 25-mile road download, like explored places. GPS mode is unchanged.

### Explore any place (v0.1.25)

**Change place** (under the area name, and in the field guide) opens a box that takes coordinates (`36.0957, -79.2670`, `34.0522°N 118.2437°W`, or longitude-first when N/S/E/W letters make it unambiguous) or a place name. The app downloads the same 800 m OpenStreetMap square used for GPS areas (Overpass, falling back to the OSM API), with buildings, roads, surfaces and trees. You start at its centre and explore it exactly like the LA demo: manual controls, 120 m of movement, Recenter back to the centre.

- **Place names** go to OSM Nominatim (one request per search, typed text only). The coordinates of the place found then go to Wikipedia (one request) to suggest landmarks. Coordinates are parsed on the device. GPS is switched off while exploring, and turning it back on returns to your real location.
- **Shareable links:** the address bar carries `?at=lat,lng&name=…`, so a link or bookmark opens straight into that place. If that download fails at startup, the LA demo loads instead.
- **No bulk road download:** explored places skip the 25-mile road download; roads come from the square itself.
- **Back to the Los Angeles demo** returns to the bundled area.

### Parking lots (v0.1.24)

Much of the open ground downtown is surface parking. OSM usually tags it only `amenity=parking`, with no stalls, surface or markings. The lot south-east of 2nd and Spring is one example (way 1253399551, six points, no other tags). It used to render as a plain grey slab.

- **Stalls (illustrative, like the windows).** The fill's uv is metres along and across the lot's longest edge. The road shader paints an 18 m module: two 5.5 m rows of 2.6 m bays either side of a 7 m aisle, with 12 cm faded-white lines, antialiased and faded out by 70 m, plus a faint oil band mid-bay. No geometry.
- **Curbs.** Parking and plaza outlines get a 0.4 m concrete strip, drawn after every fill: 6 vertices per edge (about 5,700 for the 79 bundled lots when all are in range), inside the existing 30,000-vertex surface cap. Draw calls unchanged at 11.
- Surfaces no longer need millimetre height offsets, since painter's order (v0.1.20) already decides what is on top.
- `tests/scene.html?x=&y=&h=&p=` (dev server) renders the bundled LA scene from any pose.

### Street label follows the street in view (v0.1.23)

Root cause (5 whys):
1. Why did the name disappear while dragging? The pill was hidden whenever its anchor left a fixed screen band (35 % from the top to 170 px from the bottom).
2. Why did the anchor leave the band? It was one point 4.5 m ahead of the camera at eye height, and vertical drags pitch the camera by up to −20° / +4°, which moves that point up or down the screen.
3. Why one point? The pill was built (v0.1.3) to ride the chevron, not the street.
4. Why hide instead of move? The band predates the overlay layout resolver (v0.1.17) and was the only overlap protection at the time.
5. Why did it not follow the street when turning? The label knew which street you are on, but not where that street is on screen. Nothing mapped the street's geometry into the view.

Fix: `labelPoint` in `src/street-label.js` places the pill on the current street itself. It walks the view ray from 1.5 m to where it meets the ground (or 40 m when level or looking up) and takes the farthest point that lies on the street's carriageway. If the view centre is not over the street, it uses the street's nearest point in front of the camera. The pill shows whenever that point is on screen, and the layout resolver keeps it off other overlays. Near points float lower (0.6 m, rising to 2.2 m by about 20 m). Cost: at most 25 ray samples against the current street's segments within 120 m, per rendered frame, with no allocation beyond the result.

### Tree variety and palm shape (v0.1.22)

- **Height and width.** Untagged trees vary by a position hash: broadleaf 8 m ±35 %, conifer 10 m ±30 %, palm 13 m ±40 %. Crown width varies a further ±15 %. A tagged `height` still wins.
- **Less self-similar crowns.** Each tree samples the fBm at a hashed offset (neighbouring trees used to read neighbouring, near-identical noise) and has its own lump frequency and strength, crown stretch on two axes, and crown height (centre at 58–70 % of the tree for broadleaf), so trunk-to-crown ratios differ.
- **Palms.** The crown is smaller (radius 13 % of height, was 20 %) and made of drooping fronds from an angular spike term, with three to four fronds per tree. The trunk tapers and leans slightly, curving with height. Still one model, one draw call, no extra vertices.

### Softer tree crowns (v0.1.21)

The crown is now a once-subdivided icosahedron (80 faces instead of 20), reshaped in the vertex shader by a 3-octave fBm of each vertex's direction and the tree's position. The lumps are coherent and differ per tree, and shared corners get the same value, so the crown never cracks. The same fBm value is passed to the fragment shader as an interpolated "clump" value that varies leaf brightness, with no per-pixel noise. Normals are 85 % smoothed toward the crown shape, so facet edges no longer show in the shading. The underside is lifted: wrapped diffuse (+0.4), a sky-bounce fill, and an underside factor of 0.88–1.05 (was 0.72–1.08).

A per-pixel fBm version was tried first and rejected. It cost about 40 hash evaluations per tree pixel, and its silhouette-cutout variant stippled the crown edges. Per-vertex noise costs 24 hash evaluations per vertex (about 258 vertices per tree) and nothing per pixel.

Cost: tree model 78 → 258 vertices. The typical LA view (33 trees) is about 8,500 tree vertices; the 700-tree cap is about 180,000, and it is only reached inside large mapped parks. Draw calls unchanged at 11. `tests/trees.html` (dev server) renders a broadleaf, conifer and palm at 12–18 m for visual checks.

### Road flicker fix and tree polish (v0.1.20)

**Flicker.** Ground, OSM surfaces and roads were separated by millimetre height offsets; at distance the depth buffer cannot resolve that, so overlapping footways, carriageways and surfaces z-fought while moving. Those flat layers are now drawn first, in a fixed order (ground → surfaces by type → footways → service roads → carriageways), with depth testing off; buildings, trees and the chevron depth-test normally over them. No new geometry and no extra pass. Lane markings and footway joints are now antialiased with their screen-space footprint, so lines narrower than a pixel fade instead of shimmering.

**Trees.** Still one instanced model and one draw call; everything below happens in the vertex/fragment shader:
- Shape from OSM tags: palm (species/genus such as *Washingtonia*, *Phoenix*, "Palm"), conifer (`leaf_type=needleleaved` or pine/cedar/cypress genera), otherwise broadleaf. Palms get a tall thin trunk and a flattened, drooping, spiky crown; conifers a cone. Downtown LA has 16 OSM-tagged palms.
- Irregular crowns: stable per-vertex radial jitter, per-instance yaw, softened normals.
- Shading: crowns darker underneath and lighter on top, a 0.4 m leaf-clump grain, species-dependent greens, and trunks darker at the base.
- Contact shadows: an 8-sided translucent disc per tree, offset away from the art-direction sun and fading with distance. It shares the tree instance buffer (one extra draw call, 10 triangles per tree).

World draw calls go from 10 to 11. Tree data per instance grows from 16 to 20 bytes (shape).

### Street surroundings from OSM (v0.1.19)

Three additions, chosen for visual gain per byte and per frame. Each uses data OSM actually has; where it does not, the app says so rather than inventing detail.

- **Ground surfaces.** Parks, gardens, pitches, grass, cemeteries (green); woods and scrub (darker green); water (sky-reflecting, sun glint); surface parking (lighter asphalt; underground, multi-storey and rooftop parking excluded); plazas and pedestrian areas (paving grid). Flat triangulated polygons in one mesh, each surface type a few millimetres below the roads so nothing z-fights. Drawn to the 300 m far radius; cap 30,000 vertices, 600 areas, 400 points per area.
- **Trees.** OSM `natural=tree` nodes (with `height` when tagged), `natural=tree_row` every 8 m, and — illustrative, like the windows — a deterministic, jittered 14 m grid (9 m in woods, at most 80 per area) inside parks, gardens, cemeteries, recreation grounds and woods, never inside a building footprint. One instanced low-poly model (3-sided trunk, 20-face crown, about 78 vertices) with per-instance size and a per-position crown tint; one draw call for up to 700 trees within 220 m. The Performance panel shows mapped vs illustrative counts. OSM street-tree coverage varies widely by city; where it is sparse, streets stay bare.
- **Lane markings.** Painted in the road shader from each quad's along/across coordinates, with no added geometry: a double yellow centre line on two-way roads at least 10 m wide, a dashed white divider on one-way roads (`oneway`, motorways and roundabouts) unless tagged `lanes=1`. Markings fade out by 90 m to avoid shimmer. Road packages cached before v0.1.19 carry no direction, so those roads stay plain until the package refreshes. No edge lines, because overlapping OSM ways at junctions would paint them across the carriageway; centre lines still run through intersections, which real paint does not.

Cost, bundled LA at the start pose: 174 areas and 607 trees parsed in 19.5 ms (258 mapped trees, 349 illustrative); 26 surfaces (624 vertices) and 33 trees drawn; 9.3 KB of new per-view buffers; surfaces 1.4 ms and tree selection 0.4 ms per refresh, rebuilt only after 40 m of movement. World draw calls rise from 8 to 10 (surfaces, trees). The bundled area loads `public/osm-extras.json` (189 KB, an Overpass extract padded about 300 m around the LA box); live squares request the same tags in their one Overpass query, which makes responses somewhat larger. A city with dense street-tree mapping gets closer to the 8 MiB response cap, where the existing smaller-square fallback applies.

### Driving position track (v0.1.18)

Above 20 mph the camera lagged 7–22 m behind the car and could step backwards when fixes arrived late or in pairs, because dead reckoning ran from the moment a fix was *delivered*, not when it was *measured*. `createTrack` in `src/sensors.js` is a constant-velocity alpha-beta filter keyed on receiver timestamps (α 0.35, β 0.08, Doppler speed/course weighted 0.7). It predicts to "now" on the receiver clock using the smallest delivery delay seen in the last eight fixes, and leads by the 0.55 s easing constant to cancel the easing lag. A fix older than the current state is ignored; a gap over 4 s or a residual over 3 × the snap threshold restarts the track. Below 3 m/s it returns the raw fix, so walking is unchanged.

`npm run sim:drive` (60 s drives, 1 Hz, σ 2.5 m, 100–400 ms latency, ±150 ms jitter, 8 % batched deliveries; mean of five seeds): at 20 mph along-track lag −7.19 → −0.99 m, RMS 7.49 → 1.70 m, worst backward frame 0.32 → 0.02 m; at 60 mph lag −21.45 → −2.81 m, RMS 21.87 → 3.83 m. Cross-track p95 rises slightly at speed (3.77 → 3.44 m at 20 mph, 4.13 → 5.79 m at 60 mph) from extrapolating course noise. These are synthetic; real receivers may differ, which is why the Performance panel now has **Download sensor log**: the last 600 fix deliveries (receiver and delivery times, metres from the first fix — no coordinates — accuracy, speed, course, compass, view heading, course blend, track state), held in memory only and exported only on that tap.

## Street-sector index (Prototype F)

`public/osm-sectors.json` is generated offline from the unchanged bundled OSM snapshot. It contains 14 street-derived polygon faces, 28 shared-boundary adjacency links, memberships for all 60 existing chunks, and a point-location table. Ground-level primary/secondary/tertiary/residential/unclassified/living-street/pedestrian centerlines define the faces; bridges, tunnels and nonzero layers are excluded. The source envelope closes the outer faces. These are derived rendering sectors, including fringe faces, not surveyed blocks or a walkable route graph.

The worker verifies the source SHA-256, origin, graph structure/connectivity and complete chunk memberships before use. It locates the player's face using the prebuilt locator, traverses adjacent faces intersecting the query bounds, and then applies the existing exact chunk-bound distance and resource filters. Precomputed memberships also avoid rebuilding the bundled spatial buckets. The graph is cached with the offline app shell. Live GPS/refresh downloads, stale/missing graph data, unavailable source hashing and point-location failures retain the existing radius lookup; no street polygonization or graph construction runs on the device.

The Performance panel shows lookup mode, visited sectors, candidate chunks, graph bytes and lookup time. `npm run bench:sectors` verifies equality at 441 positions and measures both query paths over 8,820 queries. On this small dataset the graph is slightly slower: about 0.0115 ms/query versus 0.0075 ms for the radius scan in one local run. The initial-area query visits all 14 faces and collects all 60 chunks, so no speedup is claimed. Both paths preserve identical active/prefetch sets and geometry in the tested walks.

Rebuild the artifact only when ingesting source changes:

```sh
python3 -m venv /tmp/navigator-ingest
/tmp/navigator-ingest/bin/pip install -r scripts/requirements-ingest.txt
NAVIGATOR_PYTHON=/tmp/navigator-ingest/bin/python npm run ingest:sectors
npm run check:sectors
npm run bench:sectors
```

The ingest step uses Shapely/GEOS to node street lines and polygonize their faces. It runs locally/build-time, never in the PWA. `npm run build` checks the committed artifact against the snapshot; CI does not need Python or Shapely. The derived graph remains covered by the existing OSM attribution/ODbL notice. The source snapshot and supplied image remain unchanged.

`npm run test:free-look` checks default compass-follow, independent drag/turn while GPS moves, unchanged raw compass readings, compass-directed chevron during free look, return to follow, mode reset when GPS stops, phone layout and stale-graph fallback. The view defaults to compass-follow on every GPS enable; manual and denied-compass behavior remain available. The performance panel distinguishes sensor bearing from the view heading.

### Street label

A second, amber pill (`#indoor-pill`) appears only when a GPS fix lies confidently inside a loaded footprint; see “Indoor hint”.

A compact translucent pill floats centered at the camera’s 1.65 m eye level, clearly above the 0.75 m chevron in demo and GPS modes. It uses named OSM street/path segments retained through both chunk lookup paths, matching player position to rendered road surfaces rather than viewing direction or centerline distance alone. A named street containing the position takes precedence over a nearby unnamed footway. This remains approximate matching, not route guidance. Small distance hysteresis reduces intersection flicker. Missing names and unmatched street geometry are explicit; no reverse-geocoding service or additional permission is used.

The pill ignores pointer input, has bounded width and text overflow, and hides when its anchor approaches the upper sightline or bottom controls. It is a screen overlay for map context; unlike the chevron, its text is not occluded by buildings. Run `npm run test:street-label` for demo/live labeling, phone bounds and drag-through checks.

### Local OSM road packages

Road downloads begin near the demo/current GPS location and target a 25-mile radius. At 12.5 miles from the download center the plan recenters, reusing completed overlap. Packages are downloaded serially from public Overpass, validated, compressed and saved in this browser's IndexedDB—not uploaded to GitHub. Completed areas resume across reloads; dense areas subdivide. The field guide offers pause/resume, retry/cache this area and clear. A saved GPS region is kept on startup until GPS is enabled or another area is explicitly selected.

The separate road-cache limits are 128 MiB stored payloads, 4 MiB per response, 16 MiB per decoded package, and 2,400 active segments within 300 m; the renderer still cuts off at 180 m. Worker maintenance after roughly 25 m movement (or four seconds of travel above 5 m/s, about 108 m at 60 mph) removes packages extending outside the current 25-mile radius, conservatively removing whole edge packages. Each in-range package is gunzipped, SHA-256-verified and parsed once per session and then held decoded in the worker until it leaves the 300 m view range or is evicted; the plan record is written to IndexedDB only when it changes. Metadata, transient objects and browser/GPU overhead are additional. The bundled demo and app shell remain available separately.

If GPS is enabled while already moving above 8 m/s and no GPS-centred plan exists yet, the 25-mile bulk download is held: the footer reads "Roads · paused while driving · tap Cache this area", and the plan starts after a minute below 3 m/s or when you tap **Cache this area / retry**. Walking, desktop fixes without a speed, and an existing GPS plan are unaffected.

The footer reports completed areas, stored bytes and download state. This is a target, not guaranteed complete coverage: public-service outages, rate limits, quota and conservative edge eviction can leave gaps. Road names also depend on OSM tagging and approximate position matching. Full-radius transfer measurements and physical-phone offline walking remain unverified. Building downloads keep their existing small-area behavior.

Run `npm run test:road-cache` against production preview for installation, real IndexedDB persistence, offline reload, multi-tab access, clear and phone-layout checks with controlled OSM responses. Implementation decisions, evidence and limitations: [five-pass Organic Maps review](docs/road-cache-review.md).

### Autumn afternoon materials (v0.1.7)

Neutral pale stone, warm directional highlights, cooler shaded faces and a blue-to-gold sky replace the gray scene. Glass uses an analytic sky/ground reflection, a grazing-angle tint and a compact sun highlight; recessed pane edges and base shading add depth. Roads use a restrained grazing sheen and distance/footprint-filtered aggregate grain. The sky is a static CSS gradient behind the transparent canvas.

These are illustrative lighting/material cues, not current sunlight, cast building shadows or reflections of actual nearby geometry. The compass and explicit Sun cross-check remain independent. No textures, texture downloads, extra meshes, shadow maps, reflection buffers or post-processing passes are added. The seven world/chevron draw calls and geometry caps are unchanged; fragment shader math increases modestly. Physical-phone GPU cost remains unmeasured. Browser movement/offline/GPS, street-label and GPU chevron-occlusion checks pass.

v0.1.8 separates the neutral façade pigment from warm incident sunlight, adds a broad stone highlight, and reduces amber glass/haze tint. Buildings remain cool-neutral in shade instead of brown.

v0.1.9 precaches app-shell assets with a build-specific network URL and stores them under their canonical offline keys, preventing a newly installed shell from retaining stale HTML from the HTTP cache.

### OSM building styles (v0.1.10)

Seven procedural styles share the same mesh and shader: neutral, small home, apartments/residential, storefront, office, utility/warehouse, and civic. They vary window spacing/proportion, floor rhythm, glazing and simple wall treatment. Neutral pale materials and warm sunlight remain. Known homes use smaller spaced windows, civic façades narrow tall windows, and utility buildings broad minimally glazed walls. Tagged retail gets display glazing and a plain fascia on one nearby street-facing outer wall. A shop tag on apartments adds only the ground-floor frontage.

Classification runs once when the area is parsed. Explicit building type wins; building-use, shop, office and amenity tags can resolve generic buildings. Generic commercial does not imply office. For otherwise unspecified footprints, contained residential/retail/industrial land-use polygons provide a marked inference; only in residential context do height and footprint size distinguish a small home from a larger residential building. City names, wealth, demographics and address strings are not classifiers. Unknown or unsupported types stay neutral. Explicit unusual structures are not overridden by neighborhood inference.

Land-use polygons are included in the existing bounded live OSM area request, not downloaded per building. At most 128 polygons with 2,048 points each are used, including multipolygon components and excluding holes. The smallest matching polygon is preferred. Neighborhood inference uses the footprint-bounds center and can be wrong on a zoning boundary. Standalone shop POIs are not joined to buildings. Frontage checks at most 128 outer edges against 64 nearby road segments; ambiguous/distant or simplified footprints may omit the shopfront. Existing footprints are preserved; since v0.1.14 small rectangular homes carry an illustrative gable (see below) and small untagged footprints in residential context default to two storeys. No balconies, landmarks, occupants or business signs are invented.

Each building vertex adds two unnormalized bytes: style/frontage code and quantized floor height. At the 90,000-vertex cap this is 180,000 additional bytes per active buffer (CPU and GPU copies are separate). Chunk cache and worker transfer accounting include the attribute. There are no new textures, material batches, draw calls or per-frame classification. Land-use tags can increase source-response size, which remains capped at 8 MiB. More shader branches add some GPU work; physical-phone cost remains unmeasured.

Validation: 49 unit tests, a seven-style GPU fixture with unique rendered output, mixed-use frontage, browser movement/GPS/offline checks, streaming and chevron occlusion. The bundled snapshot yields 47 neutral, 26 residential, 28 retail-cued, three office, 13 utility and five civic buildings. These are visual classifications, not surveyed use guarantees. Run `npm run test:building-styles` with the dev server on port 5173.

Tag semantics: [OSM building](https://wiki.openstreetmap.org/wiki/Key:building), [building use](https://wiki.openstreetmap.org/wiki/Key:building:use), [land use](https://wiki.openstreetmap.org/wiki/Key:landuse).

### Driving-speed sensor rules (v0.1.11)

The 15 m/s plausibility gate was a walking constant applied to cars: with 1 Hz fixes it accepts at most 15 m/s plus twice the reported accuracy, so at 27 m/s a good receiver (±3–6 m) had three of every four fixes rejected as implausible and the fourth forced through as "recovered", a 108 m jump every 4 s that exceeded the 45 m snap threshold and teleported the camera. Better accuracy made it worse. The camera heading was also 100 % magnetometer, inside a steel car body.

Four additive rules in `src/sensors.js`, each derived from `coords.speed` and inert without it or below walking pace: the gate allows max(15 m/s, 1.5 × reported speed); the snap threshold is max(45 m, 3 × speed × fix interval); from 3 m/s the eased target is the last fix advanced along the course for up to 2 s (dead reckoning); and from 3 m/s the camera heading blends from compass toward course, fully at 7 m/s or when compass accuracy is reported worse than 25°. Manual mode, walking GPS and the bundled area behave exactly as before; the desktop Playwright fixes carry no speed and exercise the unchanged path.

### Overlay layout (v0.1.17)

No pill may sit on top of another, whatever the viewport. `src/layout.js` is a small pure resolver: anchored UI (brand and header buttons, area name, compass, minimap, bottom bar, footer, performance panel) are obstacles; the sun button, view-mode button, notice (with its progress strip), indoor pill and road-status line are placed in that priority order, and the street pill is placed per frame against the cached result. Each pill keeps its designed CSS position when that is free; otherwise it moves vertically to the nearest free slot in its own column (ties move down, away from the compass); only when no slot in the column can hold it does it shrink into the largest gap, never below 60 %. The resolver runs once per UI tick or layout change (about 5 Hz while moving, on notice/pill changes and on resize), not per frame; the street pill's per-frame step is a handful of rectangle tests against cached obstacles. The Performance diagnostics expose `layout.overlaps` (pairs of visible overlays that intersect) and `layout.fixedOverlaps`; both must be zero.

Validation: 80 unit tests (four new: free space keeps the designed position and ignores obstacles outside the column; nearest-slot moves below/above with tie-break and viewport clamping; shrink into the largest gap centred with the 60 % floor; overlap counting). The browser check asserts zero overlaps in the manual and GPS phone layouts and, in the Mebane context with the notice, indoor pill and street pill all visible, at 1440 × 900 (nothing moved), 390 × 844 (indoor pill moved below the notice at full size) and 390 × 600 (indoor pill shrunk to about 66 % because no slot fit). Screenshots `layout-phone.png` and `layout-short-phone.png`.

### Indoor hint (v0.1.16)

When an accepted GPS fix falls inside a loaded OSM footprint, an amber pill under the view-mode button says so — with a stated confidence. The worker answers each accepted fix (at most one per fix, ≤ 1 Hz) with the footprint containing the fix and how deep inside it the fix sits (distance to the nearest edge, holes included); `src/indoor.js` turns that into a verdict: depth of at least one accuracy radius → "You are probably inside a home" (HIGH CONFIDENCE); at least 0.3 radii → "You may be inside …" (LOW CONFIDENCE); shallower, or moving faster than 3 m/s, → nothing. The pill names the building when OSM does (`name`), otherwise its inferred style (a home, an apartment building, a shop building…), and hides after two consecutive fixes without a verdict so an edge does not flicker. A ±60 m fix inside a 10 m house is therefore never called "inside". Cost: a bounds scan plus one point-in-polygon in the worker per fix, one small message, one DOM update; no geometry, draw calls or per-frame work, and nothing leaves the device. This is a hint from GPS geometry and footprints, not indoor positioning: multipath near tall walls can place an outdoor fix inside a footprint and a courtyard fix outside one.

Validation: 76 unit tests (three new: edge depth with holes and bounds rejection; verdict gating by depth/accuracy/speed and building naming; the real Mebane fixture — the centre of `way/1179878853` is "probably inside a home" at ±4 m, "may be" at ±12 m, nothing at ±40 m, a road is outside, and `Lambs Chapel` is named). The worker test covers the `locate` message and frame check. The Mebane browser context starts at that house with a ±4 m fix, asserts the pill's text and HIGH CONFIDENCE label, then hides it after two ±40 m fixes, and confirms no verdict during the 27 m/s drive.

### Progress feedback (v0.1.15)

GPS acquisition and area loads had no visible progress: a first fix can take tens of seconds outdoors, and a live square is a multi-second download followed by parsing and geometry work, during which the pill said only "Downloading…". The worker now posts `progress` messages while a body streams (bytes read and the response's `Content-Length`, throttled to about every 120 ms), then `parsing` and `building` phases; `main.js` renders one task at a time inside the notice pill (`#progress`): a label, a bar and a tqdm-like line (`42 % · 1.20 / 2.85 MiB · 0.41 MiB/s · 00:03 · parsing OSM data`). The bar is determinate only while the bytes read stay within the declared `Content-Length`; OSM services usually compress JSON in transit, so the decoded count overtakes the header and the bar switches to an indeterminate sweep with the byte count and rate still shown. GPS acquisition shows an elapsed clock from the enabling tap to the first accepted fix, with the last rejected fix's accuracy and reason (for example "last fix ±120 m (too inaccurate, need ±60 m)"). Prefetches ahead of a car show as "Preparing the next area ahead". The road-package footer gains a two-pixel fill bar (completed / planned tiles) while downloading. The strip respects `prefers-reduced-motion` (a pulse instead of a sweep), exposes `role=progressbar` with `aria-valuenow` when determinate, and adds no per-frame work: the clock ticks at 4 Hz only while a task is visible.

Validation: 72 unit tests (four new: `progressFraction`'s Content-Length trust rule, the status-line wording, rate sampling and smoothing; and the worker's `progress` messages ordering downloading → parsing → building with monotonic byte counts, prefetches tagged as such, and a cache hit reporting only the build). Browser checks assert the strip is hidden once the bundled area is ready, visible with an elapsed clock between the GPS enabling tap and the first fix, visible with the "Downloading the OpenStreetMap area around you" label while a routed Overpass answer is deliberately held for 1.5 s, and hidden again once the area is live.

### Houses in tag-poor OSM (v0.1.14)

In a real 800 m square around Elizabeth Lane, Mebane, NC, 151 of 153 buildings are bare `building=yes` with no height, level, address or land-use context beyond two `landuse=residential` polygons. `height()` gave every one of them the 12 m generic default, and because the residential land-use rule compared that default against a 10 m threshold, "home" was unreachable for any untagged footprint: the square rendered as 85 four-storey "apartments" and 63 office-like "neutral" blocks. Four additive changes:

- **Height default with evidence.** `height(tags, {residential, area})` returns 6.5 m (two storeys) for a generic footprint of at most 250 m² in residential context; house-like types (`house`, `detached`, `semidetached_house`, `terrace` 7 m; `bungalow`, `cabin` 4 m; `garage`, `garages`, `shed` 3 m) have their own defaults; everything else keeps its previous value. `hasHeightTag` marks whether a height is evidence or a default, and the classifier receives `heightDefault`.
- **Footprint rule in residential land use, and a road-context fallback without it.** With the honest default the existing rule (`height ≤ 10 && area ≤ 250`) now yields "home" for small untagged footprints inside residential polygons (evidence `footprint inference`). Where no land-use polygon exists, a generic footprint of at most 250 m² with a default height and no shop/office/amenity tag, whose nearest non-footway road within 60 m is `residential`, `service`, `unclassified` or `living_street`, is a home — but only in a square whose generic footprints are mostly small (at least eight, at least 70 % under 250 m²). Downtown Los Angeles fails that prior (6.6 % small), so nothing there can change; the bundled snapshot classifies exactly as before (47 / 0 / 26 / 28 / 3 / 13 / 5) and the start view is pixel-identical.
- **Home façade.** Style 1 draws one row of narrower windows per 2.9 m floor, a front door in the first bay of the street-facing edge (the same nearest-street search the shopfront uses; code 16 + kind, distinct from the shopfront's 8 + kind), faint horizontal siding lines, flat dark panes without the sky tint and glint, and a darker roof.
- **Gable on small rectangular homes.** A home whose outer ring has four points and at most 250 m² gets a ridge along its longer axis at 0.29 × the short side (about 30°): two sloped quads and two vertical gable triangles, 18 vertices instead of 6, still within the per-building vertex estimate. Other footprints and styles keep flat roofs.

Mebane now yields 120 homes, 24 neutral, 4 apartments and 5 civic (the tagged church, chapel and places of worship); nothing is inferred as an office. These remain visual inferences from footprint size and street context, not surveyed use; the 250 m² footprint, 60 m reach, 70 % prior and 0.29 gable rise are documented defaults.

Validation: 68 unit tests (five new: height defaults and `hasHeightTag`; the residential land-use rule reachable with a default height while explicit tags win and homes get 2.9 m floors; the road-context fallback's every gate including street class, prior, height evidence, footprint size and commercial cues, plus `nearestRoadClass`; the real Mebane square ≥ 120 homes and 0 offices alongside the exact unchanged Los Angeles histogram and its 6,903 start-view vertices; gable geometry, normals, ridge height, door and shopfront codes, flat roofs for other shapes and styles, and 160 gabled homes under budget). `npm run test:building-styles` renders the home sample as a 14 × 12 m gabled house with a door and still finds seven distinct styles. The browser check adds a Mebane context: the fixture answers Overpass, the loaded square reports 120 homes / 0 offices with the small-footprint prior, and a 12 s drive north at 27 m/s accepts every fix with a maximum per-frame step of 1.20 m and no backwards motion. Before/after screenshots of the bundled Los Angeles start view differ in 0 of 1,296,000 pixels.

### Drive-friendly building squares (v0.1.13)

At 27 m/s the fixed 800 m square, re-fetched when the 180 m view radius touched its edge, was exhausted every 220 m — a fresh 166 KB Overpass download every eight seconds in a suburb, nothing cached, nothing prefetched, a flat 30 s hold after any failure (810 m of fog), and an immediate second request to the OSM API on a 429. Four additive changes in `src/world.worker.js`, `src/sensors.js` and `src/main.js`:

- **Session cache.** The worker keeps the last eight parsed squares (bounded to 16 MiB of source responses). A load whose fix is covered by a held square with the full 180 m margin reuses it with no request; the explicit **Refresh** button bypasses the cache. Driving back over the same road costs nothing.
- **Prefetch at the edge.** Above 3 m/s, when the remaining runway to the edge is under eight seconds of travel (at least 100 m), the next square is downloaded around the point eight seconds ahead and stored in the cache; the ordinary edge swap then hits the cache. Walkers keep the swap-at-the-edge behaviour.
- **Speed-sized, course-led square.** `liveSquare`: 400 m half-size at walking pace; above 3 m/s it grows 30 m per m/s to a 1,000 m cap and the centre leads the fix by six seconds of travel along the course. In Mebane at 60 mph that is one 2 km square about every minute instead of an 800 m square every eight seconds. Dense or oversized responses step down 1,000 → 400 → 250 m on Overpass.
- **Backoff and Retry-After.** A failed live load waits 30 s, doubling to a 5 min cap with ±20 % jitter, reset on success. 429/503 responses read `Retry-After` (seconds or HTTP date, 60 s if the header is absent or, as is common cross-origin, not exposed) and never fall through to the OSM API; a rate limit means slow down, not switch providers. 504 and Overpass timeout remarks try a smaller square first; only the smallest still-dense square gets one OSM API attempt, and other failures keep the original fallback.

Walking-pace fixes (or fixes without a speed) produce the same 800 m square centred on the fix, requested at the same moment as before, with the same single 500 m retry; the bundled Los Angeles box is preferred exactly as before.

Validation: 63 unit tests (eight new). `tests/world-worker.test.mjs` hosts the real worker in Node with a scripted `fetch`: one download per square then reuse for any covered fix, refresh bypass, prefetch then cache-hit swap, count and byte bounds with oldest-first eviction, 429 with numeric and date `Retry-After` and a bare 429 defaulting to 60 s with no OSM API call, and the 1,000 → 400 → 250 m step-down on 504 and timeout remarks. `tests/sensors.test.mjs` covers `liveSquare`, `edgeRunway`/`shouldPrefetch` and `retryDelay`. The 60 mph browser drive now asserts the prefetch fires while the bundled area still covers the fix, the edge swap reuses the 2 km square, and the whole 835 m drive costs exactly one Overpass request (three in v0.1.11–12); a new rate-limit context answers 429 with an exposed `Retry-After: 45`, and the app waits 45 s, keeps the bundled scene, sends no OSM API request and no second Overpass request during the hold.

### Road-cache churn at speed (v0.1.12)

At 27 m/s the 25 m maintenance threshold fired about once a second, and every call gunzipped, hashed and re-parsed the in-range multi-megabyte package (about 67 ms per call on a desktop CPU for a real 3.16 MB Mebane tile) and rewrote the plan record. Enabling GPS in a moving car also began the 69-tile, 5 s-spaced bulk plan immediately, so the footer read "downloading" for the first seven-plus minutes of a drive. `RoadCacheEngine` now keeps decoded packages per session (bounded to the in-range set, dropped on eviction, verified once), skips identical plan writes, and `main.js` spaces position updates by four seconds of travel above 5 m/s and holds the bulk plan while driving as described above. Walking behaviour, the 25 m threshold below 5 m/s, and packages already installed are unchanged.

Validation: 55 unit tests (two new: a counting store proves one `get()`/decode across five position updates 30 m apart, eviction beyond 300 m, re-decode on return, and seeding from a fresh download; the plan record is saved only on change). The 60 mph browser drive now starts already moving and asserts the hold engages, no GPS plan is created during the drive, and the Cache this area tap releases it. `npm run test:road-cache` passes unchanged. The per-call `view()` cost after this change was not re-measured on the real tile.

Validation for v0.1.11: 53 unit tests (four new: the 60 s / 1 Hz drive table at 27 m/s with 3, 5 and 6 m accuracy accepting 60 of 60 while the speedless baseline still accepts 15; snap scaling; dead reckoning limits; fusion weights and circular blend) and the 60 mph browser drive described above. In the recorded local run the drive sampled 2,019 frames with a maximum per-frame step of 1.64 m, no backwards motion, 31 of 31 fixes used, heading within 0.001° of the course against a ±30° compass, and three Overpass requests over 835 m. Physical in-car behaviour, real receiver speed/heading quality and magnetometer disturbance remain unmeasured.
