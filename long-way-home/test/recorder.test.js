'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const X = require('../engine.js'), Recorder = require('../recorder.js');
const T0 = 1.75e12, MI = 1609.344;

/* ---------- a fake phone ---------- */
function rng(s) { return () => { s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; let t = Math.imul(s ^ s >>> 12, 0x297a2d39); t ^= t >>> 15; return (t >>> 0) / 4294967296; }; }
function phone({ geo = true, storage } = {}) {
  const ph = { now: T0, timers: new Map(), id: 0, watch: null, watches: 0, events: [], said: [], mem: new Map(), locks: [], doc: { visibilityState: 'visible', on: {}, addEventListener(t, f) { this.on[t] = f; }, removeEventListener(t) { delete this.on[t]; } } };
  ph.storage = storage || { getItem: k => ph.mem.has(k) ? ph.mem.get(k) : null, setItem: (k, v) => { ph.mem.set(k, v); }, removeItem: k => ph.mem.delete(k) };
  ph.geo = geo ? { watchPosition(ok, err) { ph.watches++; ph.watch = { ok, err }; return ph.watches; }, clearWatch() { ph.watch = null; } } : undefined;
  ph.opts = (o = {}) => ({ geo: ph.geo, storage: ph.storage, clock: () => ph.now, doc: ph.doc, timers: { setInterval: (f, m) => { ph.timers.set(++ph.id, f); return ph.id; }, clearInterval: i => ph.timers.delete(i) },
    wakeLock: { request: async () => { const l = { released: false, cb: null, addEventListener(t, f) { this.cb = f; }, release() { this.released = true; if (this.cb) this.cb(); return Promise.resolve(); } }; ph.locks.push(l); return l; } },
    speak: s => ph.said.push(s), onEvent: e => ph.events.push({ ...e, at: ph.now }), onUpdate: s => { ph.state = s; }, ...o });
  ph.tick = (s = 1) => { for (let i = 0; i < s; i++) { ph.now += 1000; for (const f of [...ph.timers.values()]) f(); } };
  ph.fix = (p, acc = 6, extra = {}) => ph.watch && ph.watch.ok({ timestamp: ph.now, coords: { latitude: p[0], longitude: p[1], accuracy: acc, speed: null, heading: null, ...extra } });
  ph.of = t => ph.events.filter(e => e.type === t);
  return ph;
}
/* walk a line: position at a distance, heading */
function walker(line) {
  const c = [0]; for (let i = 1; i < line.length; i++) c.push(c[i - 1] + X.dist(line[i - 1], line[i]));
  const at = d => { let i = 1; while (i < line.length - 1 && c[i] < d) i++; const t = Math.max(0, Math.min(1, (d - c[i - 1]) / (c[i] - c[i - 1] || 1))); return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]; };
  return { L: c[c.length - 1], at };
}
const shift = (p, x, y) => [p[0] + y / 110950, p[1] + x / (110950 * Math.cos(p[0] * Math.PI / 180) * 1.0034)];
/* GPS error: a slow drift plus white noise; radial error about `m` metres */
function noise(seed, m) { const r = rng(seed), g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(6.2831853 * r()); let x = 0, y = 0; return p => { const s = m / 1.25; x = x * .92 + g() * s * .39 * .7; y = y * .92 + g() * s * .39 * .7; return shift(p, x + g() * s * .7, y + g() * s * .7); }; }
/* ride from a to b along w; stops = [[at metres, seconds]]; returns seconds spent moving */
function ride(ph, w, { from = 0, to = w.L, speed = 6, stops = [], jam = p => p, acc = 7, doppler = false, each } = {}) {
  let d = from, moving = 0; const q = stops.map(s => s.slice());
  const send = (v, h) => ph.fix(jam(w.at(d)), acc, doppler ? { speed: v, heading: v > .5 ? h : null } : {});
  while (d < to) {
    if (q.length && d >= q[0][0]) { const n = q.shift()[1]; for (let i = 0; i < n; i++) { ph.tick(); send(0); if (each) each(d); } }
    const v = typeof speed === 'function' ? speed(d) : speed, a = w.at(d); d = Math.min(to, d + v); const b = w.at(d); ph.tick(); moving++;
    send(v, (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360); if (each) each(d);
  }
  return moving;
}
const pct = (a, b) => Math.abs(a - b) / b;
const O = [40.95, -73.75], box = (n, s) => { const o = [O]; const legs = [[0, 1], [1, 0], [0, -1], [-1, 0]]; for (const [x, y] of legs) for (let i = 0; i < n; i++) o.push(shift(o[o.length - 1], x * s, y * s)); o[o.length - 1] = O; return o; };
const mk = (line, cues) => { const L = walker(line).L; return { line: X.encodeLine(line), meters: L, cues: [{ d: 0, t: 'start', name: 'Elm Street', at: line[0] }, ...cues, { d: L, t: 'finish', name: '', at: line[line.length - 1] }] }; };
const square = () => { const l = box(10, 100); return { line: l, route: mk(l, [{ d: 1000, t: 'right', name: 'Weaver Street' }, { d: 2000, t: 'right', name: 'Oak Road' }, { d: 3000, t: 'right', name: '' }]), w: walker(l) }; };

/* ---------- the real thing ---------- */
const dir = path.join(__dirname, '../data/roads.json');
const G = fs.existsSync(dir) ? new X.Graph(JSON.parse(fs.readFileSync(dir))) : null;
const real = (miles, seed, moods = []) => { const T = X.learn([]); const r = G.loops({ lat: 40.932, lon: -73.757, miles, moods, seed, taste: T, mem: G.memory([], []) }).routes[0]; return { route: { line: r.line, cues: r.cues, meters: r.meters }, w: walker(X.decodeLine(r.line)) }; };

for (const [name, m, seed, doppler] of [['5 m noise', 5, 3, false], ['8 m noise', 8, 5, false], ['8 m noise with Doppler speed', 8, 9, true], ['7 m noise', 7, 21, false]])
  test(`real 10-mile loop, ${name}, with stops`, { skip: !G }, () => {
    const { route, w } = real(10, seed), ph = phone(), r = new Recorder(ph.opts({ route })); r.start();
    const mv = ride(ph, w, { jam: noise(seed, m), acc: m, doppler, stops: [[2500, 45], [7000, 300], [11000, 25]], speed: d => 5.5 + 2 * Math.sin(d / 400) });
    const s = ph.state, f = r.finish();
    assert.ok(pct(f.meters, w.L) < .03, `distance ${f.meters.toFixed(0)} vs ${w.L.toFixed(0)}`);
    assert.ok(pct(f.movingMs, mv * 1000) < .03, `moving ${f.movingMs / 1000} vs ${mv}`);
    assert.equal(f.elapsedMs, (mv + 370) * 1000);
    assert.equal(ph.of('offroute').length, 0, 'never off route');
    const near = ph.of('cue').filter(e => e.stage === 'near').map(e => e.index), far = ph.of('cue').filter(e => e.stage === 'far').map(e => e.index);
    assert.deepEqual(near, route.cues.map((_, i) => i), 'every cue once, in order');
    assert.equal(new Set(far).size, far.length); assert.deepEqual(far, far.slice().sort((a, b) => a - b));
    for (const e of ph.of('cue')) { const i = ph.events.indexOf(e); assert.ok(e.stage !== 'far' || ph.events.findIndex(q => q.type === 'cue' && q.stage === 'near' && q.index === e.index) > i); }
    assert.equal(f.completed, 1); assert.ok(s.remainingMeters < 30); assert.equal(ph.of('arrived').length, 1);
    assert.equal(f.splits.length, Math.floor(f.meters / MI)); assert.ok(f.maxMph < 20 && f.maxMph > 14.5, `max ${f.maxMph}`);
    assert.ok(ph.of('autopause').length >= 3); assert.equal(f.points.length, f.t.length); assert.ok(f.t.every((v, i) => !i || v >= f.t[i - 1]));
    assert.ok(pct(walker(f.points).L, w.L) < .05, 'saved line is as long as the ride');
  });

test('many real loops: distance, progress and cues hold up', { skip: !G }, () => {
  for (const [mi, seed, moods] of [[5, 1, []], [8, 2, ['water']], [15, 4, ['path']], [20, 6, ['coffee']], [12, 8, ['hills']]]) {
    const { route, w } = real(mi, seed, moods), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { jam: noise(seed + 40, 6.5), stops: [[w.L / 2, 60]] });
    const f = r.finish(), near = ph.of('cue').filter(e => e.stage === 'near').map(e => e.index);
    assert.ok(pct(f.meters, w.L) < .03, `${mi}mi ${f.meters / w.L}`); assert.equal(f.completed, 1, `${mi} mi completed`); assert.equal(ph.of('offroute').length, 0, `${mi} mi off`);
    assert.deepEqual(near, route.cues.map((_, i) => i), `${mi} mi cues`);
  }
});

