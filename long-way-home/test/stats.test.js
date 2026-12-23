'use strict';
const test = require('node:test'), A = require('node:assert/strict'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const S = require('../stats.js'), X = require('../engine.js');
const MI = X.MI, H = 36e5, D = 864e5, SEG = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/segments.json')));
const at = (y, m, d, h = 9) => new Date(y, m - 1, d, h).getTime(), NOW = at(2026, 6, 17, 18);        // a Wednesday
let n = 0; const ride = (date, mi, o = {}) => ({ id: 'r' + ++n, name: 'Ride ' + n, date, meters: mi * MI, movingMs: mi / 11 * H, elapsedMs: null, up: mi * 12, rating: 4, tags: [], line: '', t: null, source: 'manual', ...o });
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} vs ${b}`);
/* walk a line at constant speed, one point a second, with repeatable GPS noise: ±noise/4 m jitter on a slow ±noise m drift */
let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
function gps(pts, mps, noise = 0, date = NOW) {
  const p = [], t = []; let c = 0, L = X.lineLen(pts), s = 0, da = 0, db = 0, i = 1, run = 0;
  for (; s <= L; s += mps, c++) { while (i < pts.length - 1 && run + X.dist(pts[i - 1], pts[i]) < s) run += X.dist(pts[i - 1], pts[i++]); da = .985 * da + rnd() * noise * .3; db = .985 * db + rnd() * noise * .3; const f = (s - run) / (X.dist(pts[i - 1], pts[i]) || 1); p.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f + (da + rnd() * noise / 2) / 110950, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f + (db + rnd() * noise / 2) / 84000]); t.push(c); }
  return { id: 'g' + ++n, name: 'gps', date, meters: L, movingMs: c * 1000, up: 20, rating: 4, line: X.encodeLine(p), t: S.encodeTimes(t), source: 'gps' };
}
const extend = (pts, m = 400) => { const a = pts[0], b = pts[pts.length - 1], k = m / 111000; return [[a[0] - k, a[1] - k], ...pts, [b[0] + k, b[1] + k]]; };

test('summary: periods, comparison, streaks', () => {
  const rs = [ride(at(2026, 6, 15), 10), ride(at(2026, 6, 14), 7), ride(at(2026, 6, 9), 5), ride(at(2026, 6, 13), 8), ride(at(2026, 6, 2), 6), ride(at(2026, 5, 6), 9), ride(at(2025, 7, 1), 30)], s = S.summary(rs, NOW);
  near(s.week.miles, 10, .001); A.equal(s.week.rides, 1); near(s.lastWeek.miles, 20, .001); near(s.lastWeekSoFar.miles, 5, .001); near(s.vsLastWeek, 5, .001);   // Sunday belongs to last week
  near(s.month.miles, 36, .001); near(s.year.miles, 45, .001); near(s.all.miles, 75, .001); A.equal(s.streak.current, 3); A.equal(s.streak.best, 3); near(s.longest.miles, 30, .001); near(s.week.hours, 10 / 11, .001);
  const e = S.summary([], NOW); A.equal(e.all.rides, 0); A.equal(e.longest, null); A.equal(e.streak.current, 0);
});
test('a streak survives until the current week is over, then breaks', () => {
  const rs = [ride(at(2026, 6, 10), 5), ride(at(2026, 6, 3), 5)]; A.equal(S.summary(rs, NOW).streak.current, 2); A.equal(S.summary(rs, at(2026, 6, 24)).streak.current, 0); A.equal(S.summary(rs, at(2026, 6, 24)).streak.best, 2);
});
test('weekly buckets hold across DST and new year', () => {
  const w = S.weekly([ride(at(2025, 12, 31), 4), ride(at(2026, 1, 4, 23), 6)], at(2026, 1, 8), 4); A.equal(w.length, 4); near(w[2].miles, 10, .001); A.equal(w[2].label, 'Dec 29'); A.equal(w[3].rides, 0);
  for (const x of S.weekly([], at(2026, 3, 20), 52)) { const d = new Date(x.start); A.equal(d.getDay(), 1); A.equal(d.getHours(), 0); }
});
test('goal progress', () => {
  const p = S.progress([ride(at(2026, 6, 15), 10)], 25, NOW); near(p.left, 15, .001); near(p.pct, .4, .001); A.equal(p.daysLeft, 5); A.match(p.text, /15 mi to go, 5 days left/); A.ok(S.progress([ride(at(2026, 6, 15), 30)], 25, NOW).done); A.equal(S.progress([], 0, NOW).text, '');
});
test('pace: prior, learning, outliers', () => {
  near(S.pace([], NOW).mph, 11, .15); const mk = (v, k) => Array.from({ length: k }, (_, i) => ride(NOW - i * 3 * D, 10, { movingMs: 10 / v * H, up: 400 / 3.28 }));
  const f = S.pace(mk(14, 10), NOW); near(f.mph, 14, .6); A.equal(f.n, 10); near(S.pace([...mk(14, 10), ride(NOW, 10, { movingMs: 2.4 * H }), ride(NOW, 10, { movingMs: .42 * H })], NOW).mph, 14, .8);
  A.ok(S.pace(mk(14, 1), NOW).mph < 12.5); A.ok(f.minutesFor(10 * MI, 300) > f.minutesFor(10 * MI, 0)); A.equal(S.pace([ride(NOW, 100, { movingMs: H })], NOW).n, 0);
});
test('next ride suggestion', () => {
  A.equal(S.nextStep([], NOW).miles, 8); const g = (...a) => S.nextStep(a.map(([d, mi, o]) => ride(NOW - d * D, mi, o)), NOW);
  const up = g([10, 10], [4, 14]); A.equal(up.kind, 'step'); A.equal(up.miles, 15); const lay = g([50, 20], [40, 18]); A.equal(lay.kind, 'ease'); A.equal(lay.miles, 14); A.match(lay.reason, /6 weeks/);
  A.equal(g([9, 12], [1, 20]).kind, 'easy'); A.ok(g([9, 12], [3, 20, { tags: ['Too long'] }]).miles < 20); A.equal(g([4, 9]).kind, 'hold'); for (const d of [0, 5, 20, 45, 400]) A.ok(g([d, 1], [d, 90]).miles <= 60);
});
test('records and best splits', () => {
  const slow = gps([[40.9, -73.8], [41.0, -73.8]], 4), fast = gps([[40.9, -73.8], [41.05, -73.8]], 6), r = S.records([ride(at(2026, 6, 1), 40), slow, fast]);
  near(r.longest.miles, 40, .01); A.equal(r.fastest.id, fast.id); A.equal(r.splits[5].id, fast.id); near(r.splits[5].seconds, 5 * MI / 6, 6); near(r.splits[10].mph, 6 * 3600 / MI, .1); A.equal(r.splits[20], null); A.equal(S.records([]).longest, null);
});
test('a GPS jump cannot produce a record split', () => {
  const p = [], t = []; for (let i = 0; i < 700; i++) { p.push([40.9 + i * 4 / 110950 + (i > 350 ? .09 : 0), -73.8]); t.push(i); }
  A.equal(S.fastest({ line: X.encodeLine(p), t: S.encodeTimes(t) }, 5 * MI), null);
});
test('segments file is sane', () => {
  A.ok(SEG.length >= 25); A.equal(new Set(SEG.map(s => s.id)).size, SEG.length); A.equal(new Set(SEG.map(s => s.name)).size, SEG.length);
  for (const s of SEG) { near(X.lineLen(X.decodeLine(s.line)), s.meters, 3); A.ok(s.meters >= .29 * MI && s.meters <= 2.52 * MI, s.name); if (s.kind === 'climb') A.ok(s.up > 11, s.name); }
});
test('every segment is timed through noise, only in its own direction', () => {
  for (const s of SEG) {
    const p = X.decodeLine(s.line), r = gps(extend(p), 5, 12), e = S.segmentEfforts(r, [s]); A.equal(e.length, 1, s.name); near(e[0].seconds, s.meters / 5, 5 + s.meters * .012, s.name); near(e[0].mph, 11.18, 1.2, s.name);
    A.equal(S.segmentEfforts(gps(extend(p.slice().reverse()), 5, 12), [s]).length, 0, 'reverse ' + s.name); A.equal(S.segmentEfforts(gps(p.slice(0, Math.ceil(p.length / 2)), 5), [s]).length, 0, 'half ' + s.name);
  }
});
test('leaderboard, repeats and untimed counts', () => {
  const s = SEG.find(x => x.kind === 'climb'), p = extend(X.decodeLine(s.line)), a = gps(p, 4, 8, NOW - 9 * D), b = gps(p, 5, 8, NOW), c = { ...gps(p, 5, 0, NOW - D), t: null, source: 'plan' }, lap = gps([...p, [p[0][0] - .004, p[0][1] + .01], ...p], 5, 5, NOW - 2 * D);
  const l = S.leaderboard([b, a, c, lap], SEG).find(x => x.id === s.id); A.equal(l.count, 5); A.equal(l.timed, 4); A.equal(l.recent.rideId, b.id); A.ok(l.best.seconds < s.meters / 4 - 5); A.equal(S.timesRidden([c], SEG)[s.id], 1); A.equal(S.segmentEfforts(c, SEG).length, 0);
});
test('milestones are true and specific', () => {
  const txt = (b, r, s) => S.milestones(b, r, s).map(m => m.text); A.deepEqual(txt([], ride(NOW, 8)), ['First ride logged']);
  const b = [ride(at(2026, 6, 2), 12), ride(at(2026, 6, 9), 14), ride(at(2026, 6, 10), 9)], m = txt(b, ride(NOW, 21, { up: 400 })); for (const k of ['Longest ride yet', 'First logged ride over 20 miles', '3 weeks in a row', 'Most climbing yet', 'Fastest average yet']) A.equal(m.includes(k), k !== 'Fastest average yet', k);
  A.deepEqual(txt([...b, ride(at(2026, 6, 16), 9)], ride(NOW, 5, { up: 1 })).filter(x => /row|Longest|Most|over/.test(x)), []); const again = ride(NOW, 8); A.ok(!txt([...b, again], again).includes('Longest ride yet'));
  const s = SEG.find(x => x.kind === 'climb'), p = extend(X.decodeLine(s.line)), g = [4, 4.5, 5].map((v, i) => gps(p, v, 0, NOW - (i + 2) * 8 * D)); A.ok(txt(g, gps(p, 5.6, 0), SEG).includes(`Your best on ${s.name}`)); A.ok(txt(g, gps(p, 4.75, 0), SEG).includes(`2nd fastest on ${s.name}`)); A.ok(!txt(g, gps(p, 3, 0), SEG).some(x => x.includes(s.name)));
});

/* ---------- files ---------- */
const T0 = Date.UTC(2026, 5, 14, 13, 0, 0), bytes = s => new TextEncoder().encode(s).buffer, iso = i => new Date(T0 + i * 1000).toISOString();
test('GPX in: segments, prefixes, odd attribute order, entities', async () => {
  const [r] = await S.parseFile('x.gpx', `<?xml version="1.0"?><gpx version="1.1"><metadata><name>meta</name></metadata><!-- <trkpt lat="1" lon="1"/> --><trk><name><![CDATA[Rye & back]]></name><trkseg><trkpt lon='-73.75' lat='40.93'><ele>12.5</ele><time>${iso(0)}</time></trkpt></trkseg><trkseg><trkpt lat="40.94" lon="-73.75"><ele>14</ele><time>${iso(90)}</time></trkpt></trkseg></trk></gpx>`);
  A.equal(r.name, 'Rye & back'); A.deepEqual(r.points, [[40.93, -73.75], [40.94, -73.75]]); A.deepEqual(r.times, [0, 90]); A.equal(r.date, T0); A.deepEqual(r.ele, [12.5, 14]);
  const [q] = await S.parseFile('sunday_loop.gpx', '<gpx:gpx xmlns:gpx="x"><gpx:rte><gpx:rtept lat="40.9" lon="-73.7"/><gpx:rtept lat="40.91" lon="-73.7"/></gpx:rte></gpx:gpx>'); A.equal(q.points.length, 2); A.equal(q.times, null); A.equal(q.date, null); A.equal(q.name, 'sunday loop');
});
test('TCX in, gzipped, skipping points with no position', async () => {
  const pt = (i, pos) => `<Trackpoint><Time>${iso(i)}</Time>${pos ? `<Position><LatitudeDegrees>${40.93 + i / 1e4}</LatitudeDegrees><LongitudeDegrees>-73.75</LongitudeDegrees></Position>` : ''}<AltitudeMeters>${10 + i}</AltitudeMeters></Trackpoint>`;
  const x = `   <?xml version="1.0"?><TrainingCenterDatabase xmlns="u"><Activities><Activity Sport="Biking"><Id>${iso(0)}</Id><Lap><Track>${pt(0, 1)}${pt(1, 0)}${pt(2, 1)}${pt(5, 1)}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
  for (const d of [x, bytes(x), zlib.gzipSync(x)]) { const [r] = await S.parseFile('12345.tcx.gz', d); A.equal(r.points.length, 3); A.deepEqual(r.times, [0, 2, 5]); A.equal(r.name, ''); }
});
function fit(big) {                                // course name, dev field, enhanced altitude, missing fix, compressed timestamps
  const b = [], E = T0 / 1000 - 631065600, SC = 2 ** 31 / 180, le = (v, k) => { const o = []; for (let i = 0; i < k; i++) o.push(v / 2 ** (8 * i) & 255); return o; }, u = (v, k) => big ? le(v >>> 0, k).reverse() : le(v >>> 0, k), a = big ? 1 : 0;
  b.push(0x43, 0, a, ...u(31, 2), 1, 5, 8, 7, 0x03, ...'Old Put\0'.split('').map(c => c.charCodeAt(0)));
  b.push(0x60, 0, a, ...u(20, 2), 5, 253, 4, 0x86, 0, 4, 0x85, 1, 4, 0x85, 3, 1, 2, 78, 4, 0x86, 1, 7, 3, 0);
  const rec = (i, la, lo) => b.push(0, ...u(E + i, 4), ...u(la, 4), ...u(lo, 4), 120, ...u((20 + 500) * 5, 4), 9, 9, 9);
  rec(0, 40.93 * SC, -73.75 * SC); rec(3, 0x7fffffff, 0x7fffffff); rec(4, 40.931 * SC, -73.75 * SC);
  b.push(0x41, 0, a, ...u(20, 2), 2, 0, 4, 0x85, 1, 4, 0x85); for (const s of [10, 33, 50]) b.push(0x80 | 1 << 5 | (E + s) & 31, ...u((40.931 + s / 1e4) * SC, 4), ...u(-73.75 * SC, 4));
  return Uint8Array.from([14, 0x20, 0, 0, ...le(b.length, 4), ...'.FIT'.split('').map(c => c.charCodeAt(0)), 0, 0, ...b, 0, 0]);
}
test('FIT in: both byte orders, developer fields, compressed timestamps', async () => {
  for (const big of [false, true]) for (const d of [fit(big), fit(big).buffer, zlib.gzipSync(fit(big))]) { const [r] = await S.parseFile('ride.fit', d); A.equal(r.name, 'Old Put'); A.equal(r.date, T0); A.deepEqual(r.times, [0, 4, 10, 33, 50]); near(r.points[0][0], 40.93, 1e-6); near(r.points[4][0], 40.936, 1e-6); near(r.points[4][1], -73.75, 1e-6); }
  const cut = fit(false).slice(0, -20); A.ok((await S.parseFile('cut.fit', cut))[0].points.length >= 2);
  await A.rejects(S.parseFile('x.fit', fit(false).slice(0, 40)), /damaged/);
});
test('bad files get plain-language errors', async () => {
  for (const [d, re] of [['', /empty/], [new ArrayBuffer(0), /empty/], ['hello', /GPX, TCX or FIT/], ['<kml></kml>', /KML/], [bytes('PK\x03\x04aaaaaaaaaaaa'), /zip/], ['<gpx></gpx>', /no GPS track/], [Uint8Array.from([0x1f, 0x8b, 1, 2, 3]), /damaged/]]) await A.rejects(S.parseFile('f', d), e => e.friendly && re.test(e.message));
});
test('GPX out round-trips', async () => {
  const r = { ...gps([[40.93, -73.75], [40.95, -73.75]], 5, 0, T0), name: 'Tom & "Al" <loop>\u0001', prof: { d: [0, 1000, 2200], z: [5, 25, 10] }, cues: [{ t: 'start', name: 'Elm', d: 0, at: [40.93, -73.75] }, { t: 'right', name: 'Oak & 1st', d: 800, at: [40.94, -73.75] }, { t: 'slight left', name: '', d: 900, at: [40.941, -73.75] }] }, x = S.toGPX(r);
  A.ok(x.indexOf('<wpt') < x.indexOf('<trk>')); A.match(x, /Turn right onto Oak &amp; 1st/); A.match(x, /<name>Slight left<\/name>/); A.ok(!x.includes('\u0001'));
  const [q] = await S.parseFile('o.gpx', x); A.equal(q.name, 'Tom & "Al" <loop>'); A.equal(q.date, T0); A.deepEqual(q.times, S.decodeTimes(r.t)); near(Math.max(...q.ele), 25, .5); A.equal(X.encodeLine(q.points), r.line); A.ok(!S.toGPX({ name: 'a', line: r.line }).includes('<time>'));
});
test('timing: stops and spikes', () => {
  const p = [], t = []; for (let i = 0; i < 300; i++) { p.push([40.9 + Math.min(i, 100) * 5 / 110950 + Math.max(0, i - 200) * 5 / 110950, -73.8]); t.push(i); } p[50] = [40.95, -73.8];
  const q = S.timing(p, t); A.equal(q.elapsedMs, 299000); near(q.movingMs, 198000, 4000); near(q.maxMph, 11.2, .6); A.equal(S.timing(p, null).maxMph, null);
});
test('times encode and decode', () => { const t = [0, 1, 2, 40, 41, 5000]; A.deepEqual(S.decodeTimes(S.encodeTimes(t)), t); A.deepEqual(S.decodeTimes(''), []); });

