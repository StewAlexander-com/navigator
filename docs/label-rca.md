# Root-cause analysis: building labels (v0.1.44 → v0.1.47)

After v0.1.46 the labels worked, but four things were still wrong on the live site: one or two labels per view instead
of up to ten, a pill cut off at the window edge, a duplicated row in the card, and parts of the feature never seen in
a browser. Each was taken through "why?" until the answer stopped being a symptom. Seven passes; each pass used
evidence from the bundled Los Angeles square, the Mebane fixture or the live site, noted beside it.

## Pass 1: which buildings in view have no label?

Method: for five poses, list every building whose outline is inside the view within 200 m and what happened to its
label (Node, bundled Los Angeles square, v0.1.46 code).

Result: of 30 building-views, 12 were labelled on screen, 1 was picked but off screen, 16 were rejected and 1 had no
data in OpenStreetMap. So missing data explained 1 case in 30. The rest was the picker.

## Pass 2: why was each one rejected?

Method: the picker was given a trace that records a reason for every anchor it does not show.

| Reason | Cases | Example |
|---|---|---|
| Beyond its distance limit | 8 | Ronald Reagan Building, 133 m, plainly in view |
| Hidden behind another building | 4 | Los Angeles Times Building, 43 m tall, behind a 15 m garage |
| No wall "in view" though the outline was | 3 | Los Angeles Police Department, 135 m |
| No reason recorded (food/landmark path) | 1 | Vibiana |

## Pass 3: five whys on "few labels"

1. Why only one or two labels? Because most candidates were rejected or landed off screen.
2. Why rejected or off screen? Because the label point was chosen by fixed rules: a fixed list of walls, a fixed aim
   of 15° off centre, a fixed 39° cone, fixed distance limits per kind of label.
3. Why did fixed rules miss? Because none of them is what decides whether a label can be read: that is where the wall
   falls in the actual view, and the view differs by window. The half-width of the view is 16° on a phone, 18° in the
   800 × 1009 test window and 37° on a landscape desktop. A 39° cone admits points no phone can show.
4. Why did the picker not use the actual view? Because it was written as a plan-view (map) calculation and the camera
   lives in another module; nothing passed the field of view in.
5. Why was that not caught? Because the tests asserted what was picked, never that a picked label is on screen.

Root cause: the label decision was made in map space with constants, not in view space with the camera.

Fix: the picker takes the view's usable half-width. Each wall that faces the viewer is clipped to the view; a wall
qualifies by the angular width of its visible part (or by being within 9 m); the label goes at the middle of that
part. A picked label is therefore on screen by construction, and a test asserts it for three window shapes.

## Pass 4: five whys on "hidden behind another building"

1. Why was a 43 m tower hidden by a 15 m garage? Because line of sight was tested in plan only.
2. Why in plan only? Because labels sat at 2.4–5 m, where a plan test was a fair approximation for neighbours of
   similar height.
3. Why is it wrong now? Because v0.1.46 began naming tall buildings from far away, exactly the case where the part
   you see is above the roofs in between.
4. Why not test in three dimensions? Blockers carried no height.
5. Why not? They were added for a single nearby label, and nothing since had needed it.

Root cause: occlusion ignored height. Fix: blockers carry their height; the label rises up its wall until the sight
line clears the roof in between, and is hidden only if that would pass 1.2 m below its own roofline. Several points
along the visible part of a wall are tried, since a building in front can hide half a wall and leave the rest clear.

## Pass 5: five whys on the clipped pill and pills that vanish near the HUD

1. Why was "Rack it Back" cut off? Its centre was on screen but its box was not.
2. Why? The on-screen test checked a point with a 20 px margin, not the pill's box.
3. Why did other picked pills vanish? A pill that had to move more than 28 px to clear the HUD or the street pill was
   hidden, and far labels project onto the horizon line, which is where the street pill sits.
4. Why 28 px? It was chosen when there was one pill at a time, next to its wall.
5. Why is that wrong now? A wall is taller than 28 px on screen; a pill moved up the same wall still belongs to it.

Root cause: placement treated a pill as a point and its wall as a single height. Fix: the pill's centre slides
sideways to keep the whole box in the window, and a pill may move up as far as its building's roofline.

## Pass 6: five whys on the duplicated card row

1. Why "Type: Commercial" and "Building type: commercial"? One row comes from the label, one from the element's tags.
2. Why both? The card joins two lists and removed only a duplicate address.
3. Why only the address? It was the one duplicate seen when the card was written.
4. Why not general? There was no rule that a fact is shown once, only a special case.

Root cause: de-duplication by special case. Fix: a tag row whose value the card already shows is dropped.

## Pass 7: five whys on "not seen in a browser" and three deploys to get here

1. Why did v0.1.44, v0.1.45 and v0.1.46 each need a deploy to find the next fault? Nothing ran the app before merge.
2. Why not? Pull requests had no checks: tests and the build ran only on push to `main`, after the merge.
3. Why did the browser tests take guesswork? The page's diagnostics listed which labels were picked and shown, not
   why the others were not, and the first load after each deploy served the previous version from the service worker.
4. Why was the turn button "unresponsive"? The test clicked it; the controls act on press-and-hold. A test error.
5. Why were inferred labels never seen? No tested square has a qualifying run of house numbers, and the diagnostics
   did not say which kinds of label a square holds, so there was no way to look for one.

Root causes and fixes:

- No pre-merge check: `.github/workflows/checks.yml` runs `npm ci`, `npm test` and the build on every pull request.
- Diagnostics without reasons: `navigatorDiagnostics().labels` now reports the number of labels by kind in range,
  the view half-width, each pill's state (shown, off screen, no room on screen) and a count of unshown labels by reason.
- Stale first load: the service worker answers page loads network-first (cached page offline or after 2.5 s).
- Test method: browser checks hold keys (`ArrowLeft`, `ArrowRight`, `KeyW`) instead of clicking.

## Pass 8 (after v0.1.48): five whys on "no room on screen" in front of a wall

1. Why no label 17 m from a wall that fills the window? Its one candidate was marked "no room on screen".
2. Why no room? The label point projects onto a HUD button; the nearest free spot was 35 px lower.
3. Why not use it? A pill could move down at most 28 px.
4. Why 28 px? It dates from one pill beside its wall; v0.1.47 and v0.1.48 widened the limit upward only.
5. Why was that not caught before deploy? Placement lived in the per-frame DOM code, where no test could reach it.

Root cause: the limit was a pixel count, not the wall's extent, and the code was untestable where it lived.
Fix: `fitPill` (`src/layout.js`), a pure function over the wall's on-screen stretch, with the live case as a test.

## What the analysis did not change

- Residential streets seen along their length still show few labels on a phone: at a 16° half-width the houses beside
  you are outside the view and the ones ahead are slivers. Turn to face a row and they are labelled.
- A bare street name is not shown beyond 60 m, a type beyond 100 m, an inferred number beyond 120 m, an address
  beyond 150 m. These are choices, not findings.
- Inferred house numbers remain unseen on real data.
