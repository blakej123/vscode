# Long Way Home

A bike-loop app for the Larchmont, NY area. Pick a distance, get loops on real roads, ride them with live GPS and spoken turns, rate them, and the next suggestions change to match.

Plain HTML, CSS and JavaScript with no build step, no accounts, no server and no API keys. The road network ships with the app, so it works offline once opened.

## Run it

```
cd long-way-home && python3 -m http.server 8000
```

Open http://localhost:8000. Live GPS on a phone needs HTTPS, so host the folder on any static host (GitHub Pages, Netlify, Cloudflare Pages), open it on the phone and choose Add to Home Screen.

## How it fits together

| File | Job |
|---|---|
| `engine.js` | Road graph, A* routing, loop finder, safety grading, turn list, GPS matching, taste model |
| `worker.js` | Runs the engine off the main thread |
| `map.js` | Offline vector map (Leaflet plus canvas tiles drawn from the same road data) |
| `recorder.js` | Live tracking: noise filtering, auto-pause, turn cues, off-route, crash recovery |
| `stats.js` | Everything on the Stats and Log tabs (periods, history, records), bests, local segments, GPX/TCX/FIT import, GPX export, sunset |
| `store.js` | Saves to the phone, or to the artifact database when opened inside Claude |
| `app.js`, `app.css` | Interface |

**Learning.** Each ride is scored on seven traits (quiet, water, green, car-free, climbing, flow, new roads). Star ratings and tags update a small Bayesian regression, and the result changes both how loops are routed and how they are ranked. Roads can also be marked love or avoid.

**Safety.** Parkways, highways and the fastest arterials are never used. Busy roads are heavily penalised and any stretch that remains is shown. This comes from road type, speed limit and surroundings in map data, not live traffic.

## Tests

```
node --test test/*.test.js
```

## Deploying

Merge to `main`; GitHub Pages serves it. Change `V` in `sw.js` every time, or phones keep the old version. Installed phones fetch the new version in the background and offer an Update button.

## Rebuilding the map data

`tools/build_data.py` turns Overture Maps extracts (transportation, base, places, divisions) and a stitched AWS Terrarium elevation grid into `data/roads.json` and `data/map.json`. Then run `node tools/build_segments.js`. To move the app to another area, change the bounding box at the top of the script.

## Data and licences

Roads, paths and land from © OpenStreetMap contributors (ODbL) through Overture Maps. Elevation from AWS Terrain Tiles (USGS and others). Leaflet (BSD-2). Overpass typeface (OFL).