test('sun times match published values for New York', () => {
  const m = (ms, y, mo, d, h, mi, off) => near((ms - Date.UTC(y, mo - 1, d, h + off, mi)) / 6e4, 0, 2, `${y}-${mo}-${d}`), f = (y, mo, d) => S.sun(40.7128, -74.006, new Date(y, mo - 1, d, 12));
  let s = f(2026, 12, 23); m(s.rise, 2026, 12, 23, 7, 18, 5); m(s.set, 2026, 12, 23, 16, 32, 5); near((s.duskEnd - s.set) / 6e4, 31, 2); s = f(2026, 6, 21); m(s.rise, 2026, 6, 21, 5, 25, 4); m(s.set, 2026, 6, 21, 20, 31, 4); s = f(2026, 3, 20); m(s.rise, 2026, 3, 20, 7, 0, 4); m(s.set, 2026, 3, 20, 19, 8, 4); A.equal(S.sun(80, 0, at(2026, 12, 21)).rise, null);
  const noon = new Date(2026, 11, 23, 12).getTime(), l = S.leaveBy(40.93, -73.75, 60, noon); near(l.at, S.sun(40.93, -73.75, noon).set - 80 * 6e4, 1);
});
test('words', () => {
  A.equal(S.fmt.miles(20000), '12.4 mi'); A.equal(S.fmt.duration(65 * 6e4), '1h 05m'); A.equal(S.fmt.duration(59.6 * 6e4), '1h 00m'); A.equal(S.fmt.clock(3725000), '1:02:05'); A.equal(S.fmt.clock(65000), '1:05'); A.equal(S.fmt.date(NOW, NOW), 'Today'); A.equal(S.fmt.date(NOW - D, NOW), 'Yesterday'); A.equal(S.fmt.date(at(2026, 6, 13), NOW), 'Saturday'); A.equal(S.fmt.date(at(2025, 6, 13), NOW), 'Jun 13, 2025'); A.equal(S.fmt.ordinal(12), '12th'); A.equal(S.fmt.time(at(2026, 1, 1, 0)), '12:00 am');
});