/* ---------- standing still ---------- */
test('ten minutes at a café adds no distance or moving time', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { w } = square(), ph = phone(), r = new Recorder(ph.opts()), j = noise(seed, 8); r.start(); ride(ph, w, { to: 1200, jam: j, acc: 8 });
    ride(ph, w, { from: 1200, to: 1206, stops: [[1200, 600]], jam: j, acc: 8 }); const f = r.finish();
    assert.ok(Math.abs(f.meters - 1206) < 45, `seed ${seed}: ${f.meters}`); assert.ok(Math.abs(f.movingMs / 1000 - 201) < 14, `seed ${seed}: ${f.movingMs}`);
  }
});
test('auto-pause and resume are reported', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()); r.start(); ride(ph, w, { to: 600 }); assert.equal(ph.state.status, 'riding'); assert.ok(Math.abs(ph.state.mph - 13.4) < 1.2);
  for (let i = 0; i < 20; i++) { ph.tick(); ph.fix(w.at(600)); } assert.equal(ph.state.status, 'autopaused'); assert.equal(ph.state.mph, 0);
  ride(ph, w, { from: 600, to: 700 }); assert.equal(ph.state.status, 'riding'); assert.ok(ph.of('autoresume')[0].stoppedMs > 5000); r.finish();
});

