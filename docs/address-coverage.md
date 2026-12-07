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

Twelve 600 m squares, measured in the browser on the live site on 2026-12-07 with a prototype of the rule (a register
point within 2 m of a footprint, then the nearest building within 25 m). Share of addressable buildings with a
house number:

| Square | Buildings | OSM only | + register on the building | + nearest | Register |
|---|---|---|---|---|---|
| Mebane NC, Elizabeth Lane | 94 | 1 % | 81 % | 82 % | National Address Database |
| Mebane NC, downtown | 149 | 20 % | 91 % | 92 % | National Address Database |
| Los Angeles, downtown | 97 | 65 % | 93 % | 93 % | us/ca/los_angeles |
| Katy TX (Houston suburb) | 103 | 4 % | 47 % | 70 % | National Address Database |
| Sydney, Marrickville | 373 | 17 % | 85 % | 86 % | au/countrywide |
| Paris 11e | 616 | 88 % | 89 % | 90 % | fr/75 |
| Utrecht | 1,204 | 92 % | 96 % | 96 % | BAG |
| Toronto, The Annex | 523 | 96 % | 97 % | 97 % | ca/countrywide |
| São Paulo, Vila Madalena | 808 | 43 % | 50 % | 52 % | br/sp |
| Mexico City, Roma Norte | 621 | 21 % | 49 % | 53 % | mx/countrywide |
| Tokyo, Setagaya | 957 | 1 % | 6 % | 7 % | jp/tokyo |
| London, Walthamstow | 1,037 | 66 % | 66 % | 66 % | none |
| Munich, Schwabing | 477 | 80 % | 80 % | 80 % | none |

## Is a register right? Checked against OpenStreetMap

Where a building has a number in OSM and a register point on it, do they agree?

| Square | Register | Agree | |
|---|---|---|---|
| Paris 11e | fr/75 (BAN) | 511 of 536 (95 %) | used |
| Sydney | au/countrywide (G-NAF) | 48 of 51 (94 %) | used |
| Mebane downtown | National Address Database | 28 of 30 (93 %) | used |
| Utrecht | BAG | 1,000 of 1,105 (90 %) | used |
| Los Angeles | us/ca/los_angeles | 40 of 56 (71 %) | used; the misses look like large buildings with several addresses, not checked one by one |
| São Paulo | br/sp | 46 of 134 (34 %) | refused |
| Toronto | ca/countrywide | 44 of 144 (31 %) | refused |
| Mexico City | mx/countrywide | 20 of 66 (30 %) | refused |

The three refused registers place points along the street rather than on buildings, so a point lands on the wrong
house more often than the right one. The app repeats this check in every square: a dataset with at least 12
overlapping buildings must agree on 60 % of them. With fewer, those three dataset families are refused outright,
and any other dataset whose points mostly miss the footprints has every number marked approximate.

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
- **Approximate numbers have little evidence:** 6 of 11 nearest-point numbers agreed with OSM across Paris, Sydney
  and Los Angeles. They are marked "approx" and the tap check remains.