test('period: buckets add up, comparison stops at the same point, running total', () => {
  const rs = [ride(at(2026, 6, 1), 5), ride(at(2026, 6, 15), 10), ride(at(2026, 6, 16), 3, { movingMs: null }), ride(at(2026, 5, 10), 8), ride(at(2026, 5, 30), 20), ride(at(2025, 6, 3), 7)], p = S.period(rs, 'month', NOW, NOW);
  near(p.miles, 18, .001); A.equal(p.rides, 3); A.equal(p.days, 3); A.equal(p.buckets.length, 30); near(p.buckets.reduce((t, b) => t + b.miles, 0), 18, .001); near(p.mph, 11, .01, 'untimed ride left out of speed');
  near(p.prev.miles, 28, .001); near(p.prev.soFar.miles, 8, .001); A.equal(p.run.length, 17); near(p.run[16], 18, .001); near(p.run[0], 5, .001); A.equal(p.prev.run.length, 31); A.ok(p.hasPrev && !p.hasNext && p.isNow); near(p.onPace, 18 + 18 / 16.75 * 13.25, .01);
  const m = S.period(rs, 'month', at(2026, 5, 3), NOW); near(m.miles, 28, .001); near(m.prev.soFar.miles, 0, .001); A.ok(m.hasNext && !m.isNow); A.equal(m.run.length, 31); A.equal(m.onPace, undefined);
  const y = S.period(rs, 'year', NOW, NOW); A.equal(y.buckets.length, 12); near(y.miles, 46, .001); near(y.buckets[4].miles, 28, .001); near(y.prev.miles, 7, .001); near(y.prev.soFar.miles, 7, .001);
  const w = S.period(rs, 'week', NOW, NOW); A.equal(w.buckets.length, 7); near(w.miles, 13, .001); A.equal(w.run.length, 3);
  const all = S.period(rs, 'all', 0, NOW); near(all.miles, 53, .001); A.equal(all.unit, 'month'); A.equal(all.buckets.length, 13); near(all.run[all.run.length - 1], 53, .001); A.equal(S.period([ride(at(2022, 1, 5), 4)], 'all', 0, NOW).unit, 'year');
  const e = S.period([], 'all', 0, NOW); A.equal(e.miles, 0); A.equal(e.longest, null);
});
test('history has every week, newest first, with a running total', () => {
  const rs = [ride(at(2025, 12, 30), 4), ride(at(2026, 1, 20), 6), ride(at(2026, 1, 21), 1)], h = S.history(rs, 'week', at(2026, 2, 3)); A.deepEqual(h.map(x => Math.round(x.miles)), [0, 0, 7, 0, 0, 4]); near(h[0].sum, 11, .001); near(h[5].sum, 4, .001); A.ok(h[0].now && !h[1].now);
  A.equal(S.history(rs, 'month', at(2026, 2, 3)).length, 3); A.equal(S.history(rs, 'year', at(2026, 2, 3)).length, 2); A.deepEqual(S.history([], 'week', NOW), []);
  for (const x of S.history([ride(at(2025, 1, 1), 1)], 'week', NOW)) A.equal(new Date(x.start).getHours(), 0);
});
test('lifetime: Eddington number, day streak, splits by habit', () => {
  const rs = [6, 5, 5, 4, 4, 2].map((m, i) => ride(at(2026, 6, 10 + i), m)), l = S.lifetime(rs, NOW); A.deepEqual(l.eddington, { n: 4, more: 2 }); A.equal(l.dayStreak, 6); A.equal(l.days, 6); A.equal(l.weeks, 2); near(l.perWeek, 13, .001);
  A.deepEqual(S.lifetime([ride(at(2026, 6, 10, 8), 3), ride(at(2026, 6, 10, 18), 3)], NOW).eddington, { n: 1, more: 1 }, 'two rides in a day count as one day');
  for (const k of ['weekday', 'clock', 'lengths', 'ratings']) A.equal(l[k].reduce((t, x) => t + x.rides, 0), 6, k); A.equal(l.weekday[2].rides, 1); A.equal(l.clock[1].rides, 6);
  const e = S.lifetime([], NOW); A.equal(e.first, null); A.equal(e.eddington.n, 0); A.equal(e.perWeek, 0);
});
test('record book', () => {
  const b = S.recordBook([ride(at(2026, 5, 5), 12, { maxMph: 24 }), ride(at(2026, 6, 2, 8), 7), ride(at(2026, 6, 2, 15), 8), ride(at(2026, 6, 4), 2)], NOW); near(b.day.miles, 15, .001); near(b.week.miles, 17, .001); A.equal(b.weekRides.rides, 3); near(b.month.miles, 17, .001); A.equal(b.top.v, 24); near(b.time.v, 12 / 11 * H, 1); A.equal(S.recordBook([], NOW).week, null);
});
