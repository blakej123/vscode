# Long Way Home

A bike-loop app for the Larchmont, NY area. Pick a distance up to 100 miles and any towns to ride through, get loops on real roads, ride them with live GPS and spoken turns, rate them, and the next suggestions change to match.

Plain HTML, CSS and JavaScript with no build step and no server of its own. The road network ships with the app, so it works offline once opened.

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
| `recorder.js` | Live tracking: noise filtering, auto-pause, stopped time, spoken turns, off-route, crash recovery |
| `stats.js` | Everything on the Stats and Log tabs (periods, history, records), mile splits, bests, local segments, GPX/TCX/FIT and Apple Health import, GPX and FIT export, sunset |
| `store.js` | Saves to the phone, or to the artifact database when opened inside Claude |
| `cloud.js`, `firestore.rules` | The online copy, and the rule that keeps each person to their own |
| `voice.js`, `voice/` | The app's own voice: recorded phrases and road names, joined on the phone |
| `app.js`, `app.css` | Interface |

**Learning.** Each ride is scored on seven traits (quiet, water, green, car-free, climbing, flow, new roads). Star ratings and tags update a small Bayesian regression, and the result changes both how loops are routed and how they are ranked. Roads can also be marked as a favorite or one to avoid: tap the heart on the map, then a road (stored as `love` and `avoid`).

**Coverage.** Westchester and Putnam, Fairfield County out to Westport and Danbury, and the Bronx. City Island is included by hand, because the source marks its one main road closed (`OPEN` in the builder). Beyond the original core area, dead-end streets are left out to keep the download small.

**Finding loops.** Each search leans toward one side of town and the three suggestions head different ways; the lean fades as ratings come in. A turn costs about as much as riding an extra quarter mile, so loops stay on one road when they can. When areas are picked, every loop must touch each one, or the app says how many miles that needs.

**Pins.** Drop a pin and the ride is set to the length it takes to get there and come home a different way.

**Missed turns.** The app finds the least bother to get back onto the loop farther along. Change course overrides it at any time: carry on his own way, go to a pin, go home, return to the first loop, or drop directions. A chosen course stays until it is changed.

**Stops.** Time stopped or paused counts toward total time and is shown on its own. Average speed and mile splits use moving time only.

**Voice.** Turns are spoken ahead of the turn and again at it. Everything the app can say was recorded once with Kokoro, a neural voice too heavy to run on a phone during a ride: about 1,000 set phrases (`voice/core.bin`, installed with the app) and every road name on the map, in packs of neighbouring roads (`voice/0.bin` and up; a name used in two or three towns is in each town's pack). `voice.js` turns a sentence into clips and joins them. Names near home are fetched after the app opens, and names on and within about a kilometre of a route when the ride starts (about 6 MB for an 8-mile ride, an estimated 16 MB for 40); they stay on the phone. A name that isn't there yet is left out: "In 500 feet, turn left." A new kind of sentence needs a new recording, or it falls back to the phone's voice; `test/voice.test.js` catches that.

**Music.** Safari's own speech stops music and audiobooks and doesn't hand the sound back, so on iPhones the clips play as `transient` audio, which mixes with other apps. Safari gives web pages no way to turn the other app down meanwhile. iPhones with "Talk over music and audiobooks" off, or too old to mix, use the phone's voice. The app has to be open with the screen on; a locked phone stops both speech and GPS. Phones suspend web pages when locked, so Pocket mode stands in for locking: a black screen that ignores touches while the app stays in front. Tracking with the phone truly locked would need a native app.

**No location, no pretending.** If location is refused when a ride starts, the ride doesn't start; a full page says so and how to fix it (`gate` in `app.js`). A timer-only ride has to be chosen. If GPS is refused or missing later, the ride is kept, a red bar with a Fix button appears, speed shows a dash instead of 0, and after a minute it says so out loud. Safari keeps a No until the page is loaded again, and after two it refuses by itself for 24 hours from the last try, so "Ask me again" reloads the app and brings the same ride back.

**Saving.** A ride goes into the log the moment it ends, with nothing to press. Stars, tags and notes added on the next screen save themselves. With little or no GPS the time is kept and the miles can be typed in later. Only a start-and-stop under two minutes that covered less than about 1,000 feet is dropped. 

**Uploading.** Optional, set up under You. Once on, rides, favorites and settings are copied to a private Firebase database by themselves, a couple of seconds after each change, and catch up when signal returns. The phone's version always wins. Anything missing from the phone is brought back, never erased online; only the 30-day clear-out of a deleted ride, or removing a favorite or saved loop, erases it there. It's a backup, not a live link: changing the same ride on two phones doesn't merge.

**Deleting.** Only from a ride's page in the Log, and it takes three presses: Delete, then two questions. The screen after a ride has no delete button. A deleted ride is only marked `gone`: it leaves the log and every total, waits under Recently deleted at the bottom of the Log for 30 days, and is erased the next time the app opens after that.

**Apple Health.** A web page cannot read or write Health directly. In: Health's own Export All Health Data makes an `export.zip`, which the app reads on the phone, taking cycling workouts that have a route. Out: each ride downloads as a FIT file, which needs an importer app from the App Store to get into Health.

**Safety.** Parkways, highways, main roads posted 45 or more and anything posted 50 or more are never used. Busy roads are heavily penalised and any stretch that remains is shown. This comes from road type, speed limit and surroundings in map data, not live traffic.

## Tests

```
node --test test/*.test.js
```

## Setting up uploading

Nothing about the database goes in this repository. Menu names in Firebase may have moved.

1. At console.firebase.google.com, create a project.
2. Firestore Database: create a database in production mode. In its Rules tab, paste `firestore.rules` and publish.
3. Authentication: turn on Email/Password, then add the one user under Users.
4. Authentication, Settings, User actions: turn off sign-up, so nobody else can make an account.
5. Project settings, Your apps: add a web app and copy the `firebaseConfig` block.
6. On the phone, in the Home Screen app: You, Turn on uploading. Paste the block and sign in.

## Deploying

Merge to `main`; GitHub Pages serves it. Change `V` in `sw.js` every time, or phones keep the old version. Installed phones fetch the new version in the background and offer an Update button.

## Rebuilding the map data

`tools/build_data.py` turns Overture Maps extracts (transportation, base, places, divisions) and a stitched AWS Terrarium elevation grid into `data/roads.json` and `data/map.json`. Then run `node tools/build_segments.js`. To move the app to another area, change the bounding box at the top of the script (and `BOX` in `map.js`).

## Recording the voice

`tools/build_voice.py` records the phrases and names, then packs them; how to set it up is at the top of the file. It takes about two hours, skips anything already in its work folder, and needs running again after `data/roads.json` changes. The `SAY` list holds local names the dictionary gets wrong.

## Data and licences

Roads, paths and land from © OpenStreetMap contributors (ODbL) through Overture Maps. Elevation from AWS Terrain Tiles (USGS and others). Leaflet (BSD-2). Overpass typeface (OFL). Voice recorded with Kokoro (Apache 2.0, see `voice/NOTICE`).