/* ---------- bad signal ---------- */
test('cold start: waits for a decent fix, then settles', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()); r.start(); assert.equal(ph.state.status, 'waiting'); assert.equal(ph.state.gps, 'waiting');
  ph.tick(); ph.fix(shift(O, 900, 900), 1500); assert.equal(ph.state.gps, 'waiting'); ph.tick(); ph.fix(shift(O, 40, 0), 45); assert.equal(ph.state.gps, 'weak'); assert.equal(ph.state.status, 'waiting');
  ride(ph, w, { to: 300 }); assert.equal(ph.state.gps, 'ok'); assert.ok(Math.abs(ph.state.meters - 294) < 12); r.finish();
});
test('a cached old fix is ignored', () => {
  const ph = phone(), r = new Recorder(ph.opts()); r.start(); ph.tick(); ph.watch.ok({ timestamp: ph.now - 60000, coords: { latitude: 41, longitude: -73.7, accuracy: 5 } }); assert.equal(ph.state.status, 'waiting'); r.discard();
});
test('wild jumps and hopeless accuracy are thrown away', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()); r.start(); let n = 0;
  ride(ph, w, { to: 1800, jam: p => ++n % 37 === 0 ? shift(p, 400, -300) : p }); ph.tick(); ph.fix(shift(w.at(1800), 200, 0), 300); assert.equal(ph.state.gps, 'weak');
  const f = r.finish(); assert.ok(pct(f.meters, 1800) < .02, String(f.meters)); assert.ok(f.maxMph < 16, String(f.maxMph));
});
test('a tunnel is bridged along the route, and says so', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 900 }); ph.tick(50); assert.equal(ph.state.gps, 'lost');
  ride(ph, w, { from: 1200, to: w.L }); const f = r.finish(), g = ph.of('gap'); assert.equal(g.length, 1); assert.equal(g[0].how, 'route'); assert.equal(g[0].reason, 'signal'); assert.ok(g[0].estimated);
  assert.ok(pct(f.meters, w.L) < .02, String(f.meters)); assert.equal(f.completed, 1); assert.equal(ph.of('offroute').length, 0);
});
test('a locked screen is admitted to, with and without a route', () => {
  for (const on of [true, false]) {
    const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route: on ? route : null })); r.start(); ride(ph, w, { to: 800 });
    ph.doc.visibilityState = 'hidden'; ph.doc.on.visibilitychange(); ph.now += 200000; const watches = ph.watches; ph.doc.visibilityState = 'visible'; ph.doc.on.visibilitychange(); assert.equal(ph.watches, watches + 1, 'watch restarted');
    ride(ph, w, { from: 2000, to: 2500 }); const g = ph.of('gap')[0], f = r.finish(); assert.equal(g.reason, 'background'); assert.match(g.text, /screen was off for 3 minutes/i);
    if (on) { assert.equal(g.how, 'route'); assert.ok(pct(f.meters, 2500) < .02, String(f.meters)); assert.equal(g.meters > 1150, true); } else { assert.equal(g.how, 'straight'); assert.ok(f.meters < 2450 && f.meters > 2050); }
    assert.ok(Math.abs(f.movingMs - 417000) < 15000, String(f.movingMs));
  }
});
test('screen off during a coffee stop costs nothing', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()); r.start(); ride(ph, w, { to: 800 }); ph.now += 9e5; ph.tick(); ride(ph, w, { from: 806, to: 1000 }); const f = r.finish();
  assert.ok(pct(f.meters, 1000) < .03, String(f.meters)); assert.ok(f.movingMs < 180000); assert.equal(ph.of('gap')[0].meters, 0);
});

