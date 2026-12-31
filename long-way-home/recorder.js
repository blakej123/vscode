/* Long Way Home — GPS ride recorder.
   Turns a phone's jumpy location fixes into distance, moving time, turn cues and a saved track.
   No DOM needed: geolocation, storage, clock, timers and wake lock can all be passed in for tests. */
(function (root) {
'use strict';
const X = root.Engine || (typeof require !== 'undefined' ? require('./engine.js') : null);
const MI = 1609.344, MPH = 2.236936, R = Math.PI / 180, KY = 110950, KEY = 'lwh.ride', RKEY = 'lwh.ride.route';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const kx = la => KY * Math.cos(la * R) * 1.0034;
const xy = (o, p) => [(p[1] - o[1]) * kx(o[0]), (p[0] - o[0]) * KY];          // metres east, north of o
const dist = (a, b) => { const d = xy(a, b); return Math.hypot(d[0], d[1]); };
const turnBy = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

const T = {
  maxAcc: 50, firstAcc: 30, firstWait: 12000,       // metres; a cold start settles for ≤50 m after 12 s
  accel: .8, blend: .5, maxSpeed: 25,                          // m/s², m/s
  gap: 12000, stale: 15000, rewatch: 25000,
  still: 1.0, stillWin: 12000, leave: 16,
  saveEvery: 5000, pointEvery: 8, alarm: 60, alarmEvery: 300,   // seconds without a usable fix before he's told out loud, and how often again
};

function feet(m) { const f = m * 3.28084; return f >= 275 ? Math.round(f / 100) * 100 : Math.max(50, Math.round(f / 50) * 50); }
function phrase(c) {
  const on = c.name ? (/^the /.test(c.name) ? ' onto ' : ' on ') + c.name : '';
  switch (c.t) {
    case 'start': return 'Head out' + on;
    case 'finish': return 'arrive back at the finish';
    case 'uturn': return 'make a U-turn' + on;
    case 'straight': return 'continue' + (c.name ? ' onto ' + c.name : ' straight');
    case 'slight left': case 'slight right': return 'bear ' + c.t.slice(7) + on;
    default: return 'turn ' + c.t + on;
  }
}
/* spoken distance, rounded the way people say it */
function away(m) { if (m < 290) return feet(m) + ' feet'; const v = m / MI; return v < .32 ? 'a quarter mile' : v < .42 ? 'four tenths of a mile' : v < .6 ? 'half a mile' : v < .88 ? 'three quarters of a mile' : v < 1.13 ? '1 mile' : `${v.toFixed(v < 10 ? 1 : 0).replace(/\.0$/, '')} miles`; }
const cap = s => s[0].toUpperCase() + s.slice(1);
function span(ms) { const s = Math.round(ms / 1000); return s < 90 ? s + ' seconds' : Math.round(s / 60) + ' minutes'; }
const miles = m => (m / MI).toFixed(1) + (Math.abs(m / MI - 1) < .05 ? ' mile' : ' miles');

/* ---------- the planned route, measured ---------- */
function Track(route) {
  const p = X.decodeLine(route.line), c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + dist(p[i - 1], p[i]));
  const raw = c[c.length - 1] || 1, k = (route.meters || raw) / raw;
  this.p = p; this.c = c.map(v => v * k); this.L = raw * k; this.closed = p.length > 2 && dist(p[0], p[p.length - 1]) < 80 && this.L > 400;
  this.h = p.map((q, i) => { if (!i) return 0; const d = xy(p[i - 1], q); return Math.atan2(d[0], d[1]) / R; });
  this.cues = (route.cues || []).map((q, i) => ({ ...q, i }));
}
/* every stretch of route near q: fn(along, metresAway, headingOfRoute) */
Track.prototype.scan = function (q, lim, fn) {
  const { p, c } = this, k = kx(q[0]); let ax = (p[0][1] - q[1]) * k, ay = (p[0][0] - q[0]) * KY;
  for (let i = 1; i < p.length; i++) {
    const bx = (p[i][1] - q[1]) * k, by = (p[i][0] - q[0]) * KY;
    if (!((ax > lim && bx > lim) || (ax < -lim && bx < -lim) || (ay > lim && by > lim) || (ay < -lim && by < -lim))) {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; if (L > 0) { const t = clamp(-(ax * dx + ay * dy) / L, 0, 1), d = Math.hypot(ax + t * dx, ay + t * dy); if (d <= lim) fn(c[i - 1] + (c[i] - c[i - 1]) * t, d, this.h[i]); }
    }
    ax = bx; ay = by;
  }
};
Track.prototype.away = function (q) { let b = Infinity; this.scan(q, 1e7, (a, d) => { if (d < b) b = d; }); return b; };
Track.prototype.slice = function (a, b) {          // route vertices strictly between two distances, unwrapped
  const o = []; for (let lap = 0; lap < 2; lap++) this.c.forEach((v, i) => { const u = v + lap * this.L; if (u > a + 5 && u < b - 5) o.push([this.p[i], (u - a) / (b - a)]); }); return o;
};

/* ---------- recorder ---------- */
function Recorder(o = {}) {
  const has = typeof navigator !== 'undefined' ? navigator : {};
  this.geo = 'geo' in o ? o.geo : has.geolocation; this.store = 'storage' in o ? o.storage : (() => { try { return root.localStorage; } catch (e) { return null; } })();
  this.clock = o.clock || (() => Date.now()); this.speak = o.speak || null; this.voice = !!this.speak;
  this.reroutes = !!o.reroutes; this.grace = 0;                  // the app will plan a way back when he strays
  this.onUpdate = o.onUpdate || (() => {}); this.onEvent = o.onEvent || (() => {});
  this.timers = o.timers || { setInterval: (f, m) => setInterval(f, m), clearInterval: i => clearInterval(i) };
  this.doc = 'doc' in o ? o.doc : (typeof document !== 'undefined' ? document : null);
  this.wake = 'wakeLock' in o ? o.wakeLock : has.wakeLock;
  Object.assign(this, {
    status: 'idle', gps: 'none', startedAt: 0, pausedMs: 0, pausedAt: 0, meters: 0, moving: 0, max: 0, speed: 0,
    k: null, trusted: false, hist: [], raw: [], pts: [], t: [], splits: [], splitAt: 0, sp: [], rej: [], seenFix: false, savedAt: 0, saveOk: true,
    stop: null, prevStop: null, lastFix: 0, lastAny: 0, every: 1000, hidden: false, why: null, brk: false, blind: 0, rough: false, warned: false,
  });
  this._route(o.route || null);
  this._vis = () => this._visible();
}
const P = Recorder.prototype;

/* ---------- controls ---------- */
P.start = function () {
  if (this.status !== 'idle') return this; const now = this.clock();
  this.startedAt = this.lastTick = this.fixWait = now; this.status = 'waiting';
  this._keepRoute();
  this._open(); this._emit(); return this;
};
P._route = function (route) {                       // a fresh route: progress and cues start over, the ride itself doesn't
  const tr = route && route.line ? new Track(route) : null; this.tr = tr && tr.p.length > 1 ? tr : null; this.route = this.tr ? route : null;
  Object.assign(this, { u: 0, joinAt: null, end: this.tr ? this.tr.L : 0, moved: 0, bad: null, off: false, offBy: 0, backN: 0, cand: null, covered: 0, stage: {}, arrived: false, told: null, prep: {} });
};
P._keepRoute = function () {
  if (!this.store) return;
  try { if (this.route) this.store.setItem(RKEY, JSON.stringify(this.route)); else this.store.removeItem(RKEY); }
  catch (e) { try { this.store.removeItem(RKEY); } catch (e2) { /* cues just won't survive a restart */ } }
};
/* swap the plan mid-ride, e.g. "take me home". null rides on without a route. */
P.setRoute = function (route, lead) {
  if (this.status === 'done') return this; this._route(route); this.grace = this.clock() + (route && route.round ? 30000 : 12000); if (this.status === 'idle') return this;
  if (lead && this.tr) this.tr.cues.forEach(c => { if (c.t === 'start') this.stage[c.i] = 3; });
  this._keepRoute(); this._save(true); if (this.tr && this.k && !this.brk) this._locate({ p: this.k.p, t: this.lastFix, acc: 15 });
  if (lead) this._brief(lead, route && route.round); this._emit(); return this;
};
P._brief = function (lead, round) {                // a new plan: say what comes first
  const q = this._ahead().find(x => !/start|straight/.test(x[0].t)); if (round) return this._say(`${lead} Turn around when it’s safe.`); if (!q) return this._say(lead);
  const [c, d] = q; this.stage[c.i] = Math.max(this.stage[c.i] || 0, d < 260 ? 1 : 0); this._say(`${lead} In ${away(d)}, ${phrase(c)}.`);
};
P._open = function () {
  this._watch(); this.timer = this.timers.setInterval(() => this._tick(), 1000);
  if (this.doc && this.doc.addEventListener) this.doc.addEventListener('visibilitychange', this._vis);
  this._lock();
};
P._watch = function () {
  if (!this.geo || !this.geo.watchPosition) { this._stopwatch('none'); return; }
  if (this.watch != null) try { this.geo.clearWatch(this.watch); } catch (e) { /* already gone */ }
  this.watchAt = this.clock(); if (this.gps === 'none') this._gps('waiting');
  try { this.watch = this.geo.watchPosition(p => this._fix(p), e => this._geoErr(e), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }); }
  catch (e) { this._stopwatch('none'); }
};
P._stopwatch = function (g) { this._gps(g); if (this.status === 'waiting' || this.status === 'autopaused') this.status = 'riding'; this.stop = null; this.speed = 0; this.lastTick = this.clock(); };
P._geoErr = function (e) {
  if (!this._live() && this.status !== 'paused') return;
  if (e && e.code === 1) { if (this.watch != null) this.geo.clearWatch(this.watch); this.watch = null;
    if (!this.seenFix) this._stopwatch('denied'); else if (this.gps !== 'denied') { this._gps('denied'); this.speed = 0; this._alarm(); }   // a ride already under way stays a GPS ride, waiting for it to come back
    this._emit(); }
  else if (!this.seenFix) this._gps('waiting');     // no signal yet: the watch keeps trying
};
P.pause = function () { if (!this._live()) return this; this._flushClock(); this.status = 'paused'; this.pausedAt = this.clock(); this.speed = 0; this.stop = null; this._unlock(); this._save(true); this._emit(); return this; };
P.resume = function () {
  if (this.status !== 'paused') return this; const now = this.clock(); this.pausedMs += now - this.pausedAt; this.pausedAt = 0; this.lastTick = now;
  this.status = this._manual() || this.seenFix ? 'riding' : 'waiting'; this.brk = true; this.hist = []; this.raw = []; this.lastFix = this.lastAny = now; this._lock(); this._emit(); return this;
};
P._close = function () {
  if (this.watch != null && this.geo) try { this.geo.clearWatch(this.watch); } catch (e) { /* fine */ } this.watch = null;
  if (this.timer != null) this.timers.clearInterval(this.timer); this.timer = null;
  if (this.doc && this.doc.removeEventListener) this.doc.removeEventListener('visibilitychange', this._vis); this._unlock();
};
P.finish = function () {
  if (this.status === 'idle' || this.status === 'done') return this.result || null;
  if (this.status !== 'paused') this._flushClock();
  const el = this.status === 'paused' ? Math.max(0, this.pausedAt - this.startedAt) : this._elapsed(); if (!this.pts.length && !this.moving) this.moving = Math.max(0, el - this.pausedMs);  // never got a fix: it's a stopwatch
  this._close(); Recorder.clear(this.store);
  const m = this.moving;
  let done = this.tr ? clamp(this.covered / this.tr.L, 0, 1) : 0; if (done > .97) done = 1;
  this.result = { startedAt: this.startedAt, points: this._line(), t: this.t.slice(), meters: this.meters, movingMs: Math.round(m), elapsedMs: Math.round(el), avgMph: m > 0 ? this.meters / (m / 1000) * MPH : 0, maxMph: this.max * MPH, splits: this.splits.slice(), completed: done };
  this.status = 'done'; this.speed = 0; this._emit(); return this.result;
};
P.discard = function () { this._close(); Recorder.clear(this.store); this.status = 'done'; this.result = null; this._emit(); };
P.setVoice = function (on) { this.voice = !!on; };
P._live = function () { return this.status === 'waiting' || this.status === 'riding' || this.status === 'autopaused'; };
P._manual = function () { return this.gps === 'none' || (this.gps === 'denied' && !this.seenFix); };
P._alarm = function () { this.warned = true; this._say('Your ride isn’t being tracked. Check your phone.'); };

