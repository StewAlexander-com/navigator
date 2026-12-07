# House numbers: sources, scores and what is still weak (v0.1.50)

A building without a house number is counted as a weakness. This note records where numbers can come from, how
each source was checked, and the score before and after.

## The score

Per building (sheds, garages and anything under 30 m² are not counted):

| What is known | Weakness |
|---|---|
| A number from OpenStreetMap (the building's tags, or an address node on it) | 0 |
| A number from an address register point on the building | 0 |
| A number from the nearest register point, beside the building (marked "approx") | 0.25 |
| A number inferred from the neighbours' run (marked "inferred") | 0.4 |
| Only the street it fronts | 0.8 |
| Nothing | 1 |

An area's score is the mean as a percentage; lower is better. `navigatorDiagnostics().labels.addresses` reports it
for the loaded area, with the count by source and, for each register dataset, whether it was used and why not.

## Sources surveyed

| Source | Coverage | Reachable from a browser | Used |
|---|---|---|---|
| OpenStreetMap tags and address nodes | World, uneven | Yes | Yes, first |
| Overture Maps addresses theme (PMTiles on a public bucket) | 41 countries, over 475 million points, from 175-odd registers: US National Address Database, France BAN, Dutch BAG, Australia G-NAF and others | Yes: range requests, no key | Yes, where OSM numbers under 90 % of a square |
| US National Address Database, direct ArcGIS service | US, partial | A bounding-box query timed out twice (9 s and 25 s) | No; the same data arrives through Overture |
| AddressNC (North Carolina) ArcGIS service | North Carolina | Yes, about 150 ms | No; same county data as the NAD. A candidate if fresher NC data is wanted |
| France BAN reverse API | France | Yes | No; one point per request, and BAN arrives through Overture |
| Nominatim reverse | World | Yes | Only on tap, one building at a time, as its usage policy requires |
| UK, Bavaria | No open register found | – | – |

Overture's files carry a postcode and postal city with each point, so the card can show the mailing form of an
address ("Postal: MEBANE 27302").

## Measurements

Thirteen 600 m squares, measured on 2026-12-07 by loading this branch's own `src/overture.js` and `src/addresses.js`
into a browser on the live site and running them on the OSM API's buildings and Overture's current release
(2026-11-18.0). Neighbour and street inference were switched off, so the score here counts house numbers only.

| Square | Buildings | Numbered before → after | Weakness before → after | Register, and its check against OSM |
|---|---|---|---|---|
| Mebane NC, Elizabeth Lane | 94 | 1 % → 79 % | 98.9 → 22.3 | National Address Database; nothing in OSM to check against |
| Mebane NC, downtown | 149 | 20 % → 85 % | 79.9 → 15.8 | National Address Database; agrees on 24 of 27 |
| Katy TX (Houston suburb) | 103 | 4 % → 66 % | 96.1 → 41.5 | National Address Database; half its numbers are from points beside the house |
| Sydney, Marrickville | 373 | 17 % → 86 % | 82.6 → 16.5 | au/countrywide (G-NAF); 46 of 48 |
| Los Angeles, downtown | 97 | 65 % → 91 % | 35.1 → 9.3 | us/ca/los_angeles; 35 of 45 |
| Paris 11e | 616 | 88 % → 90 % | 11.7 → 10.1 | fr/75 (BAN); 481 of 503 |
| Utrecht | 1,204 | 92 % → 93 % | 7.9 → 7.4 | BAG; 1,054 of 1,100. The app would not fetch here (OSM is over 90 %) |
| Toronto, The Annex | 523 | 96 % → 96 % | 3.6 → 3.6 | ca/countrywide; refused, 19 of 59 |
| São Paulo, Vila Madalena | 808 | 43 % → 43 % | 56.6 → 56.6 | br/sp; refused, 31 of 62 |
| Mexico City, Roma Norte | 621 | 21 % → 21 % | 78.9 → 78.9 | mx/countrywide; refused, 11 of 45 |
| Tokyo, Setagaya | 957 | 1 % → 6 % | 99.3 → 95.7 | jp/tokyo; few points, block-and-lot numbers, all marked approximate |
| London, Walthamstow | 1,037 | 66 % → 66 % | 33.6 → 33.6 | no register |
| Munich, Schwabing | 477 | 80 % → 80 % | 20.3 → 20.3 | no register |
| **Mean of the thirteen** | | | **54.2 → 31.7** | |

Downloads ranged from 59 KiB (Tokyo) to 3 MiB (Utrecht, four tiles); no tile was over the caps.

## Is a register right? Checked against OpenStreetMap

The last column above is the check: of the buildings that have a number in OSM and a register point on them, how
many agree. Registers at 78 % and above are used. The three under 50 % (Canada, Brazil, Mexico) place points along
the street rather than on buildings, so a point lands on the wrong house about as often as the right one; they are
refused. The app repeats the check in every square: a dataset with at least 12 buildings in common with OSM must
agree on 60 % of them. With fewer, those three families are refused outright; four families measured at 90 % or
better (NAD, BAG, G-NAF, BAN) are taken at their word; any other dataset whose points mostly miss the footprints has
every number marked approximate.

Points beside a building, not on it, are checked separately and the same way: Paris 11 of 12, Sydney 4 of 4,
Katy 2 of 2, Los Angeles 2 of 5, Mebane 1 of 3. Too few to trust; they are marked "approx" and the tap check remains.

One square per register is thin evidence. The check runs live in every square precisely because of that.

## What is still weak

- **No open register:** the UK, parts of Germany, most of Asia, Africa and Latin America. OSM plus the neighbour
  inference is all there is.
- **Loosely placed registers:** Canada, Brazil, Mexico. Refused rather than shown wrong.
- **Japan:** addresses are by block and lot, not by street; the register has few points and they rarely sit on a
  building.
- **Large lots:** in Katy the points sit at the parcel or the drive, up to 60 m from the house; only those within 30 m
  and clearly nearest one building are used.
- **Not fetched:** the bundled Los Angeles demo stays offline-first and makes no register request; squares larger
  than walking size; tiles over 6 MiB or squares over 12 MiB of tiles (Utrecht's four tiles are 16 MiB).
- **Approximate numbers have little evidence:** 20 of 26 beside-the-building numbers agreed with OSM across five
  squares. They are marked "approx" and the tap check remains.