/* ---------- finding the way ---------- */
test('spoken cues: early, then at the turn', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 600 }); assert.equal(ph.state.next.cue.name, 'Weaver Street'); assert.equal(ph.state.after.name, 'Oak Road'); assert.ok(Math.abs(ph.state.next.inMeters - 400) < 20);
  ride(ph, w, { from: 600 }); assert.ok(ph.said.includes('In 500 feet, turn right on Weaver Street'), ph.said.join('|')); assert.ok(ph.said.includes('Turn right on Weaver Street')); assert.ok(ph.said.includes('Turn right'));
  const e = ph.of('cue').filter(c => c.index === 1); assert.ok(e[0].inMeters > 120 && e[0].inMeters < 175); assert.ok(e[1].inMeters < 45); r.finish();
  const p2 = phone(), q = new Recorder(p2.opts({ route })); q.setVoice(false); q.start(); ride(p2, w); assert.equal(p2.said.length, 0); assert.ok(p2.of('cue').length > 5); q.finish();
});
test('faster riders hear about turns sooner', () => {
  const at = v => { const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 1000, speed: v }); r.finish(); return ph.of('cue').filter(c => c.index === 1).map(c => c.inMeters); };
  const a = at(3.5), b = at(9); assert.ok(b[0] > a[0] + 40 && b[1] > a[1], `${a} ${b}`);
});
test('off route once, back once, no flapping', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })), j = noise(4, 6); r.start(); ride(ph, w, { to: 500, jam: j });
  const a = w.at(500), det = walker([a, shift(a, -200, 0), shift(a, -200, 250), shift(a, 0, 250)]); ride(ph, det, { jam: j }); assert.equal(ph.of('offroute').length, 1); assert.equal(ph.of('offroute')[0].reverse, false); assert.ok(ph.of('offroute')[0].offBy < 90);
  ride(ph, w, { from: 750, jam: j }); const f = r.finish(); assert.equal(ph.of('offroute').length, 1); assert.equal(ph.of('onroute').length, 1); assert.equal(ph.state.offRoute, false);
  assert.ok(f.completed > .88 && f.completed <= 1, String(f.completed)); assert.ok(pct(f.meters, w.L + 400) < .035, String(f.meters)); assert.ok(ph.said.includes('Back on the route.'));
});
test('wobbling 25 m from the line is not off route', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { jam: p => shift(p, 18, 15), acc: 15 }); assert.equal(ph.of('offroute').length, 0); r.finish();
});
test('starting half way round still finishes the loop', () => {
  const { route, line } = square(), half = 1500, l2 = []; const w = walker(line); for (let d = half; d <= half + w.L; d += 20) l2.push(w.at(d > w.L ? d - w.L : d)); const w2 = walker(l2);
  const ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w2, { to: 900 }); assert.ok(Math.abs(ph.state.alongMeters - 2400) < 25); assert.ok(Math.abs(ph.state.remainingMeters - (w.L - 900)) < 80); assert.equal(ph.of('arrived').length, 0);
  ride(ph, w2, { from: 900 }); const f = r.finish(); assert.ok(f.completed > .95, String(f.completed)); assert.equal(ph.of('arrived').length, 1); assert.equal(ph.of('offroute').length, 0);
  assert.deepEqual(ph.of('cue').filter(e => e.stage === 'near').map(e => e.index), [2, 3, 1]);
});
test('cutting a corner skips those cues and lowers completion', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 500 }); const a = w.at(500), b = w.at(2500); ride(ph, walker([a, b])); ride(ph, w, { from: 2500 });
  const f = r.finish(); assert.ok(Math.abs(f.completed - .5) < .06, String(f.completed)); assert.deepEqual(ph.of('cue').filter(e => e.stage === 'near').map(e => e.index), [0, 3, 4]); assert.ok(ph.of('onroute')[0].skipped > 1800);
});
test('figure eight: crossing itself never jumps ahead', () => {
  const s = (x, y) => shift(O, x, y), l = [s(0, 0), s(600, 600), s(600, 0), s(0, 600), s(0, 0)], w = walker(l), route = mk(l, [{ d: 848, t: 'right', name: 'A' }, { d: 1448, t: 'right', name: 'B' }, { d: 2297, t: 'left', name: 'C' }]);
  const ph = phone(), r = new Recorder(ph.opts({ route })), j = noise(7, 6); r.start(); let worst = 0; ride(ph, w, { jam: j, each: d => { worst = Math.max(worst, Math.abs(ph.state.alongMeters - d)); } }); const f = r.finish();
  assert.ok(worst < 45, `worst ${worst}`); assert.equal(f.completed, 1); assert.deepEqual(ph.of('cue').filter(e => e.stage === 'near').map(e => e.index), [0, 1, 2, 3, 4]);
});
test('out and back on one street keeps its place', () => {
  const l = [O, shift(O, 0, 800), shift(O, 700, 800), shift(O, 700, 1300), shift(O, 0, 1300), shift(O, 0, 800), O], w = walker(l), route = mk(l, []), ph = phone(), r = new Recorder(ph.opts({ route })); let worst = 0; r.start();
  ride(ph, w, { jam: noise(3, 6), each: d => { worst = Math.max(worst, Math.abs(ph.state.alongMeters - d)); } }); assert.ok(worst < 60, `worst ${worst}`); assert.equal(r.finish().completed, 1);
});
test('riding it backwards is called out', () => {
  const { route, line } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, walker(line.slice(0, 8)), {}); ride(ph, walker(line.slice(0, 8).reverse()), { to: 400 }); assert.equal(ph.of('offroute').length, 1); assert.equal(ph.of('offroute')[0].reverse, true); r.finish();
});