/* ---------- clock, screen, battery ---------- */
P._elapsed = function () {
  if (!this.startedAt) return 0; const end = this.dead && !this.freshFix ? this.dead : this.clock();   // from start to now, stops and pauses included
  return Math.max(0, end - this.startedAt);
};
P._flushClock = function () { const now = this.clock(); if (this.status === 'riding' && this._manual()) this.moving += Math.max(0, now - this.lastTick); this.lastTick = now; };
P._tick = function () {
  const now = this.clock();
  if (this._live()) {
    if (now - this.lastTick > 8000 && !this.why) this.why = 'background';       // timers were frozen
    this._flushClock();
    if (!this._manual() && this.gps !== 'denied') {
      this.blind++; if (this.stop ? this.blind === T.alarmEvery : this.blind % T.alarmEvery === T.alarm) this._alarm();   // stopped is often indoors, so be slower to speak up
      const quiet = now - Math.max(this.lastAny, this.fixWait || 0);
      if (this.seenFix && quiet > T.gap && this.gps !== 'lost') { this._gps('lost'); this.speed = 0; }
      if (quiet > T.rewatch && now - this.watchAt > T.rewatch) this._watch();    // iOS sometimes drops the watch
    }
    if (now - this.savedAt >= T.saveEvery) this._save();
  } else this.lastTick = now;
  this._emit();
};
P._visible = function () {
  if (this.doc.visibilityState === 'hidden') { this.hidden = true; this._save(true); return; }
  if (this.hidden) { this.hidden = false; if (this._live() && this.clock() - this.lastFix > T.gap) this.why = 'background'; }
  if (this._live()) { this._lock(); if (this.gps === 'denied' || (!this._manual() && this.clock() - this.lastAny > 5000)) this._watch(); }
};
P._lock = function () {
  if (!this.wake || !this.wake.request || (this.lock && !this.lock.released)) return; const want = this.lockTry = {};
  try {
    this.wake.request('screen').then(l => { if (this.lockTry !== want || !this._live()) { l.release(); return; } this.lock = l; this._event('wakelock', { on: true }); if (l.addEventListener) l.addEventListener('release', () => { if (this.lock === l) { this.lock = null; this._event('wakelock', { on: false }); } }); },
      () => this._event('wakelock', { on: false }));
  } catch (e) { this._event('wakelock', { on: false }); }
};
P._unlock = function () { this.lockTry = null; const l = this.lock; this.lock = null; if (l) try { const r = l.release(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* fine */ } };

/* ---------- a location fix arrives ---------- */
P._fix = function (g) {
  if (!this._live()) return; const now = this.clock(), c = g.coords || {}, p = [c.latitude, c.longitude];
  if (!isFinite(p[0]) || !isFinite(p[1]) || p[0] == null || p[1] == null) return;
  let ts = +g.timestamp; if (!isFinite(ts) || Math.abs(ts - now) > 36e5 || ts > now) ts = now;
  if (now - ts > T.stale || ts < (this.dead || this.startedAt) - 2000 || (this.lastFix && ts <= this.lastFix)) return;   // cached or repeated
  if (this.gps === 'denied' || this.gps === 'none') this._gps('waiting');
  this.lastAny = now; const acc = c.accuracy > 0 ? c.accuracy : 20;
  this.rough = acc > 1000;                          // Precise Location is off, or only a cell tower so far
  if (acc > T.maxAcc || (!this.seenFix && acc > T.firstAcc && now - this.startedAt < T.firstWait)) { this._gps(this.seenFix || acc <= T.maxAcc * 4 ? 'weak' : 'waiting'); this._emit(); return; }
  this._gps(acc > 30 ? 'weak' : 'ok'); this.freshFix = true; this.blind = 0; this.rough = false; if (this.warned) { this.warned = false; this._say('Tracking again.'); }
  const dop = c.speed != null && isFinite(c.speed) && c.speed >= 0 ? c.speed : null; if (dop > 1.5) this.trusted = true;
  const f = { p, t: ts, acc, dop: this.trusted ? dop : null, hd: c.heading != null && isFinite(c.heading) ? c.heading : null };

  if (!this.k || this.brk) {                                       // first fix, or first after a manual pause
    const first = !this.k; if (!first) this.moved += dist(this.k.p, p) * 1.3;
    this._reset(f); this.brk = false; this.seenFix = true; if (this.status === 'waiting') this.status = 'riding';
    this._point(p, ts, true); this._locate(f); this._emit(); return;
  }
  const dt = (ts - this.lastFix) / 1000;
  if (dt * 1000 > T.gap) { this._gap(f, dt); this._emit(); return; }
  // a jump no bicycle could make: ignore it unless the phone insists
  const jump = dist(this.k.p, p); if (jump > T.maxSpeed * dt + acc + 10) {
    const r = this.rej, l = r[r.length - 1]; if (l && dist(l.p, p) > T.maxSpeed * (ts - l.t) / 1000 + acc + 10) r.length = 0; r.push(f);
    if (r.length >= 5) { r.length = 0; this.moved += jump; this._reset(f); this._point(p, ts, true); this._event('gap', { ms: Math.round(dt * 1000), meters: 0, estimated: false, reason: 'jump', how: 'none', text: 'GPS jumped to a new spot, so I didn’t count that distance.' }); this._locate(f); }
    this._emit(); return;
  }
  this.rej.length = 0; this.every += (dt * 1000 - this.every) * .2;
  const was = this.k.p.slice(), v0 = this.k.v.slice(); this._filter(f, dt); this.lastFix = ts;
  this.raw.push(f); while (this.raw.length && ts - this.raw[0].t > 40000) this.raw.shift();
  const v = this.k.v, vs = Math.hypot(v[0], v[1]), sp = f.dop != null ? f.dop : vs;

  if (this.stop) { if (this._leaving(f)) this._go(f); }
  else {
    // Count only progress in the direction of travel. Judged by the old heading it runs slightly short, by the new one slightly long, so blend.
    const d = xy(was, this.k.p), along = q => { const n = Math.hypot(q[0], q[1]); return n > .8 ? Math.max(0, (d[0] * q[0] + d[1] * q[1]) / n) : 0; };
    const step = vs > .8 ? T.blend * along(v) + (1 - T.blend) * along(v0) : 0;
    this.meters += step; this.moved += step; this.moving += dt * 1000; this.speed = sp;
    this.sp.push(sp); if (this.sp.length > 5) this.sp.shift();
    this.hist.push({ t: ts, p: this.k.p.slice(), m: this.meters, mv: this.moving, n: this.pts.length }); while (ts - this.hist[0].t > 60000) this.hist.shift();
    this._top(f);
    this._point(this.k.p, ts); if (this._still(f)) this._halt(f); else { this._split(); this._locate(f); }
  }
  this._emit();
};
P._top = function (f) {                             // best sustained speed: 5 s of Doppler, or 12 s of distance without it
  if (f.acc > 25) return; const H = this.hist, l = H[H.length - 1];
  if (f.dop != null) { if (this.sp.length === 5) this.max = Math.max(this.max, this.sp.reduce((a, b) => a + b) / 5); return; }
  for (let i = H.length - 1; i >= 0; i--) if (l.t - H[i].t >= 24000) { this.max = Math.max(this.max, (l.m - H[i].m) / ((l.t - H[i].t) / 1000)); return; }
};
P._reset = function (f) { const q = Math.max(3, f.acc * .7) ** 2; this.k = { p: f.p.slice(), v: [0, 0], a: q, b: 0, c: 36 }; this.lastFix = f.t; this.raw = [f]; this.hist = [{ t: f.t, p: f.p.slice(), m: this.meters, mv: this.moving, n: this.pts.length }]; this.sp = []; this.stop = null; };
/* constant-velocity Kalman filter; both axes share one covariance [a b; b c] */
P._filter = function (f, dt) {
  const k = this.k, q = T.accel * T.accel, w = kx(k.p[0]);
  k.p[1] += k.v[0] * dt / w; k.p[0] += k.v[1] * dt / KY;
  k.a += dt * (2 * k.b + dt * k.c) + q * dt ** 4 / 4; k.b += dt * k.c + q * dt ** 3 / 2; k.c += q * dt * dt;
  let r = Math.max(3, f.acc * .7) ** 2; const e = xy(k.p, f.p), n = (e[0] * e[0] + e[1] * e[1]) / (k.a + r); if (n > 14) r *= n / 7;   // distrust outliers
  const s = k.a + r, g = k.a / s, h = k.b / s;
  k.p[1] += g * e[0] / w; k.p[0] += g * e[1] / KY; k.v[0] += h * e[0]; k.v[1] += h * e[1];
  k.c -= h * k.b; k.b *= 1 - g; k.a *= 1 - g;
  if (f.dop != null && (f.dop < .5 || f.hd != null)) {             // Doppler speed is far steadier than position
    const z = f.dop < .5 ? [0, 0] : [f.dop * Math.sin(f.hd * R), f.dop * Math.cos(f.hd * R)], s2 = k.c + .5, G = k.b / s2, H = k.c / s2, i = [z[0] - k.v[0], z[1] - k.v[1]];
    k.p[1] += G * i[0] / w; k.p[0] += G * i[1] / KY; k.v[0] += H * i[0]; k.v[1] += H * i[1]; k.a -= G * k.b; k.b *= 1 - H; k.c *= 1 - H;
  }
};

/* ---------- stopping and starting ---------- */
P._slope = function (ms) {                         // straight-line velocity through recent raw fixes
  const l = this.raw[this.raw.length - 1], a = this.raw.filter(f => l.t - f.t <= ms); if (a.length < 3) return null;
  const n = a.length, o = l.p, q = a.map(f => [(f.t - l.t) / 1000, ...xy(o, f.p)]), m = [0, 1, 2].map(i => q.reduce((s, r) => s + r[i], 0) / n);
  let tt = 0, tx = 0, ty = 0; for (const r of q) { const t = r[0] - m[0]; tt += t * t; tx += t * (r[1] - m[1]); ty += t * (r[2] - m[2]); }
  return { v: tt ? Math.hypot(tx, ty) / tt : 0, span: l.t - a[0].t, mean: [o[0] + m[2] / KY, o[1] + m[1] / kx(o[0])] };
};
/* long enough to judge a stop: 12 s, or longer when the phone only sends a fix every few seconds */
P._win = function () { const r = this.raw, l = r[r.length - 1]; let i = r.length - 1; while (i > 0 && (l.t - r[i].t < T.stillWin * .75 || r.length - i < 3)) i--; return Math.max(T.stillWin, l.t - r[i].t); };
P._still = function (f) {
  if (this.trusted && f.dop != null) { const a = this.raw.filter(r => f.t - r.t <= 4500); let i = this.raw.length - 1; while (i > 0 && f.t - this.raw[i].t < 3500) i--; const n = a.length > 1 && f.t - a[0].t >= 3500 ? a : this.raw.slice(i); return n.length > 1 && f.t - n[0].t >= 3500 && n.every(r => r.dop != null && r.dop < .6); }
  const s = this._slope(this._win()); return !!s && s.span >= T.stillWin * .7 && s.v < T.still;
};
P._halt = function (f) {
  const s = this._slope(f.dop != null ? 4500 : this._win()) || { mean: f.p }, at = s.mean, ps = this.prevStop, H = this.hist;
  if (ps && dist(ps.at, at) < 28 && f.t - ps.left < 45000) { this.meters = ps.m; this.moving = ps.mv; this._cut(ps.n); }   // GPS drift, not a departure
  else {                                           // wind back to when the wheels really stopped
    let i = H.length - 1; const near = f.dop != null ? 5 : 9; while (i > 0 && dist(H[i - 1].p, at) < near) i--;
    const h = H[i], d = dist(h.p, at), v = Math.max(2, i > 2 ? (h.m - H[Math.max(0, i - 5)].m) / Math.max(1, (h.t - H[Math.max(0, i - 5)].t) / 1000) : 3);
    const m = Math.min(this.meters, h.m + d), mv = Math.min(this.moving, h.mv + d / v * 1000); this.meters = m; this.moving = mv; this._cut(h.n); this._point(at, h.t, true);
  }
  this.stop = { at, n: 6, since: f.t, m: this.meters, mv: this.moving, k: this.pts.length }; this.status = 'autopaused'; this.speed = 0; this.sp = []; this.quick = 0; this._event('autopause', {});
};
P._leaving = function (f) {
  const s = this.stop, a = this.raw.slice(-3), mean = [0, 1].map(i => a.reduce((t, r) => t + r.p[i], 0) / a.length), d = dist(s.at, mean);
  this.quick = f.dop != null && f.dop > 1.3 ? (this.quick || 0) + 1 : 0;
  if (this.quick >= 2 || (a.length > 2 && d > Math.max(T.leave, f.acc * 1.3) && !(f.dop != null && f.dop < .4))) return true;
  s.n = Math.min(30, s.n + 1); s.at = [s.at[0] + (f.p[0] - s.at[0]) / s.n, s.at[1] + (f.p[1] - s.at[1]) / s.n]; return false;
};
P._go = function (f) {
  const s = this.stop, d = dist(s.at, this.k.p), sl = this._slope(4500), v = clamp(f.dop != null ? f.dop * .7 : sl ? sl.v : 3, 1.5, 12);
  this.meters += d; this.moved += d; this.moving += Math.min(f.t - s.since, d / v * 1000);
  this.prevStop = { at: s.at, m: s.m, mv: s.mv, n: s.k, left: f.t }; this.stop = null; this.status = 'riding'; this.speed = v;
  this.raw = this.raw.slice(-4); this.hist = [{ t: f.t, p: this.k.p.slice(), m: this.meters, mv: this.moving, n: this.pts.length }];
  this._event('autoresume', { stoppedMs: f.t - s.since }); this._point(this.k.p, f.t, true); this._split(); this._locate(f);
};

/* ---------- lost signal, locked screen, restarted app ---------- */
P._gap = function (f, dt) {
  const from = this.k.p.slice(), s = dist(from, f.p), reason = this.why || (this.hidden ? 'background' : 'signal'), tr = this.tr, usual = clamp(this.moving > 60000 ? this.meters / (this.moving / 1000) : 4.5, 2.5, 9), t0 = this.lastFix, stopped = !!this.stop;
  this.why = null; this.dead = 0; let m = 0, how = 'none', u = null;
  if (s > Math.max(25, f.acc * 1.5) && s / dt < T.maxSpeed) {
    m = s; how = 'straight';
    if (tr && this.joinAt != null && !this.off) {   // did they simply keep to the route?
      let b = null; this._each(f.p, Math.max(30, f.acc), (a, d) => { const x = a - this.u; if (x < s * .9 || x / dt > 12) return; const sp = x / dt; if (x > 4 * s + 500 && (sp < usual * .6 || sp > usual * 1.4)) return; const c = d + x * .02; if (!b || c < b.c) b = { c, a }; });
      if (b) { u = b.a; m = u - this.u; how = 'route'; }
    }
  }
  if (how === 'route') { for (const [p, w] of tr.slice(this.u, u)) this._point(p, t0 + w * dt * 1000, true); }
  this.meters += m; this.moving += m ? Math.min(dt * 1000, m * (how === 'straight' ? 1.3 : 1) / usual * 1000) : 0; this.moved += Math.max(m, s);
  this._reset(f); if (this.status === 'autopaused') this.status = 'riding'; this._point(f.p, f.t, true);
  if (how === 'route') { this.covered += u - this.u; this._pass(this.u, u); this.u = u; this.moved = 0; this.bad = null; }
  const lead = { background: 'The screen was off for ', restart: 'The app was closed for ', signal: 'No GPS for ' }[reason] + span(dt * 1000);
  const text = m ? how === 'route' ? `${lead}. I filled in ${miles(m)} from your route.` : `${lead}. I counted ${miles(m)} in a straight line, so the real distance is a bit longer.` : `${lead}. You hadn’t moved, so nothing is missing.`;
  if (m || !stopped || dt > 60) this._event('gap', { ms: Math.round(dt * 1000), meters: m, estimated: m > 0, reason, how, text });
  this._split(true); this._locate(f);
};

/* ---------- track and splits ---------- */
P._point = function (p, ts, force) {
  const l = this.pts[this.pts.length - 1], s = Math.round((ts - this.startedAt) / 1000); if (l && dist(l, p) < (force ? 1 : T.pointEvery)) return;
  this.pts.push([Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]); this.t.push(Math.max(s, this.t.length ? this.t[this.t.length - 1] : 0));
};
P._line = function () {                            // the saved track, with the last of the wobble taken out
  const p = this.pts, n = p.length - 1; return p.map((q, i) => !i || i === n || dist(p[i - 1], q) > 25 || dist(q, p[i + 1]) > 25 ? q.slice() : [0, 1].map(k => Math.round((p[i - 1][k] + 2 * q[k] + p[i + 1][k]) * 25e4) / 1e6));
};
P._cut = function (n) { if (this.pts.length > n) { this.pts.length = Math.max(1, n); this.t.length = Math.max(1, n); } };
P._split = function (quiet) {
  const n0 = this.splits.length, n = Math.floor(this.meters / MI); if (n <= n0) return;
  const over = this.meters - n * MI, each = (this.moving - this.splitAt) * (1 - over / (this.meters - n0 * MI)) / (n - n0);
  for (let i = n0; i < n; i++) { const ms = Math.max(1, Math.round(each)), s = { mile: i + 1, ms, mph: Math.round(36e6 / ms) / 10 }; this.splits.push(s); this.splitAt += each; if (i === n - 1) { const text = `Mile ${i + 1}. ${s.mph.toFixed(1)} miles an hour.`; this._event('split', { ...s, text }); if (!quiet) this._say(text); } }
};

/* ---------- where on the route ---------- */
P._each = function (p, lim, fn) {                   // unwrapped, so a loop joined half way still runs to the end
  const { tr, joinAt } = this, lo = (joinAt || 0) - 60; tr.scan(p, lim, (a, d, h) => { if (a >= lo && a <= this.end + 1) fn(a, d, h); if (tr.closed && joinAt > 0 && a + tr.L <= this.end + 30) fn(a + tr.L, d, h); });
};
P._locate = function (f) {
  const tr = this.tr; if (!tr) return; const p = this.k.p, v = this.k.v, sp = Math.hypot(v[0], v[1]), hd = sp > 2 ? Math.atan2(v[0], v[1]) / R : null, lim = Math.max(35, f.acc * 1.3);
  const wrong = h => hd == null ? 0 : turnBy(hd, h);
  if (this.joinAt == null) { this._join(f, p, wrong); return; }
  // 1. expected spot: a little ahead of last time
  const exp = this.u + this.moved; let w = null, near = Infinity, back = false;
  this._each(p, lim, (a, d, h) => { const g = wrong(h); if (d < near) { near = d; back = g > 130; } if (a < this.u - 30 || a > this.u + this.moved * 1.3 + 50 || g > 130) return; const c = d + .15 * Math.abs(a - exp) + (g > 75 ? 30 : 0); if (!w || c < w.c) w = { c, a, d }; });
  this.offBy = near < Infinity ? near : tr.away(p);
  if (w && this.off && w.d > Math.max(20, f.acc)) w = null;
  if (w) {
    if (this.off && ++this.backN < 2) return;
    if (this.off) this._rejoin(0);
    this.bad = this.cand = null; if (w.a > this.u) { this.covered += w.a - this.u; this.u = w.a; } this.moved = 0; this._cues(sp); return;
  }
  this.backN = 0; const b = this.bad || (this.bad = { t: f.t, n: 0 }); b.n++;
  // 2. somewhere else on the route: a shortcut, or doubling back
  let c = null; this._each(p, Math.max(22, f.acc), (a, d, h) => { if (hd == null || wrong(h) > 60) return; const x = a - this.u, k = d + (x >= 0 ? x * .01 : 30 - x * .05); if (!c || k < c.k) c = { k, a }; });
  if (c) {
    const l = this.cand; if (l && Math.abs(c.a - l.a - (this.moved - l.mv)) < 45) { l.n++; l.a = c.a; l.mv = this.moved; } else this.cand = { a: c.a, from: this.moved, mv: this.moved, n: 1 };
    const q = this.cand, x = q.a - this.u; if (q.n >= (Math.abs(x) > tr.L * .3 ? 6 : 4) && q.mv - q.from > 18) { this.bad = null; const was = this.u; this.u = q.a; this.moved = 0; this.cand = null; if (x > 0) this._pass(was, q.a); if (this.off) this._rejoin(x); else if (x > 60) this._event('skipped', { meters: x }); this._cues(sp); return; }
  } else this.cand = null;
  if (!this.off && f.t > this.grace && b.n >= 3 && (f.t - b.t >= 6000 || (this.offBy > 80 && f.t - b.t >= 3000))) {
    this.off = true; this.backN = 0; const rev = back && near < 25; const text = rev ? 'You’re riding the route backwards.' : 'You’re off the route.'; this._event('offroute', { offBy: this.offBy, reverse: rev, along: this.u, text }); if (!this.reroutes) this._say(text);
  }
};
P._rejoin = function (skip) { this.off = false; this.backN = 0; this._event('onroute', { skipped: Math.max(0, skip) }); this._say('Back on the route.'); };
P._join = function (f, p, wrong) {
  const tr = this.tr, start = dist(p, tr.p[0]); let b = null, any = Infinity;
  tr.scan(p, 400, (a, d, h) => { if (d < any) any = d; const early = a < 250 && start < 300; if (d > Math.max(35, f.acc * 1.3) || (!early && wrong(h) > 60)) return; const c = d + (early ? a * .02 : 60); if (!b || c < b.c) b = { c, a, early }; });
  this.offBy = any < Infinity ? any : tr.away(p);
  if (b && b.early) return this._joined(0, b.a);
  // well away from the start: wait until they're clearly riding along it, unless the first fix is right by the start
  if (b && start > 120) { const l = this.cand; if (l && Math.abs(b.a - l.a - (this.moved - l.mv)) < 45) { l.n++; l.a = b.a; l.mv = this.moved; if (l.n >= 4 && l.mv - l.from > 18) return this._joined(l.first, b.a); } else this.cand = { a: b.a, first: b.a, from: this.moved, mv: this.moved, n: 1 }; } else this.cand = null;
  if (!this.off && this.moved > 200 && this.offBy > 40 && this.status !== 'paused') { this.off = true; const text = 'You’re not on the route yet.'; this._event('offroute', { offBy: this.offBy, reverse: false, early: true, along: 0, text }); }
};
P._joined = function (from, at) {
  this.joinAt = from; this.u = at; this.moved = 0; this.cand = this.bad = null; this.end = this.tr.closed ? from + this.tr.L : this.tr.L; this.covered += from ? Math.max(0, at - from) : at;
  if (from) this.tr.cues.forEach(c => { if (c.t === 'start' || c.t === 'finish') this.stage[c.i] = 3; });
  if (this.off) this._rejoin(0); else this._event('joined', { along: from }); this._cues(0);
};

/* ---------- turn-by-turn ---------- */
P._ahead = function () {                            // upcoming cues as [cue, metres away], nearest first
  const { tr, u, joinAt } = this; if (!tr || joinAt == null) return []; const o = [];
  for (const c of tr.cues) { if (this.stage[c.i] >= 2) continue; const a = c.d + (joinAt > 0 && c.d < joinAt ? tr.L : 0); if (a > this.end + 1) continue; if (a - u > -20) o.push([c, a - u]); }
  return o.sort((a, b) => a[1] - b[1] || a[0].i - b[0].i);
};
P._pass = function (a, b) { for (const c of this.tr.cues) for (const x of [c.d, c.d + this.tr.L]) if (x > a - 20 && x < b - 5 && (x <= this.tr.L || this.joinAt > 0) && !(this.stage[c.i] >= 2)) this.stage[c.i] = 3; };
P._cues = function (sp) {
  if (this.status === 'paused') return;
  const s = Math.max(sp, 2.5), near = clamp(s * (4.5 + this.every / 1000), 20, 60), far = clamp(s * 25, 90, 230);
  for (let g = 0; g < 4; g++) {
    const q = this._ahead(); if (!q.length) break; const [c, d] = q[0], nx = q[1];
    if (d <= near) {
      this.stage[c.i] = 2; let text = c.t === 'finish' ? 'That’s the loop. Nice ride.' : cap(phrase(c)); if (nx && nx[1] - d < 70 && !/finish|straight/.test(nx[0].t) && c.t !== 'start') text += ', then ' + phrase(nx[0]).replace(/ (on|onto) .*/, '');
      this._event('cue', { stage: 'near', cue: c, index: c.i, inMeters: Math.max(0, d), text }); this._say(text); if (c.t !== 'finish') this.told = c; if (c.t === 'finish') this._arrive(); continue;
    }
    if (d <= far && d > near + 25 && !this.stage[c.i] && c.t !== 'straight') { this.stage[c.i] = 1; const text = `In ${feet(d)} feet, ${phrase(c)}`; this._event('cue', { stage: 'far', cue: c, index: c.i, inMeters: d, text }); this._say(text); }
    // half a mile's warning when it has been a while, and how long to stay on a road once he's on it
    else if (d > 640 && d <= 830 && !this.prep[c.i] && !/straight|finish/.test(c.t) && c.d - (this.told ? this.told.d : 0) > 1900) { this.prep[c.i] = 1; this._say(`In half a mile, ${phrase(c)}`); }
    else if (this.told && d > 900) { const past = c.d - d - this.told.d; if (past > 35) { if (past < 400) { const n = this.told.name; this._say(`${n ? 'Stay on ' + n : 'Keep going'} for ${away(d)}.`); } this.told = null; } }
    break;
  }
  if (this.end - this.u < 25) this._arrive();
};
P._arrive = function () { if (this.arrived || this.covered < this.tr.L * .5) return; this.arrived = true; this._event('arrived', { completed: clamp(this.covered / this.tr.L, 0, 1) }); };

/* ---------- output ---------- */
P._gps = function (g) { if (this.gps === g) return; this.gps = g; this._event('gps', { gps: g }); };
P._event = function (type, d) { try { this.onEvent({ type, ...d }); } catch (e) { if (root.console) console.error(e); } };
P._say = function (s) { if (this.voice && this.speak) try { this.speak(s); } catch (e) { /* voice is a bonus */ } };
P.state = function () {
  const now = this.clock(), live = this.status === 'riding', mv = this.moving + (live && !this._manual() && this.lastFix && this.gps !== 'lost' && this.gps !== 'denied' ? clamp(now - this.lastFix, 0, 4000) : live && this._manual() ? Math.max(0, now - this.lastTick) : 0);
  const k = this.k, avg = this.moving > 0 ? this.meters / (this.moving / 1000) : 0, a = this.status === 'done' ? [] : this._ahead().filter(x => x[0].t !== 'start'), on = this.tr && this.joinAt != null, left = on ? Math.max(0, this.end - this.u) : this.tr ? this.tr.L : null, l = this.raw[this.raw.length - 1];
  return {
    status: this.status, gps: this.gps, seen: this.seenFix, blind: this.blind, rough: this.rough, meters: this.meters, movingMs: mv, elapsedMs: this._elapsed(), stoppedMs: Math.max(0, this._elapsed() - mv), stopMs: this.stop ? Math.max(0, now - this.stop.since) : this.status === 'paused' ? now - this.pausedAt : 0, mph: live ? this.speed * MPH : 0, avgMph: avg * MPH, maxMph: this.max * MPH,
    pos: k ? { lat: k.p[0], lon: k.p[1], acc: l ? l.acc : null, heading: Math.hypot(k.v[0], k.v[1]) > 1.5 ? (Math.atan2(k.v[0], k.v[1]) / R + 360) % 360 : null } : null,
    alongMeters: on ? (this.u > this.tr.L ? this.u - this.tr.L : this.u) : 0, remainingMeters: left, offRoute: this.off, offBy: this.offBy,
    next: a[0] ? { cue: a[0][0], inMeters: Math.max(0, a[0][1]) } : null, after: a[1] ? a[1][0] : null, splits: this.splits, etaMs: left == null ? null : left / clamp(this.moving > 120000 ? avg : 4.9, 1.5, 12) * 1000,
  };
};
P._emit = function () { try { this.onUpdate(this.state()); } catch (e) { if (root.console) console.error(e); } };

/* ---------- surviving a killed tab ---------- */
const KEEP = ['startedAt', 'pausedMs', 'pausedAt', 'meters', 'moving', 'max', 'splits', 'splitAt', 'u', 'joinAt', 'end', 'moved', 'off', 'covered', 'stage', 'arrived', 'lastFix', 'seenFix', 'trusted'];
P._save = function (force) {
  if (!this.store || (!this._live() && this.status !== 'paused')) return; const now = this.clock(); this.savedAt = now;
  const s = { v: 1, savedAt: now, status: this.status, gps: this.gps, pos: this.k && this.k.p }; for (const k of KEEP) s[k] = this[k];
  const pack = step => { const keep = (_, i) => i % step === 0 || i === this.pts.length - 1; let l = 0; return JSON.stringify({ ...s, line: X.encodeLine(this.pts.filter(keep)), t: this.t.filter(keep).map(x => { const d = x - l; l = x; return d; }) }); };
  for (const step of [1, 3, 10]) try { this.store.setItem(KEY, pack(step)); this.saveOk = true; return; } catch (e) { /* storage full: save a coarser line */ }
  if (this.saveOk) { this.saveOk = false; this._event('storage', { ok: false, text: 'This phone’s storage is full, so the ride can’t be backed up while you go. Keep the app open.' }); }
};
Recorder.recover = function (store) {
  try {
    const s = JSON.parse(store.getItem(KEY)); if (!s || s.v !== 1 || !s.startedAt || typeof s.line !== 'string' || !Array.isArray(s.t)) return null;
    let l = 0; s.points = X.decodeLine(s.line); s.t = s.t.map(d => l += d); if (s.points.length !== s.t.length) return null;
    s.movingMs = s.moving; try { s.route = JSON.parse(store.getItem(RKEY)); } catch (e) { s.route = null; } return s;
  } catch (e) { return null; }
};
Recorder.clear = function (store) { try { store.removeItem(KEY); store.removeItem(RKEY); } catch (e) { /* nothing stored */ } };
Recorder.resume = function (s, o = {}) {
  const r = new Recorder({ ...o, route: o.route || s.route || null }), now = r.clock(); for (const k of KEEP) if (s[k] !== undefined) r[k] = s[k];
  if (!r.tr) r.joinAt = null; r.pts = s.points.map(p => p.slice()); r.t = s.t.slice(); r.splits = s.splits.slice(); r.stage = { ...s.stage };
  if (s.pos) { r.k = { p: s.pos.slice(), v: [0, 0], a: 100, b: 0, c: 9 }; r.raw = []; r.hist = []; }
  r.lastTick = r.fixWait = now; r.lastAny = now; r.savedAt = now;
  if (s.status === 'paused') { r.status = 'paused'; r._open(); r._unlock(); }
  else { r.dead = s.savedAt; r.why = 'restart'; r.status = r.seenFix ? 'riding' : 'waiting'; r._open(); }
  r._emit(); return r;
};

Recorder.phrase = phrase; Recorder.away = away; root.Recorder = Recorder; if (typeof module !== 'undefined' && module.exports) module.exports = Recorder;
})(typeof self !== 'undefined' ? self : globalThis);