/* ---------- no GPS ---------- */
test('no geolocation: an honest stopwatch', () => {
  const ph = phone({ geo: false }), r = new Recorder(ph.opts()); r.start(); assert.equal(ph.state.gps, 'none'); assert.equal(ph.state.status, 'riding'); ph.tick(60); r.pause(); ph.tick(30); assert.equal(ph.state.status, 'paused'); r.resume(); ph.tick(40);
  const f = r.finish(); assert.equal(f.movingMs, 100000); assert.equal(f.elapsedMs, 130000); assert.equal(f.meters, 0); assert.equal(f.points.length, 0); assert.equal(f.avgMph, 0);
});
test('says out loud when a ride is not being tracked, and when it is again', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()), told = () => ph.said.filter(s => /track/i.test(s)); r.start(); ph.tick(59); assert.deepEqual(told(), []); ph.tick(2); assert.deepEqual(told(), ['Your ride isn’t being tracked. Check your phone.']); assert.equal(ph.state.seen, false); assert.ok(ph.state.blind > 59);
  ride(ph, w, { to: 300 }); assert.equal(told().at(-1), 'Tracking again.'); assert.equal(told().length, 2); assert.equal(ph.state.blind, 0); assert.equal(ph.state.seen, true); ph.tick(40); assert.equal(told().length, 2); r.finish();
});
test('a rough location never counts as tracking', () => {
  const ph = phone(), r = new Recorder(ph.opts()); r.start(); for (let i = 0; i < 30; i++) { ph.tick(); ph.fix(O, 3000); } assert.equal(ph.state.rough, true); assert.equal(ph.state.seen, false); assert.equal(ph.state.blind, 30); assert.equal(ph.state.status, 'waiting');
});
test('location refused part-way keeps the ride, adds no made-up time, and carries on when allowed', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()); r.start(); ride(ph, w, { to: 600 }); const m = ph.state.meters, mv = r.moving; ph.watch.err({ code: 1 }); assert.equal(ph.state.gps, 'denied'); assert.match(ph.said.at(-1), /isn’t being tracked/); ph.tick(100); assert.equal(ph.state.gps, 'denied'); assert.equal(ph.state.meters, m); assert.ok(Math.abs(r.moving - mv) < 5000); assert.equal(ph.state.mph, 0);
  r._watch(); ph.tick(); ph.fix(w.at(620)); assert.equal(ph.state.gps, 'ok'); assert.equal(ph.said.at(-1), 'Tracking again.'); assert.ok(r.finish().meters >= m);
});
test('permission denied falls back to the stopwatch', () => {
  const ph = phone(), r = new Recorder(ph.opts()); r.start(); ph.tick(3); ph.watch.err({ code: 1 }); assert.equal(ph.state.gps, 'denied'); assert.equal(ph.state.status, 'riding'); ph.tick(60); assert.equal(r.finish().movingMs, 60000);
});
test('never a fix at all: moving time is the time out', () => { const ph = phone(), r = new Recorder(ph.opts()); r.start(); ph.watch.err({ code: 3 }); ph.tick(90); assert.equal(ph.state.status, 'waiting'); assert.ok(ph.watches > 1); assert.equal(r.finish().movingMs, 90000); });

/* ---------- pausing, saving, recovering ---------- */
test('riding while paused is not counted', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 600 }); r.pause(); ride(ph, w, { from: 600, to: 900 }); r.resume(); ride(ph, w, { from: 900, to: 1500 }); const f = r.finish();
  assert.ok(Math.abs(f.meters - 1200) < 30, String(f.meters)); assert.equal(ph.of('offroute').length, 0); assert.ok(Math.abs(f.movingMs - 200000) < 6000); assert.equal(f.elapsedMs, 250000, 'total time includes the pause');
});
test('a killed tab picks up where it left off', () => {
  const { route, w } = square(), ph = phone(), a = new Recorder(ph.opts({ route })); a.start(); ride(ph, w, { to: 1500, jam: noise(2, 5) }); const before = ph.state.meters, fired = ph.of('cue').length; ph.timers.clear(); ph.watch = null; ph.now += 100000;
  const s = Recorder.recover(ph.storage); assert.ok(s && s.points.length > 100 && s.route.cues.length === 5); assert.ok(Math.abs(s.meters - before) < 40);
  const b = Recorder.resume(s, ph.opts()); ride(ph, w, { from: 2100, jam: noise(8, 5) }); const f = b.finish();
  const g = ph.of('gap'); assert.equal(g.length, 1); assert.equal(g[0].reason, 'restart'); assert.equal(g[0].how, 'route'); assert.ok(pct(f.meters, w.L) < .03, String(f.meters)); assert.ok(f.completed > .97); assert.equal(f.startedAt, T0);
  const near = ph.of('cue').filter(e => e.stage === 'near').map(e => e.index); assert.deepEqual(near, [0, 1, 3, 4]); assert.ok(fired); assert.equal(Recorder.recover(ph.storage), null, 'cleared once finished');
});
test('a recovered ride can be finished without riding on', () => {
  const { w } = square(), ph = phone(), a = new Recorder(ph.opts()); a.start(); ride(ph, w, { to: 1200 }); ph.timers.clear(); ph.now += 72e5; const f = Recorder.resume(Recorder.recover(ph.storage), ph.opts()).finish(); assert.ok(f.elapsedMs < 210000, String(f.elapsedMs)); assert.ok(Math.abs(f.meters - 1200) < 45);
});
test('a paused ride recovers paused', () => { const { w } = square(), ph = phone(), a = new Recorder(ph.opts()); a.start(); ride(ph, w, { to: 600 }); a.pause(); ph.timers.clear(); ph.now += 6e5; const b = Recorder.resume(Recorder.recover(ph.storage), ph.opts()); assert.equal(ph.state.status, 'paused'); b.resume(); ride(ph, w, { from: 600, to: 900 }); const f = b.finish(); assert.ok(Math.abs(f.meters - 900) < 25, String(f.meters)); assert.ok(Math.abs(f.elapsedMs - 750000) < 2000); });
test('full or broken storage never stops the ride', () => {
  let left = 4000; const m = new Map(), tight = { getItem: k => m.get(k) || null, setItem: (k, v) => { if (v.length > left) throw new Error('quota'); m.set(k, v); }, removeItem: k => m.delete(k) }, w = walker(box(30, 100)), ph = phone({ storage: tight }), r = new Recorder(ph.opts()); r.start(); ride(ph, w); assert.ok(Recorder.recover(tight).points.length > 50); assert.equal(ph.of('storage').length, 0);
  left = 0; ph.tick(12); assert.equal(ph.of('storage').length, 1); assert.ok(pct(r.finish().meters, w.L) < .02);
  const p2 = phone(), q = new Recorder({ ...p2.opts(), storage: null }); q.start(); p2.tick(20); q.finish(); assert.equal(Recorder.recover(null), null); assert.equal(Recorder.recover({ getItem: () => '{oops' }), null);
});
test('a three-hour ride stays small in storage', () => { const w = walker(box(130, 100)), ph = phone(), r = new Recorder(ph.opts()); r.start(); ride(ph, w); assert.ok(ph.mem.get('lwh.ride').length < 80000, String(ph.mem.get('lwh.ride').length)); r.discard(); assert.equal(ph.mem.size, 0); assert.equal(ph.timers.size, 0); });
test('screen wake lock is held, retaken and let go', async () => {
  const ph = phone(), r = new Recorder(ph.opts()), wait = () => new Promise(f => setImmediate(f)); r.start(); await wait(); assert.equal(ph.locks.length, 1); ph.locks[0].release(); assert.equal(ph.of('wakelock').pop().on, false);
  ph.doc.visibilityState = 'visible'; ph.doc.on.visibilitychange(); await wait(); assert.equal(ph.locks.length, 2); r.pause(); assert.ok(ph.locks[1].released); r.resume(); await wait(); r.finish(); assert.ok(ph.locks[2].released); assert.equal(ph.doc.on.visibilitychange, undefined);
});

/* ---------- changing the plan mid-ride ---------- */
const homeFrom = (w, d) => { const a = w.at(d); return mk([a, shift(a, 0, 120), shift(a, -600, 120), shift(a, -600, 700)], [{ d: 120, t: 'left', name: 'Home Street' }, { d: 720, t: 'right', name: 'Last Lane' }]); };
const nears = ph => ph.of('cue').filter(e => e.stage === 'near').map(e => e.cue.name);
test('take me home: new route, same ride', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })), j = noise(6, 6); r.start(); const mv = ride(ph, w, { to: 1500, jam: j }); const m = ph.state.meters, pts = r.pts.length, home = homeFrom(w, 1500);
  r.setRoute(home); assert.equal(ph.state.meters, m); assert.equal(r.pts.length, pts); assert.equal(ph.state.next.cue.name, 'Home Street'); assert.ok(Math.abs(ph.state.remainingMeters - home.meters) < 25);
  const n = ph.events.length, hw = walker(X.decodeLine(home.line)), mv2 = ride(ph, hw, { jam: j }); const got = ph.events.slice(n), f = r.finish();
  assert.equal(got.filter(e => e.type === 'offroute').length, 0); assert.equal(got.filter(e => e.type === 'arrived').length, 1); assert.deepEqual(nears(ph).slice(-4), ['Elm Street', 'Home Street', 'Last Lane', '']);
  assert.equal(f.completed, 1); assert.ok(pct(f.meters, 1500 + hw.L) < .03, String(f.meters)); assert.ok(pct(f.movingMs, (mv + mv2) * 1000) < .04); assert.equal(f.startedAt, T0);
});
test('take me home while off the route', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 500 }); const a = w.at(500), out = walker([a, shift(a, -400, 0)]); ride(ph, out); assert.equal(ph.state.offRoute, true);
  const home = homeFrom(out, out.L); r.setRoute(home); assert.equal(ph.state.offRoute, false); ride(ph, walker(X.decodeLine(home.line))); assert.equal(ph.of('offroute').length, 1); assert.equal(r.finish().completed, 1);
});
test('new route while paused waits for resume to speak', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 800 }); r.pause(); const said = ph.said.length, home = homeFrom(w, 800); r.setRoute(home); assert.equal(ph.state.status, 'paused'); assert.equal(ph.said.length, said); assert.equal(ph.state.next.cue.name, 'Home Street');
  ph.tick(60); r.resume(); ride(ph, walker(X.decodeLine(home.line))); assert.ok(ph.said.length > said); const f = r.finish(); assert.equal(f.completed, 1); assert.ok(Math.abs(f.meters - 2100) < 45, String(f.meters)); assert.ok(Math.abs(f.elapsedMs - 411000) < 3000, String(f.elapsedMs));
});
test('a swapped or dropped route is what gets recovered', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route })); r.start(); ride(ph, w, { to: 1500 }); const home = homeFrom(w, 1500), hw = walker(X.decodeLine(home.line)); r.setRoute(home); assert.equal(Recorder.recover(ph.storage).route.line, home.line); ride(ph, hw, { to: 400 });
  ph.timers.clear(); ph.now += 5000; const b = Recorder.resume(Recorder.recover(ph.storage), ph.opts()); ride(ph, hw, { from: 420 }); const f = b.finish(); assert.equal(f.completed, 1); assert.ok(pct(f.meters, 1500 + hw.L) < .03, String(f.meters)); assert.equal(ph.of('offroute').length, 0);
  const p2 = phone(), q = new Recorder(p2.opts({ route })); q.start(); ride(p2, w, { to: 600 }); q.setRoute(null); assert.equal(p2.state.next, null); assert.equal(p2.state.remainingMeters, null); assert.equal(Recorder.recover(p2.storage).route, null); ride(p2, w, { from: 600, to: 900 }); assert.ok(Math.abs(q.finish().meters - 900) < 30);
});
test('heading the wrong way after a swap is called out', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()); r.start(); ride(ph, w, { to: 500 }); const line = []; for (let d = 500; d >= 0; d -= 50) line.push(w.at(d)); r.setRoute(mk(line, [])); assert.ok(ph.state.remainingMeters > 450);
  ride(ph, w, { from: 500, to: 700 }); assert.equal(ph.of('offroute').length, 1); r.finish();
});

/* ---------- stops, spoken turns, new routes ---------- */
test('stops count toward total time and never toward average speed', () => {
  const { w } = square(), ph = phone(), r = new Recorder(ph.opts()); r.start(); ride(ph, w, { to: 3000, stops: [[1000, 240]] }); assert.ok(Math.abs(ph.state.stoppedMs - 240000) < 8000, String(ph.state.stoppedMs)); r.pause(); ph.tick(120); assert.ok(ph.state.stopMs >= 119000); assert.ok(Math.abs(ph.state.stoppedMs - 360000) < 8000); r.resume(); ride(ph, w, { from: 3000, to: 3600 });
  const f = r.finish(); assert.ok(Math.abs(f.avgMph - 6 * 2.236936) < .4, String(f.avgMph)); assert.ok(Math.abs(f.elapsedMs - f.movingMs - 360000) < 9000);
  const p = new Recorder(phone().opts()); const q = phone(), z = new Recorder(q.opts()); z.start(); ride(q, w, { to: 600 }); z.pause(); q.tick(3600); assert.ok(z.finish().elapsedMs < 110000, 'pausing at the end and forgetting adds nothing'); p.discard();
});
test('speaks how long to stay on a road, and warns half a mile out', () => {
  const line = [O]; for (let i = 0; i < 60; i++) line.push(shift(line[line.length - 1], 0, 100)); for (let i = 0; i < 10; i++) line.push(shift(line[line.length - 1], 100, 0)); const ph = phone(), r = new Recorder(ph.opts({ route: mk(line, [{ d: 300, t: 'straight', name: 'Post Road' }, { d: 6000, t: 'right', name: 'Oak Road' }]) })); r.start(); ride(ph, walker(line)); r.finish();
  assert.ok(ph.said.some(s => /^Stay on Post Road for 3\.\d miles\.$/.test(s)), ph.said.join(' | ')); assert.ok(ph.said.includes('In half a mile, turn right on Oak Road')); assert.ok(ph.said.some(s => /^In \d+ feet, turn right on Oak Road/.test(s))); assert.ok(ph.said.includes('Turn right on Oak Road'));
});
test('a missed turn is handed over for a new route, which is then spoken', () => {
  const { route, w } = square(), ph = phone(), r = new Recorder(ph.opts({ route, reroutes: true })); r.start(); ride(ph, w, { to: 990 }); const a = w.at(999), way = [a]; for (let i = 0; i < 6; i++) way.push(shift(way[way.length - 1], 0, 100)); ride(ph, walker(way), { to: 300 });
  const off = ph.of('offroute'); assert.equal(off.length, 1); assert.ok(Math.abs(off[0].along - 1000) < 60); assert.ok(!ph.said.some(s => /off the route/i.test(s)));
  const from = walker(way).at(300), on = [from, ...way.slice(4), shift(way[6], 300, 0), shift(way[6], 300, -900)], L = walker(on).L; r.setRoute(mk(on, [{ d: 300, t: 'right', name: 'Pine Lane' }]), 'Rerouting.'); assert.ok(/^Rerouting\. In .*turn right on Pine Lane\.$/.test(ph.said[ph.said.length - 1]), ph.said[ph.said.length - 1]);
  ride(ph, walker(on), { from: 6 }); assert.equal(ph.of('offroute').length, 1); assert.ok(pct(r.finish().meters, 1300 + L) < .04);
});
test('a real missed turn is rerouted and ridden to the end', { skip: !G }, () => {
  const T = X.learn([]), M = G.memory([], []), C = G.costs({ pref: G.prefs(T, []), paved: true, aff: M.aff, seed: 1 }); let done = 0;
  for (const seed of [3, 5, 8]) {
    const R = G.loops({ lat: 40.932, lon: -73.757, miles: 9, moods: [], seed, taste: T, mem: M, budget: 800 }).routes[0], cum = [0]; R.arcs.forEach(a => cum.push(cum[cum.length - 1] + G.len[a >> 1]));
    const at = R.cues.filter(c => /^(left|right)$/.test(c.t) && c.d > R.meters * .3).map(c => cum.findIndex(v => Math.abs(v - c.d) < 1)).find(i => { const p = R.arcs[i - 1], n = G.to(p); for (let k = G.head[n]; k < G.head[n + 1]; k++) { const a = G.adj[k]; if (a !== R.arcs[i] && a !== (p ^ 1) && G.legal(a) && G.len[a >> 1] > 180) return true; } return false; }); if (at === undefined) continue;
    const p = R.arcs[at - 1], n = G.to(p); let wrong; for (let k = G.head[n]; k < G.head[n + 1]; k++) { const a = G.adj[k]; if (a !== R.arcs[at] && a !== (p ^ 1) && G.legal(a) && G.len[a >> 1] > 180) wrong = a; }
    const ph = phone(), r = new Recorder(ph.opts({ route: { line: R.line, cues: R.cues, meters: R.meters }, reroutes: true })); r.start(); const w1 = walker(G.line([...R.arcs.slice(0, at), wrong])); let D = null; const base = ph.opts().onEvent; r.onEvent = e => { base(e); if (e.type === 'offroute' && !D) { const s = r.state(); D = G.reroute({ p: [s.pos.lat, s.pos.lon], hd: s.pos.heading, arcs: R.arcs, along: e.along, cost: C, ridden: M.ridden }); r.setRoute({ line: D.line, cues: D.cues, meters: D.meters, round: D.round }, 'Rerouting.'); } };
    ride(ph, w1, { each: () => {}, to: Math.min(w1.L, cum[at] + 170), speed: 5 }); if (!D) continue; const w2 = walker(X.decodeLine(D.line)), here = r.state().pos; let from = 0, b = 1e9; for (let d = 0; d < 400; d += 5) { const x = X.dist(w2.at(d), [here.lat, here.lon]); if (x < b) { b = x; from = d; } } ride(ph, w2, { from }); const s = r.finish(); assert.ok(s.completed > .97, `seed ${seed}: ${s.completed}`); assert.ok(ph.of('offroute').length <= 2); done++;
  } assert.ok(done >= 2, String(done));
});

test('stops are noticed even when the phone only sends a fix every few seconds', () => {
  for (const every of [2, 3, 5, 8]) for (const doppler of [false, true]) {
    const { w } = square(), ph = phone(), r = new Recorder(ph.opts()), jam = noise(every * 7 + 1, 4); r.start(); let d = 0; const go = (to, v) => { while (d < to) { d += v * every; ph.tick(every); ph.fix(jam(w.at(d)), 6, doppler ? { speed: v, heading: null } : {}); } }, wait = s => { for (let t = 0; t < s; t += every) { ph.tick(every); ph.fix(jam(w.at(d)), 6, doppler ? { speed: 0, heading: null } : {}); } };
    go(1500, 6); wait(240); assert.equal(ph.state.status, 'autopaused', `every ${every} s, doppler ${doppler}`); go(3000, 6); const f = r.finish(), stopped = f.elapsedMs - f.movingMs; assert.ok(Math.abs(stopped - 240000) < 25000, `every ${every} s: stopped ${stopped / 1000}`); assert.ok(Math.abs(f.avgMph - 13.42) < 1.1, `every ${every} s: ${f.avgMph}`);
  }
});
