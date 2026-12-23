/* Long Way Home — ride statistics, segments, file import/export, daylight.
   Pure functions, no DOM. Global `Stats` in the browser, module.exports in Node. */
(function (root) {
'use strict';
const X = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.Engine;
const MI = 1609.344, FT = 3.28084, DAY = 864e5, RAD = Math.PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const by = (a, f) => a.reduce((b, x) => b === null || f(x) > f(b) ? x : b, null);
const plain = v => String(Math.round(v * 10) / 10);
const msOf = r => r.movingMs || r.elapsedMs || 0;
const mphOf = r => msOf(r) && r.meters ? r.meters / MI / (msOf(r) / 36e5) : 0;

/* ---------- calendar (local time, weeks start Monday) ---------- */
const dayStart = ms => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const weekStart = (ms, off = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7 + off * 7).getTime(); };
const dayNo = ms => { const d = new Date(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
const weekNo = ms => Math.floor((dayNo(ms) + 3) / 7);              // 1 Jan 1970 was a Thursday
const valid = (rides, now) => rides.filter(r => r && r.meters > 0 && Number.isFinite(r.date) && (now === undefined || r.date <= now + DAY));
const total = rs => ({ miles: rs.reduce((t, r) => t + r.meters, 0) / MI, rides: rs.length, hours: rs.reduce((t, r) => t + msOf(r), 0) / 36e5, climbFt: rs.reduce((t, r) => t + (r.up || 0), 0) * FT });
function streaks(rides, now) {
  const w = [...new Set(rides.map(r => weekNo(r.date)))].sort((a, b) => a - b); let best = 0, run = 0, cur = 0; const at = now === undefined ? null : weekNo(now);
  w.forEach((x, i) => { run = i && w[i - 1] === x - 1 ? run + 1 : 1; best = Math.max(best, run); if (at !== null && (x === at || x === at - 1)) cur = run; });
  return { current: cur, best, rodeThisWeek: w.includes(at) };
}
function summary(rides, now = Date.now()) {
  const rs = valid(rides, now), d = new Date(now), w = weekNo(now), into = now - weekStart(now);
  const inW = k => rs.filter(r => weekNo(r.date) === k), last = inW(w - 1), lw = weekStart(now, -1), l = by(rs, r => r.meters);
  const week = total(inW(w)), lastWeek = total(last), lastWeekSoFar = total(last.filter(r => r.date - lw <= into));
  return { week, lastWeek, lastWeekSoFar, vsLastWeek: week.miles - lastWeekSoFar.miles,
    month: total(rs.filter(r => { const q = new Date(r.date); return q.getMonth() === d.getMonth() && q.getFullYear() === d.getFullYear(); })),
    year: total(rs.filter(r => new Date(r.date).getFullYear() === d.getFullYear())), all: total(rs),
    longest: l && { id: l.id, name: l.name, date: l.date, miles: l.meters / MI }, streak: streaks(rs, now) };
}
function weekly(rides, now = Date.now(), n = 12) {
  const rs = valid(rides, now), o = [], k = weekNo(now);
  for (let i = n - 1; i >= 0; i--) { const q = rs.filter(r => weekNo(r.date) === k - i), s = weekStart(now, -i); o.push({ start: s, miles: total(q).miles, rides: q.length, label: monthDay(s) }); }
  return o;
}
function progress(rides, goal, now = Date.now()) {
  const m = total(valid(rides, now).filter(r => weekNo(r.date) === weekNo(now))).miles, g = Math.max(0, +goal || 0), daysLeft = 7 - (new Date(now).getDay() + 6) % 7, left = Math.max(0, g - m);
  return { miles: m, goal: g, left, pct: g ? clamp(m / g, 0, 1) : 0, done: g > 0 && m >= g, daysLeft,
    text: !g ? '' : m >= g ? `Goal met: ${plain(m)} of ${plain(g)} mi` : `${plain(left)} mi to go, ${daysLeft === 1 ? 'last day' : daysLeft + ' days left'}` };
}

/* ---------- tracks with time ---------- */
const varint = v => { let s = ''; v = v < 0 ? -2 * v - 1 : 2 * v; while (v >= 32) { s += String.fromCharCode((32 | (v % 32)) + 63); v = Math.floor(v / 32); } return s + String.fromCharCode(v + 63); };
function encodeTimes(sec) { let p = 0, s = ''; for (const v of sec) { const r = Math.round(v); s += varint(r - p); p = r; } return s; }
function decodeTimes(str) { let t = 0; return X.decode(str || '').map(v => t += v); }
/* runs of believable movement: a GPS jump (over 60 mph) splits the track */
function runs(ride) {
  if (!ride.line || !ride.t) return []; const p = X.decodeLine(ride.line), t = decodeTimes(ride.t); if (p.length < 2 || p.length !== t.length) return [];
  const o = []; let c = { d: [0], t: [t[0]] };
  for (let i = 1; i < p.length; i++) {
    const d = X.dist(p[i - 1], p[i]), dt = t[i] - t[i - 1];
    if (dt < 0 || d > 30 && d / Math.max(dt, 1) > 27) { if (c.d.length > 1) o.push(c); c = { d: [0], t: [t[i]] }; } else { c.d.push(c.d[c.d.length - 1] + d); c.t.push(t[i]); }
  }
  if (c.d.length > 1) o.push(c); return o;
}
function fastest(ride, meters) {                  // seconds for the quickest stretch of that length, or null
  let best = Infinity;
  for (const { d, t } of runs(ride)) {
    const n = d.length; if (d[n - 1] < meters) continue;
    const at = (x, i) => { const w = d[i + 1] - d[i]; return w > 0 ? t[i] + (t[i + 1] - t[i]) * (x - d[i]) / w : t[i]; };
    let j = 0; for (let i = 0; i < n; i++) { const x = d[i] - meters; if (x < 0) continue; while (j < n - 2 && d[j + 1] <= x) j++; best = Math.min(best, t[i] - at(x, j)); }   // ends on a point
    j = 0; for (let i = 0; i < n; i++) { const x = d[i] + meters; if (x > d[n - 1]) break; while (j < n - 2 && d[j + 1] < x) j++; best = Math.min(best, at(x, j) - t[i]); }     // starts on a point
  }
  return best < Infinity && best > 0 && meters / best < 18 ? best : null;
}
/* total time out, time rolling, and the difference. Older rides left pauses out of the total, so trust the track if it runs longer. */
function clockOf(r) {
  const T = r.t ? decodeTimes(r.t) : null, el = Math.max(r.elapsedMs || 0, T && T.length ? T[T.length - 1] * 1000 : 0), mv = r.movingMs || 0; return { totalMs: el >= mv && el ? el : mv || null, movingMs: mv || null, stoppedMs: el && mv ? Math.max(0, el - mv) : null };
}
/* climbing and dropping so far at each sample, ignoring wobbles smaller than `tol` metres */
function climbs(z, tol = 2.5) {
  const up = [0], dn = [0], turn = [0]; let lo = 0, hi = 0, dir = 0; for (let i = 1; i < z.length; i++) { if (z[i] > z[hi]) hi = i; if (z[i] < z[lo]) lo = i; if (dir >= 0 && z[hi] - z[i] > tol) { if (z[hi] - z[turn[turn.length - 1]] > tol || dir > 0) turn.push(hi); dir = -1; lo = i; hi = i; } else if (dir <= 0 && z[i] - z[lo] > tol) { if (z[turn[turn.length - 1]] - z[lo] > tol || dir < 0) turn.push(lo); dir = 1; hi = i; lo = i; } }
  turn.push(z.length - 1); for (let k = 1; k < turn.length; k++) { const a = turn[k - 1], b = turn[k], rise = z[b] - z[a], real = Math.abs(rise) > tol; let m = z[a]; for (let i = a + 1; i <= b; i++) { const v = rise > 0 ? Math.max(m, Math.min(z[i], z[b])) : Math.min(m, Math.max(z[i], z[b])); up[i] = up[i - 1] + (real && rise > 0 ? v - m : 0); dn[i] = dn[i - 1] + (real && rise < 0 ? m - v : 0); m = v; } } return { up, dn };
}
const lerp = (X1, Y, x) => { if (x <= X1[0]) return Y[0]; let i = 1, h = X1.length - 1; if (x >= X1[h]) return Y[h]; while (i < h) { const m = (i + h) >> 1; if (X1[m] < x) i = m + 1; else h = m; } const w = X1[i] - X1[i - 1]; return w > 0 ? Y[i - 1] + (Y[i] - Y[i - 1]) * (x - X1[i - 1]) / w : Y[i]; };
/* one row per mile: rolling time, average and top speed, feet up and down, and any time stopped. H is a finer height profile, if there is one. */
function mileSplits(r, H) {
  if (!r.line || !(r.meters > 160)) return []; const p = X.decodeLine(r.line), T = r.t ? decodeTimes(r.t) : null, timed = T && T.length === p.length, c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + X.dist(p[i - 1], p[i])); const L = c[c.length - 1] || 1, k = r.meters / L; for (let i = 0; i < c.length; i++) c[i] *= k;
  const mv = [0], best = [0]; let j = 0; if (timed) for (let i = 1; i < p.length; i++) { const d = c[i] - c[i - 1], dt = T[i] - T[i - 1]; mv.push(mv[i - 1] + (dt <= 0 ? 0 : d / dt >= .9 && dt < 60 ? dt : Math.min(dt, d / 3))); while (T[i] - T[j + 1] >= 12) j++; const w = T[i] - T[j], v = (c[i] - c[j]) / w; best.push(w >= 12 && w <= 40 && v < 27 ? v : 0); }
  const scale = timed && r.movingMs && mv[mv.length - 1] > 0 ? r.movingMs / 1000 / mv[mv.length - 1] : 1, cap = r.maxMph ? r.maxMph / 3600 * MI : 27, P = H && H.d && H.d.length > 2 ? H : r.prof && r.prof.d && r.prof.d.length > 2 ? r.prof : null; let G = null, pd = null;
  if (P) { const top = P.L || P.d[P.d.length - 1], G0 = climbs(P.z), sum = G0.up[G0.up.length - 1], f = r.up > 0 && sum > 0 ? clamp(r.up / sum, .6, 1.6) : 1; pd = P.d.map(d => d * r.meters / top); G = { up: G0.up.map(v => v * f), dn: G0.dn.map(v => v * f) }; }
  const o = [], n = Math.ceil(r.meters / MI - .05) || 1, S = (r.splits || []).filter(s => s && s.ms > 0); let used = 0;
  for (let m = 0; m < n; m++) {
    const a = m * MI, b = m === n - 1 ? r.meters : (m + 1) * MI, s = { mile: m + 1, meters: b - a, from: a, to: b, whole: b - a >= MI * .95 };
    if (timed) { s.ms = S[m] && b - a <= MI * 1.001 && s.whole && S[m].mile === m + 1 ? S[m].ms : (lerp(c, mv, b) - lerp(c, mv, a)) * scale * 1000; if (m === n - 1 && r.movingMs && S.length === m) s.ms = Math.max(0, r.movingMs - used); used += s.ms; s.totalMs = Math.max(s.ms, (lerp(c, T, b) - lerp(c, T, a)) * 1000); s.stoppedMs = s.totalMs - s.ms; s.mph = s.ms > 0 ? (b - a) / MI / (s.ms / 36e5) : 0; let v = 0; for (let i = 0; i < c.length; i++) if (c[i] > a && c[i] <= b + 1) v = Math.max(v, best[i]); s.top = Math.max(s.mph, Math.min(v, cap) * 3600 / MI); }
    else if (S[m] && s.whole) { s.ms = S[m].ms; s.mph = S[m].mph; }
    if (G) { s.up = (lerp(pd, G.up, b) - lerp(pd, G.up, a)) * FT; s.down = (lerp(pd, G.dn, b) - lerp(pd, G.dn, a)) * FT; }
    o.push(s);
  }
  return o;
}
function timing(points, times) {                  // for imports: elapsed, moving, top speed
  if (!times || times.length < 2) return { elapsedMs: null, movingMs: null, maxMph: null };
  let mv = 0, top = 0, j = 0; const c = [0];
  for (let i = 1; i < points.length; i++) { const d = X.dist(points[i - 1], points[i]), dt = times[i] - times[i - 1]; c.push(c[i - 1] + d); if (dt > 0 && d / dt > .7 && d / dt < 27) mv += dt; }
  for (let i = 1; i < points.length; i++) { while (times[i] - times[j + 1] >= 10) j++; const dt = times[i] - times[j], v = (c[i] - c[j]) / dt; if (dt >= 10 && dt <= 40 && v < 27) top = Math.max(top, v); }
  return { elapsedMs: (times[times.length - 1] - times[0]) * 1000, movingMs: mv * 1000, maxMph: top ? top * 3600 / MI : null };
}

/* ---------- records and pace ---------- */
function records(rides) {
  const rs = valid(rides), pick = (r, v) => r && { id: r.id, name: r.name, date: r.date, ...v }, l = by(rs, r => r.meters), c = by(rs.filter(r => r.up > 0), r => r.up);
  const f = by(rs.filter(r => r.meters >= 5 * MI && mphOf(r) > 3 && mphOf(r) < 35), mphOf), wk = new Map();
  for (const r of rs) { const k = weekNo(r.date), w = wk.get(k) || { start: weekStart(r.date), miles: 0, rides: 0 }; w.miles += r.meters / MI; w.rides++; wk.set(k, w); }
  const splits = {}; for (const mi of [5, 10, 20]) { let b = null; for (const r of rs) if (r.t && r.meters >= mi * MI * .98) { const s = fastest(r, mi * MI); if (s && (!b || s < b.seconds)) b = pick(r, { seconds: s, mph: mi / (s / 3600) }); } splits[mi] = b; }
  return { longest: pick(l, l && { miles: l.meters / MI }), climb: pick(c, c && { feet: c.up * FT }), fastest: pick(f, f && { mph: mphOf(f) }), biggestWeek: by([...wk.values()], w => w.miles), splits };
}
/* ---------- the numbers page: any week, month or year, and everything since the first ride ---------- */
const okPace = r => mphOf(r) > 3 && mphOf(r) < 35;
function roll(rs) {                               // everything worth knowing about a set of rides
  const timed = rs.filter(okPace), l = by(rs, r => r.meters), rated = rs.filter(r => r.rating), ms = timed.reduce((t, r) => t + msOf(r), 0), of = k => rs.reduce((t, r) => t + (r.feat ? (r.feat[k] || 0) * r.meters : 0), 0) / MI, t = total(rs);
  return { ...t, days: new Set(rs.map(r => dayNo(r.date))).size, perRide: rs.length ? t.miles / rs.length : 0, longest: l && { id: l.id, name: l.name, miles: l.meters / MI }, mph: ms ? timed.reduce((q, r) => q + r.meters, 0) / MI / (ms / 36e5) : 0,
    maxMph: Math.max(0, ...rs.map(r => r.maxMph || 0)), stars: rated.length ? rated.reduce((q, r) => q + r.rating, 0) / rated.length : 0, stopped: rs.reduce((q, r) => { const c = clockOf(r); return q + (c.stoppedMs || 0); }, 0) / 36e5, path: of('path'), water: of('water'), green: of('green') };
}
function span(kind, ms, off = 0) {
  const d = new Date(ms), y = d.getFullYear(), m = d.getMonth(), at = (...a) => new Date(...a).getTime();
  return kind === 'week' ? { start: weekStart(ms, off), end: weekStart(ms, off + 1) } : kind === 'month' ? { start: at(y, m + off, 1), end: at(y, m + off + 1, 1) } : { start: at(y + off, 0, 1), end: at(y + off + 1, 0, 1) };
}
const nextDay = ms => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };
function runUp(rs, start, end) {                  // running total of miles at the end of each day
  const q = [...rs].sort((a, b) => a.date - b.date), o = []; let i = 0, m = 0; for (let d = start; d < end; d = nextDay(d)) { const e = nextDay(d); while (i < q.length && q[i].date < e) m += q[i++].meters / MI; o.push(m); } return o;
}
function period(rides, kind, at, now = Date.now()) {
  const rs = valid(rides, now), first = rs.reduce((a, r) => Math.min(a, r.date), now), pick = (a, b) => rs.filter(r => r.date >= a && r.date < b), all = kind === 'all';
  const sp = all ? { start: dayStart(first), end: nextDay(Math.max(now, ...rs.map(r => r.date))) } : span(kind, at), isNow = all || now >= sp.start && now < sp.end, inside = pick(sp.start, sp.end), buckets = [];
  let unit = kind === 'year' ? 'month' : 'day'; if (all) { const a = new Date(first), b = new Date(now); unit = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() < 24 ? 'month' : 'year'; }
  for (let s = unit === 'day' ? sp.start : span(unit, sp.start).start; s < sp.end;) { const e = unit === 'day' ? nextDay(s) : span(unit, s).end; buckets.push({ start: s, end: e, now: now >= s && now < e, ...roll(pick(s, e)) }); s = e; }
  const o = { kind, unit, ...sp, isNow, ...roll(inside), rideIds: inside.map(r => r.id), buckets, run: runUp(inside, sp.start, isNow ? Math.min(sp.end, nextDay(now)) : sp.end), hasPrev: !all && first < sp.start, hasNext: !all && now >= sp.end };
  if (!all) {
    const b = span(kind, sp.start, -1), before = pick(b.start, b.end), cut = isNow ? Math.min(b.end, b.start + now - sp.start) : b.end;
    o.prev = { ...b, ...roll(before), soFar: roll(before.filter(r => r.date <= cut)), run: runUp(before, b.start, b.end) };
    const from = Math.max(sp.start, dayStart(first)), gone = (now - from) / DAY; if (isNow && kind !== 'week' && gone >= (kind === 'year' ? 28 : 7) && inside.length > 1) o.onPace = o.miles + o.miles / gone * (sp.end - now) / DAY;
  }
  return o;
}
/* one row per week, month or year since the first ride, newest first, with the running total */
function history(rides, kind, now = Date.now()) {
  const rs = valid(rides, now); if (!rs.length) return []; const o = [], m = new Map(); let sum = 0; for (const r of rs) { const k = span(kind, r.date).start; m.has(k) ? m.get(k).push(r) : m.set(k, [r]); }
  const last = Math.max(now, ...rs.map(r => r.date)); for (let s = Math.min(...m.keys()); s <= last;) { const e = span(kind, s).end, t = roll(m.get(s) || []); sum += t.miles; o.push({ start: s, end: e, now: now >= s && now < e, ...t, sum }); s = e; }
  return o.reverse();
}
/* Eddington number: the most E for which he has ridden E miles or more on E different days */
function eddington(days) { const d = [...days].sort((a, b) => b - a); let e = 0; while (e < d.length && d[e] >= e + 1) e++; return { n: e, more: e + 1 - d.filter(v => v >= e + 1).length }; }
function lifetime(rides, now = Date.now()) {
  const rs = valid(rides, now), t = roll(rs), day = new Map(); for (const r of rs) day.set(dayNo(r.date), (day.get(dayNo(r.date)) || 0) + r.meters / MI);
  const cut = (labels, f) => labels.map((label, i) => { const q = rs.filter(r => f(r) === i); return { label, rides: q.length, miles: total(q).miles, mph: roll(q).mph }; }), below = (v, a) => { const i = a.findIndex(x => v < x); return i < 0 ? a.length : i; };
  const nos = [...day.keys()].sort((a, b) => a - b); let run = 0, best = 0; nos.forEach((d, i) => { run = i && nos[i - 1] === d - 1 ? run + 1 : 1; best = Math.max(best, run); });
  const first = rs.length ? Math.min(...rs.map(r => r.date)) : null, weeks = first === null ? 0 : weekNo(now) - weekNo(first) + 1;
  return { ...t, first, weeks, perWeek: weeks > 0 ? t.miles / weeks : 0, streak: streaks(rs, now), dayStreak: best, eddington: eddington(day.values()), days: day.size, byDay: day,
    weekday: cut(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], r => (new Date(r.date).getDay() + 6) % 7),
    clock: cut(['Before 8 am', '8 to 11 am', '11 am to 2 pm', '2 to 5 pm', 'After 5 pm'], r => below(new Date(r.date).getHours(), [8, 11, 14, 17])),
    lengths: cut(['Under 5 mi', '5 to 10 mi', '10 to 15 mi', '15 to 25 mi', '25 mi and up'], r => below(r.meters / MI, [5, 10, 15, 25])),
    ratings: cut(['1 star', '2 stars', '3 stars', '4 stars', '5 stars'], r => r.rating - 1) };
}
/* the record book, beyond the four headline bests */
function recordBook(rides, now = Date.now()) {
  const rs = valid(rides, now), r = records(rs), pick = (q, v) => q && { id: q.id, date: q.date, v }, long = by(rs.filter(okPace), msOf), top = by(rs.filter(q => q.maxMph), q => q.maxMph), wk = history(rs, 'week', now), mo = history(rs, 'month', now), day = new Map();
  for (const q of rs) { const k = dayStart(q.date), d = day.get(k) || { start: k, miles: 0, rides: 0 }; d.miles += q.meters / MI; d.rides++; day.set(k, d); }
  return { ...r, time: pick(long, long && msOf(long)), top: pick(top, top && top.maxMph), day: by([...day.values()], d => d.miles), week: by(wk, w => w.miles), month: by(mo, m => m.miles), weekClimb: by(wk.filter(w => w.climbFt > 0), w => w.climbFt), weekRides: by(wk, w => w.rides) };
}
/* Time = 5 min a mile on the flat (12 mph) + about 1.1 min per 100 ft climbed, scaled by how he actually rides.
   With no rides that's ~11 mph over local terrain. Odd rides are down-weighted, recent ones count more. */
const guess = (m, up) => m / MI * 5 + (up || 0) * FT / 100 * 1.14;
function pace(rides, now = Date.now()) {
  const ob = valid(rides, now).filter(r => r.meters > 1.5 * MI && mphOf(r) > 4 && mphOf(r) < 28).map(r => ({ y: Math.log(msOf(r) / 6e4 / guess(r.meters, r.up)), w: Math.pow(.5, Math.max(0, now - r.date) / DAY / 120) }));
  let k = 0;
  if (ob.length) { const s = ob.map(o => o.y).sort((a, b) => a - b); k = s.length > 2 ? s[s.length >> 1] : 0; for (let i = 0; i < 25; i++) { let a = 0, b = 2; for (const o of ob) { const w = o.w * Math.min(1, .15 / Math.max(1e-9, Math.abs(o.y - k))); a += w * o.y; b += w; } k = a / b; } }
  const f = Math.exp(k); return { minutesFor: (m, up = 0) => guess(m, up) * f, mph: 60 / (guess(MI, 40 / FT) * f), n: ob.length };
}
function nextStep(rides, now = Date.now()) {
  const rs = valid(rides, now).sort((a, b) => a.date - b.date), out = (mi, reason, kind) => { mi = clamp(mi, 3, 100); return { miles: mi < 10 ? Math.round(mi * 2) / 2 : Math.round(mi), reason, kind }; };
  if (!rs.length) return out(8, 'A relaxed first one, about 45 minutes.', 'start');
  const last = rs[rs.length - 1], gap = dayNo(now) - dayNo(last.date), long = (from, to) => Math.max(0, ...rs.filter(r => { const a = dayNo(to) - dayNo(r.date); return a >= 0 && a <= from; }).map(r => r.meters / MI));
  if (gap > 14) { const b = long(42, last.date), f = gap > 60 ? .6 : gap > 28 ? .7 : .85; return out(Math.max(4, b * f), `It's been ${gap > 60 ? Math.round(gap / 30) + ' months' : gap >= 21 ? Math.round(gap / 7) + ' weeks' : gap + ' days'}, so ease back in.`, 'ease'); }
  const top = long(28, now), m = last.meters / MI, tags = last.tags || [];
  if (tags.includes('Too long')) return out(m * .85, `Last time felt long at ${plain(m)} miles, so a bit shorter.`, 'ease');
  if (gap <= 1 && m >= 8 && m >= top * .85) return out(m * .6, `You rode ${plain(m)} miles ${gap ? 'yesterday' : 'today'}, so keep this one easy.`, 'easy');
  if (rs.length < 2) return out(clamp(top, 5, 25), 'About the same as last time, to settle in.', 'hold');
  const wk = rs.filter(r => dayNo(now) - dayNo(r.date) < 7).reduce((t, r) => t + r.meters / MI, 0), mo = rs.filter(r => dayNo(now) - dayNo(r.date) < 28).reduce((t, r) => t + r.meters / MI, 0) / 4;
  if (rs.length >= 5 && wk > mo * 1.6 && wk > 20) return out(top * .7, `You've done ${Math.round(wk)} miles in the past week, so go easier.`, 'easy');
  return out(top + clamp(top * .1, .5, 4), `Your longest in the last four weeks is ${plain(top)} miles; this is one step up.`, 'step');
}

/* ---------- segments ---------- */
const STEP = 10, NEAR = 38, END = 55;                   // ends get more slack: turning there cuts the corner
function grid(pts, times, ko) {                   // even 10 m samples in local metres, with time if known
  const x = [], y = [], t = [], kx = 111320 * Math.cos(ko[0] * RAD), ky = 110950, P = p => [(p[1] - ko[1]) * kx, (p[0] - ko[0]) * ky]; let a = P(pts[0]), carry = 0;
  x.push(a[0]); y.push(a[1]); t.push(times ? times[0] : 0);
  for (let i = 1; i < pts.length; i++) { const b = P(pts[i]), L = Math.hypot(b[0] - a[0], b[1] - a[1]); let s = STEP - carry; for (; s <= L; s += STEP) { const f = s / L; x.push(a[0] + (b[0] - a[0]) * f); y.push(a[1] + (b[1] - a[1]) * f); t.push(times ? times[i - 1] + (times[i] - times[i - 1]) * f : 0); } carry = L - (s - STEP); a = b; }
  return { x, y, t };
}
/* GPS jitter makes a dense track zigzag and look longer than it was: average each point with neighbours within ~20 m */
function calm(p) {
  if (p.length < 5) return p; const c = [0]; for (let i = 1; i < p.length; i++) c.push(X.dist(p[i - 1], p[i])); if (c.reduce((a, b) => a + b, 0) / p.length > 18) return p;
  return p.map((q, i) => { let a = q[0], b = q[1], n = 1; for (let k = 1, g = 0; k <= 3 && i - k >= 0 && i + k < p.length; k++) { g = Math.max(g, c[i - k + 1], c[i + k]); if (g > 25) break; a += p[i - k][0] + p[i + k][0]; b += p[i - k][1] + p[i + k][1]; n += 2; } return [a / n, b / n]; });
}
const prep = new WeakMap();
function passes(ride, seg) {                      // every time the ride covers the segment, in its direction
  let S = prep.get(seg); if (!S) { const p = X.decodeLine(seg.line), g = grid(p, null, p[0]), k = []; for (let i = 0; i < g.x.length; i += 3) k.push(i); if (k[k.length - 1] !== g.x.length - 1) k.push(g.x.length - 1); prep.set(seg, S = { o: p[0], x: k.map(i => g.x[i]), y: k.map(i => g.y[i]), s: k.map(i => i * STEP), len: (g.x.length - 1) * STEP }); }
  const pts = calm(X.decodeLine(ride.line)); if (pts.length < 2) return [];
  let T = ride.t ? decodeTimes(ride.t) : null; if (T && T.length !== pts.length) T = null;
  if (!pts.some((p, i) => X.dist(p, S.o) < 60 || i && Math.abs(p[0] - S.o[0]) + Math.abs(p[1] - S.o[1]) < .03)) return [];
  const R = grid(pts, T, S.o), n = R.x.length, d = (i, k) => Math.hypot(R.x[i] - S.x[k], R.y[i] - S.y[k]), out = [], K = S.x.length;
  for (let i = 0; i < n; i++) {
    if (d(i, 0) > END) continue; let b = i, j = i; while (j < n && d(j, 0) <= END) { if (d(j, 0) <= d(b, 0)) b = j; j++; }
    // follow checkpoints forward only; a miss widens the search for the next
    let r = b, hit = 1, at = 0, endOk = false;
    for (let k = 1; k < K; k++) { const w = Math.min(n - 1, r + Math.ceil(((S.s[k] - S.s[at]) * 1.6 + 40) / STEP)); let m = -1, md = k === K - 1 ? END : NEAR; for (let q = r + 1; q <= w; q++) { const e = d(q, k); if (e < md) { md = e; m = q; } } if (m >= 0) { hit++; r = m; at = k; if (k === K - 1) endOk = true; } else if (k - at > K * .1 + 1) break; }
    const len = (r - b) * STEP;
    if (endOk && hit / K >= .9 && len > S.len * .75 && len < S.len * 1.45) { out.push({ from: b, to: r, seconds: T ? R.t[r] - R.t[b] : null }); i = Math.max(j, r - 4); } else i = j;
  }
  return out;
}
const memo = new WeakMap();
function hits(ride, segs) {
  let m = memo.get(segs); if (!m) memo.set(segs, m = new Map()); const k = ride.line + '|' + (ride.t || ''); let h = m.get(k); if (h) return h;
  h = []; if (ride.line) for (const s of segs) for (const p of passes(ride, s)) h.push({ id: s.id, seconds: p.seconds, meters: s.meters }); if (m.size > 2000) m.clear(); m.set(k, h); return h;
}
const segmentEfforts = (ride, segs) => hits(ride, segs).filter(h => h.seconds > 0 && h.meters / h.seconds < 25).map(h => ({ id: h.id, seconds: Math.round(h.seconds), mph: h.meters / MI / (h.seconds / 3600) }));
function leaderboard(rides, segs) {               // count = passes ridden (timed or not); best/recent need times
  const m = new Map(segs.map(s => [s.id, { id: s.id, name: s.name, kind: s.kind, meters: s.meters, up: s.up, count: 0, timed: 0, best: null, recent: null, efforts: [] }]));
  for (const r of valid(rides).sort((a, b) => a.date - b.date)) { for (const h of hits(r, segs)) m.get(h.id).count++; for (const e of segmentEfforts(r, segs)) { const q = m.get(e.id), x = { seconds: e.seconds, mph: e.mph, rideId: r.id, date: r.date }; q.efforts.push(x); q.timed++; q.recent = x; if (!q.best || x.seconds < q.best.seconds) q.best = x; } }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
const timesRidden = (rides, segs) => Object.fromEntries(leaderboard(rides, segs).map(s => [s.id, s.count]));

/* ---------- post-ride notes: only things the log can prove ---------- */
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
function milestones(before, ride, segs = []) {
  const rs = valid(before).filter(r => r.id !== ride.id), o = [], add = (kind, text, detail = '') => o.push({ kind, text, detail }), mi = ride.meters / MI;
  if (!rs.length) { add('first', 'First ride logged', fmt.miles(ride.meters)); return o; }
  const L = Math.max(...rs.map(r => r.meters)), U = Math.max(...rs.map(r => r.up || 0));
  if (ride.meters > L * 1.005) add('longest', 'Longest ride yet', `${plain(mi)} mi, past your ${plain(L / MI)}`);
  const step = [5, 10, 15, 20, 25, 30, 40, 50, 62.2, 75, 100].filter(n => mi >= n && L / MI < n).pop(); if (step) add('distance', `First logged ride over ${step === 62.2 ? '100 kilometers' : step + ' miles'}`);
  if ((ride.up || 0) > U * 1.01 && ride.up > 30) add('climb', 'Most climbing yet', fmt.climb(ride.up));
  const sp = rs.filter(r => r.meters >= 5 * MI && mphOf(r) > 3 && mphOf(r) < 35).map(mphOf); if (mi >= 5 && sp.length >= 2 && mphOf(ride) < 35 && mphOf(ride) > Math.max(...sp) * 1.01) add('fast', 'Fastest average yet', `${mphOf(ride).toFixed(1)} mph`);
  for (const id of new Set(hits(ride, segs).map(h => h.id))) {
    const s = segs.find(q => q.id === id), q = [s], old = rs.flatMap(r => segmentEfforts(r, q)).map(e => e.seconds), me = Math.min(...segmentEfforts(ride, q).map(e => e.seconds));
    if (me < Infinity && old.length) { const rank = old.filter(v => v < me).length + 1, tie = old.includes(me); if (tie) continue; if (rank === 1) add('segment', `Your best on ${s.name}`, `${fmt.clock(me * 1000)}, ${fmt.clock((Math.min(...old) - me) * 1000)} quicker`); else if (rank <= 3 && old.length >= 3) add('segment', `${ordinal(rank)} fastest on ${s.name}`, fmt.clock(me * 1000)); }
    else if (rs.length >= 3 && !rs.some(r => hits(r, q).length)) add('new', `First time on ${s.name}`);
  }
  const wk = weekNo(ride.date), prior = new Set(rs.map(r => weekNo(r.date)));
  if (!prior.has(wk)) { let n = 1; while (prior.has(wk - n)) n++; if (n >= 2) add('streak', `${n} weeks in a row`); }
  const sums = new Map(); for (const r of rs) sums.set(weekNo(r.date), (sums.get(weekNo(r.date)) || 0) + r.meters / MI); const mine = (sums.get(wk) || 0) + mi, had = sums.get(wk) || 0; sums.delete(wk);
  if (sums.size >= 2) { const m = Math.max(...sums.values()); if (mine > m * 1.005 && had <= m) add('week', 'Biggest week yet', `${plain(mine)} mi`); }
  const n = rs.length + 1; if ([5, 10, 25, 50, 75].includes(n) || n % 100 === 0) add('count', `${ordinal(n)} ride logged`);
  const tot = rs.reduce((t, r) => t + r.meters, 0) / MI, mark = [50, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000].filter(v => tot < v && tot + mi >= v).pop(); if (mark) add('total', `${mark.toLocaleString('en-US')} miles logged in all`);
  if (ride.rating === 5 && !rs.some(r => r.rating === 5)) add('five', 'Your first five-star ride');
  const order = 'longest distance climb segment fast week streak total count five new'.split(' '); return o.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/* ---------- importing files ---------- */
const oops = m => Object.assign(new Error(m), { friendly: true });
const unx = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')).replace(/&#(x?)([0-9a-f]+);/gi, (_, h, n) => { const c = parseInt(n, h ? 16 : 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }).replace(/&(lt|gt|quot|apos|amp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[k]).trim();
const els = (s, tag) => { const o = [], re = new RegExp(`<((?:[\\w.-]+:)?${tag})(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</\\1\\s*>)`, 'g'); let m; while ((m = re.exec(s))) o.push({ a: m[2] || '', b: m[3] || '' }); return o; };
const one = (s, tag) => { const m = new RegExp(`<((?:[\\w.-]+:)?${tag})(?:\\s[^>]*)?>([\\s\\S]*?)</\\1\\s*>`).exec(s); return m ? unx(m[2]) : ''; };
const attr = (a, k) => { const m = new RegExp(`(?:^|\\s)${k}\\s*=\\s*["']([^"']*)["']`).exec(a); return m ? parseFloat(m[1]) : NaN; };
const num = s => s === '' ? NaN : +s;
const okPt = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0);
function track(rows, name) {                      // rows: {la,lo,z,t(ms)}
  rows = rows.filter(r => okPt(r.la, r.lo)); if (rows.length < 2) return null;
  const known = rows.filter(r => Number.isFinite(r.t)); let times = null, date = known.length ? known[0].t : null;
  if (known.length >= rows.length * .8 && known[known.length - 1].t > known[0].t) {
    let hi = -Infinity; const t = rows.map(r => Number.isFinite(r.t) ? (hi = Math.max(hi, r.t)) : NaN), f = t.findIndex(Number.isFinite); for (let i = 0; i < f; i++) t[i] = t[f];
    for (let i = f + 1, p = f; i < t.length; i++) if (Number.isFinite(t[i])) { for (let j = p + 1; j < i; j++) t[j] = t[p] + (t[i] - t[p]) * (j - p) / (i - p); p = i; } else if (i === t.length - 1) for (let j = p + 1; j <= i; j++) t[j] = t[p];
    date = t[0]; times = t.map(v => Math.round((v - date) / 1000));
  }
  const z = rows.map(r => r.z); return { points: rows.map(r => [r.la, r.lo]), times, name, date, ele: z.filter(Number.isFinite).length > z.length * .8 ? z.map((v, i) => Number.isFinite(v) ? v : i ? z[i - 1] : z.find(Number.isFinite)).map((v, i, a) => Number.isFinite(v) ? v : a[0]) : null };
}
function parseGPX(s) {
  const pts = (b, tag) => els(b, tag).map(e => ({ la: attr(e.a, 'lat'), lo: attr(e.a, 'lon'), z: num(one(e.b, 'ele')), t: Date.parse(one(e.b, 'time')) })), head = b => one(b.replace(/<(?:[\w.-]+:)?(trkpt|rtept|trkseg)\b[\s\S]*$/, ''), 'name'), o = [];
  for (const [w, p] of [['trk', 'trkpt'], ['rte', 'rtept']]) { if (o.length) break; for (const e of els(s, w)) { const t = track(pts(e.b, p), head(e.b)); if (t) o.push(t); } }
  if (!o.length) { const t = track(pts(s, 'trkpt'), ''); if (t) o.push(t); } if (o.length === 1 && !o[0].name) o[0].name = one((/<(?:[\w.-]+:)?metadata\b[\s\S]*?<\/(?:[\w.-]+:)?metadata>/.exec(s) || [''])[0], 'name'); return o;
}
function parseTCX(s) {
  const o = []; for (const w of ['Activity', 'Course']) for (const e of els(s, w)) { const first = e.b.replace(/<(?:[\w.-]+:)?(Lap|Track)\b[\s\S]*$/, ''); const t = track(els(e.b, 'Trackpoint').map(p => ({ la: num(one(p.b, 'LatitudeDegrees')), lo: num(one(p.b, 'LongitudeDegrees')), z: num(one(p.b, 'AltitudeMeters')), t: Date.parse(one(p.b, 'Time')) })), one(first, 'Name')); if (t) { if (w === 'Course') { t.times = null; t.date = null; } o.push(t); } } return o;
}
/* FIT: little self-describing binary messages. We need record (20), plus names and start from course/sport/session. */
function parseFIT(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), EPOCH = 631065600, SC = 180 / 2 ** 31, rows = []; let off = 0, name = '', broke = false;
  const SIZE = [1, 1, 1, 2, 2, 4, 4, 1, 4, 8, 1, 2, 4, 1, 8, 8, 8], BAD = { 0: 255, 1: 127, 2: 255, 3: 32767, 4: 65535, 5: 2147483647, 6: 4294967295, 10: 0, 11: 0, 12: 0, 13: 255 };
  const read = (p, f, le) => {
    const b = f.type & 31; if (b === 7) { let s = p; while (s < p + f.size && u8[s]) s++; try { return new TextDecoder().decode(u8.subarray(p, s)); } catch (e) { return ''; } }
    if (!SIZE[b] || f.size < SIZE[b]) return null; const v = b === 1 ? dv.getInt8(p) : b === 3 ? dv.getInt16(p, le) : b === 4 || b === 11 ? dv.getUint16(p, le) : b === 5 ? dv.getInt32(p, le) : b === 6 || b === 12 ? dv.getUint32(p, le) : b === 8 ? dv.getFloat32(p, le) : b === 9 ? dv.getFloat64(p, le) : SIZE[b] === 1 ? u8[p] : null; return v === BAD[b] ? null : v;
  };
  while (off + 12 <= u8.length) {                 // files can be chained
    const hs = u8[off]; if (hs < 12 || String.fromCharCode(...u8.subarray(off + 8, off + 12)) !== '.FIT') break;
    const end = Math.min(u8.length, off + hs + dv.getUint32(off + 4, true)), defs = {}; let p = off + hs, ts = 0; if (off + hs + dv.getUint32(off + 4, true) > u8.length) broke = true; off = end + 2;
    try {
      while (p < end) {
        const h = u8[p++]; let d;
        if (!(h & 128) && h & 64) {                // definition
          const le = u8[p + 1] === 0, g = dv.getUint16(p + 2, le), n = u8[p + 4]; p += 5; d = { le, g, f: [], size: 0 };
          for (let i = 0; i < n; i++, p += 3) { d.f.push({ n: u8[p], size: u8[p + 1], type: u8[p + 2], at: d.size }); d.size += u8[p + 1]; }
          if (h & 32) { const m = u8[p++]; for (let i = 0; i < m; i++, p += 3) d.size += u8[p + 1]; }   // developer fields: skip their bytes
          defs[h & 15] = d; continue;
        }
        d = defs[h & 128 ? h >> 5 & 3 : h & 15]; if (!d || p + d.size > end) { broke = true; break; }
        if (h & 128) ts += ((h & 31) - (ts & 31)) & 31;
        const v = {}; if ([12, 18, 20, 31].includes(d.g) || d.f.some(f => f.n === 253)) for (const f of d.f) if (f.n === 253 || d.g !== 20 || f.n < 3 || f.n === 78) v[f.n] = read(p + f.at, f, d.le);
        if (v[253]) ts = v[253]; p += d.size;
        if (d.g === 20 && v[0] != null && v[1] != null) { const a = v[78] != null ? v[78] : v[2]; rows.push({ la: v[0] * SC, lo: v[1] * SC, z: a != null ? a / 5 - 500 : NaN, t: ts ? (ts + EPOCH) * 1000 : NaN }); }
        if ((d.g === 31 && v[5]) || (d.g === 12 && !name && v[3])) name = String(d.g === 31 ? v[5] : v[3]);
      }
    } catch (e) { broke = true; }
  }
  const t = track(rows, name); if (!t && broke) throw oops('That FIT file is damaged or cut short. Try exporting it again.'); return t ? [t] : [];
}
async function gunzip(buf) {
  if (typeof DecompressionStream === 'undefined') throw oops("This phone can't open .gz files. Unzip it first, then add the file inside.");
  try { return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); } catch (e) { throw oops('That compressed file is damaged. Try downloading it again.'); }
}
async function parseFile(name, data) {
  let text = null, buf = null;
  if (typeof data === 'string') text = data; else { buf = ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data; let u = new Uint8Array(buf); if (u[0] === 0x1f && u[1] === 0x8b) { buf = await gunzip(buf); u = new Uint8Array(buf); } if (!u.length) throw oops('That file is empty.'); if (u[0] === 0x50 && u[1] === 0x4b) throw oops('That is a zip folder. Open it and pick the GPX, TCX or FIT file inside.'); if (u.length >= 12 && String.fromCharCode(...u.subarray(8, 12)) !== '.FIT') { const enc = u[0] === 0xff && u[1] === 0xfe ? 'utf-16le' : u[0] === 0xfe && u[1] === 0xff ? 'utf-16be' : 'utf-8'; text = new TextDecoder(enc).decode(u); } else if (u.length < 12) text = ''; }
  let o;
  if (text !== null) {
    const s = text.replace(/<!--[\s\S]*?-->/g, ''); if (!s.trim()) throw oops('That file is empty.');
    if (/<(?:[\w.-]+:)?gpx[\s>]/i.test(s)) o = parseGPX(s); else if (/<(?:[\w.-]+:)?TrainingCenterDatabase[\s>]/.test(s)) o = parseTCX(s);
    else if (/<kml[\s>]/i.test(s)) throw oops('That is a KML file. Export the ride as GPX instead.'); else throw oops("That doesn't look like a ride. Use a GPX, TCX or FIT file.");
  } else o = parseFIT(buf);
  if (!o.length) throw oops('That file has no GPS track in it. Indoor rides and manual entries come out this way.');
  const base = String(name || '').replace(/^.*[\\/]/, '').replace(/(\.(gpx|tcx|fit|gz|xml))+$/i, '').replace(/[_-]+/g, ' ').trim(); o.forEach((t, i) => { if (!t.name) t.name = /[a-z]{3}/i.test(base) ? base + (o.length > 1 ? ` ${i + 1}` : '') : ''; }); return o;
}

/* ---------- exporting ---------- */
const esc = s => String(s == null ? '' : s).replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const cueText = c => c.t === 'start' ? `Start${c.name ? ' on ' + c.name : ''}` : c.t === 'finish' ? 'Finish' : c.t === 'uturn' ? 'Make a U-turn' : c.t === 'straight' ? `Continue onto ${c.name || 'the road'}` : `${/^slight/.test(c.t) ? c.t[0].toUpperCase() + c.t.slice(1) : 'Turn ' + c.t}${c.name ? ' onto ' + c.name : ''}`;
function toGPX(r) {
  const p = r.line ? X.decodeLine(r.line) : r.points || [], T = r.t ? decodeTimes(r.t) : null, timed = T && T.length === p.length && Number.isFinite(r.date), P = r.prof && r.prof.d && r.prof.d.length > 1 ? r.prof : null, iso = ms => new Date(ms).toISOString().replace('.000Z', 'Z');
  let L = 0, j = 0; const total = P ? X.lineLen(p) || 1 : 1, scale = P ? P.d[P.d.length - 1] / total : 1;
  const ele = i => { if (i) L += X.dist(p[i - 1], p[i]); if (!P) return ''; const x = L * scale; while (j < P.d.length - 2 && P.d[j + 1] < x) j++; const w = P.d[j + 1] - P.d[j]; return `<ele>${(P.z[j] + (w ? clamp((x - P.d[j]) / w, 0, 1) : 0) * (P.z[j + 1] - P.z[j])).toFixed(1)}</ele>`; };
  const w = (r.cues || []).filter(c => c.at).map(c => `  <wpt lat="${(+c.at[0]).toFixed(5)}" lon="${(+c.at[1]).toFixed(5)}"><name>${esc(cueText(c))}</name><desc>${(c.d / MI).toFixed(1)} mi</desc></wpt>\n`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Long Way Home" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n  <metadata><name>${esc(r.name || 'Ride')}</name>${Number.isFinite(r.date) ? `<time>${iso(r.date)}</time>` : ''}</metadata>\n${w}  <trk><name>${esc(r.name || 'Ride')}</name><type>cycling</type><trkseg>\n${p.map((q, i) => `    <trkpt lat="${q[0].toFixed(5)}" lon="${q[1].toFixed(5)}">${ele(i)}${timed ? `<time>${iso(r.date + T[i] * 1000)}</time>` : ''}</trkpt>\n`).join('')}  </trkseg></trk>\n</gpx>\n`;
}

/* A FIT activity, the format bike computers and Apple Health importers read. Little-endian, one definition per message. */
const FITQ = [0, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
const fitCRC = u => { let c = 0; for (const b of u) { let t = FITQ[c & 15]; c = (c >> 4) & 0xFFF ^ t ^ FITQ[b & 15]; t = FITQ[c & 15]; c = (c >> 4) & 0xFFF ^ t ^ FITQ[b >> 4]; } return c; };
function toFIT(r) {
  const p = r.line ? X.decodeLine(r.line) : [], T = r.t ? decodeTimes(r.t) : null, C = clockOf(r), mv = C.movingMs || C.totalMs || Math.max(6e4, r.meters / 5 * 1000), all = Math.max(C.totalMs || mv, mv), n = p.length, timed = T && T.length === n, E = ms => Math.round(ms / 1000) - 631065600, SC = 2 ** 31 / 180, out = [], defs = {};
  const c = [0]; for (let i = 1; i < n; i++) c.push(c[i - 1] + X.dist(p[i - 1], p[i])); const L = c[n - 1] || 1, k = r.meters / L, Z = r.prof && r.prof.d && r.prof.d.length > 1 ? r.prof : null, zk = Z ? Z.d[Z.d.length - 1] / L : 1;
  const SIZE = { 0: 1, 2: 1, 0x83: 2, 0x84: 2, 0x85: 4, 0x86: 4, 0x8C: 4 }, put = (v, s) => { v = Math.round(v); for (let i = 0; i < s; i++) out.push(Math.floor(v / 2 ** (8 * i)) & 255); };
  const msg = (num, f) => {                       // f: [field, base type, value]
    const key = num + ':' + f.map(x => x[0]).join(); if (!(key in defs)) { defs[key] = Object.keys(defs).length; out.push(0x40 | defs[key], 0, 0); put(num, 2); out.push(f.length); for (const [id, t] of f) out.push(id, SIZE[t], t); }
    out.push(defs[key]); for (const [, t, v] of f) put(t === 0x85 && v < 0 ? v + 2 ** 32 : v, SIZE[t]);
  };
  const t0 = E(r.date), at = i => t0 + Math.round(timed ? T[i] : c[i] / L * mv / 1000), end = t0 + Math.round(all / 1000), sum = (i, a, b) => [[253, 0x86, b], [2, 0x86, a], [7, 0x86, (b - a) * 1000]];
  msg(0, [[0, 0, 4], [1, 0x84, 255], [2, 0x84, 0], [3, 0x8C, 1], [4, 0x86, t0]]); msg(21, [[253, 0x86, t0], [0, 0, 0], [1, 0, 0]]);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), dt = at(b) - at(a), f = [[253, 0x86, at(i)], [0, 0x85, p[i][0] * SC], [1, 0x85, p[i][1] * SC], [5, 0x86, c[i] * k * 100], [6, 0x84, clamp(dt > 0 ? (c[b] - c[a]) * k / dt : 0, 0, 27) * 1000]]; if (Z) f.push([2, 0x84, (lerp(Z.d, Z.z, c[i] * zk) + 500) * 5]); msg(20, f); }
  msg(21, [[253, 0x86, end], [0, 0, 0], [1, 0, 4]]);
  const S = mileSplits(r), row = (from, ms, total, m, up) => [[2, 0x86, from], [7, 0x86, total], [8, 0x86, ms], [9, 0x86, m * 100]].concat(up == null ? [] : [[21, 0x84, up]]); let now = t0, laps = 0;
  if (S.length && S.every(s => s.ms > 0 && s.totalMs)) for (const s of S) { const e = Math.min(end, Math.round(now + s.totalMs / 1000)); msg(19, [[253, 0x86, e], ...row(now, s.ms, s.totalMs, s.meters, s.up == null ? null : s.up / FT), [0, 0, 9], [1, 0, 1], [25, 0, 2]]); now = e; laps++; } else { msg(19, [[253, 0x86, end], ...row(t0, mv, all, r.meters, r.up || 0), [0, 0, 9], [1, 0, 1], [25, 0, 2]]); laps = 1; }
  const down = S.length && S[0].down != null ? S.reduce((q, s) => q + s.down, 0) / FT : r.up || 0;
  msg(18, [[253, 0x86, end], [2, 0x86, t0], [7, 0x86, all], [8, 0x86, mv], [9, 0x86, r.meters * 100], [14, 0x84, r.meters / (mv / 1000) * 1000], [15, 0x84, (r.maxMph ? r.maxMph / 3600 * MI : r.meters / (mv / 1000)) * 1000], [22, 0x84, r.up || 0], [23, 0x84, down], [25, 0x84, 0], [26, 0x84, laps], [0, 0, 8], [1, 0, 1], [5, 0, 2], [6, 0, 0]]);
  msg(34, [[253, 0x86, end], [0, 0x86, mv], [5, 0x86, end - new Date(r.date).getTimezoneOffset() * 60], [1, 0x84, 1], [2, 0, 0], [3, 0, 26], [4, 0, 1]]);
  const h = [14, 0x20, 0x54, 0x08, ...[0, 1, 2, 3].map(i => out.length >> (8 * i) & 255), 46, 70, 73, 84], hc = fitCRC(h); h.push(hc & 255, hc >> 8); const u = new Uint8Array(h.length + out.length + 2); u.set(h); u.set(out, h.length); const f = fitCRC(u.subarray(0, u.length - 2)); u[u.length - 2] = f & 255; u[u.length - 1] = f >> 8; return u;
}

/* ---------- zip files: Apple Health's export, or a folder of rides ---------- */
/* Health exports can run to gigabytes, so only the parts that matter are read, straight from disk. */
async function zipList(file) {
  const grab = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer()), size = file.size, tail = await grab(Math.max(0, size - 65600), size), off = size - tail.byteLength; let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw oops('That zip file is damaged or cut short. Try exporting it again.');
  let n = tail.getUint16(e + 10, true), len = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true); const big = (d, o) => Number(d.getBigUint64(o, true));
  if (at === 0xffffffff || n === 0xffff || len === 0xffffffff) { if (e < 20 || tail.getUint32(e - 20, true) !== 0x07064b50) throw oops('That zip file is damaged or cut short. Try exporting it again.'); const z = big(tail, e - 12), d = await grab(z, z + 56); n = big(d, 32); len = big(d, 40); at = big(d, 48); }
  const d = await grab(at, at + len), o = []; let i = 0; for (let k = 0; k < n && i + 46 <= d.byteLength && d.getUint32(i, true) === 0x02014b50; k++) {
    const nl = d.getUint16(i + 28, true), xl = d.getUint16(i + 30, true), cl = d.getUint16(i + 32, true), f = { name: new TextDecoder().decode(new Uint8Array(d.buffer, d.byteOffset + i + 46, nl)), how: d.getUint16(i + 10, true), packed: d.getUint32(i + 20, true), size: d.getUint32(i + 24, true), at: d.getUint32(i + 42, true) };
    for (let x = i + 46 + nl, end = x + xl; x + 4 <= end;) { const id = d.getUint16(x, true), l = d.getUint16(x + 2, true); if (id === 1) { let q = x + 4; if (f.size === 0xffffffff) { f.size = big(d, q); q += 8; } if (f.packed === 0xffffffff) { f.packed = big(d, q); q += 8; } if (f.at === 0xffffffff) f.at = big(d, q); } x += 4 + l; } if (!/\/$|__MACOSX/.test(f.name)) o.push(f); i += 46 + nl + xl + cl;
  } return o;
}
async function zipOpen(file, f) {                 // -> a stream of the unpacked bytes
  const h = new DataView(await file.slice(f.at, f.at + 30).arrayBuffer()), a = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), s = file.slice(a, a + f.packed).stream(); if (f.how === 0) return s; if (f.how !== 8 || typeof DecompressionStream === 'undefined') throw oops("This phone can't open that zip. Unzip it first, then add the files inside."); return s.pipeThrough(new DecompressionStream('deflate-raw'));
}
/* the outdoor bike rides listed in export.xml: which route file each one points to */
async function healthRides(file, f, tick = () => {}) {
  const rd = (await zipOpen(file, f)).getReader(), dec = new TextDecoder(), o = new Set(); let buf = '', seen = 0, any = 0; for (;;) {
    const { done, value } = await rd.read(); buf += done ? dec.decode() : dec.decode(value, { stream: true }); if (value) { seen += value.length; tick(f.size ? seen / f.size : 0); }
    for (;;) { const a = buf.search(/<Workout[\s>]/); if (a < 0) { buf = buf.slice(-10); break; } const b = buf.indexOf('</Workout>', a), g = buf.indexOf('>', a); if (g > 0 && buf[g - 1] === '/') { buf = buf.slice(g + 1); continue; } if (b < 0) { buf = buf.slice(a); break; } const w = buf.slice(a, b); buf = buf.slice(b + 10); any++; if (!/workoutActivityType="HKWorkoutActivityTypeCycling"/.test(w)) continue; for (const m of w.matchAll(/<FileReference\b[^>]*path="([^"]+)"/g)) o.add(m[1].replace(/^.*\//, '')); }
    if (done) break; } return { rides: o, any };
}
/* every ride in a zip: [{name, open()}] */
async function openZip(file, tick) {
  const L = await zipList(file), routes = L.filter(f => /workout-routes\/[^/]+\.gpx$/i.test(f.name)), health = L.some(f => /export_cda\.xml$/i.test(f.name)) || routes.length > 0, read = f => async () => new Response(await zipOpen(file, f)).arrayBuffer(), nm = f => f.name.replace(/^.*\//, '');
  if (!health) { const g = L.filter(f => /\.(gpx|tcx|fit)(\.gz)?$/i.test(f.name)); if (!g.length) throw oops('No ride files in that zip.'); return { health, files: g.map(f => ({ name: nm(f), open: read(f) })) }; }
  if (!routes.length) throw oops('That Apple Health export has no routes in it. Only rides recorded with GPS come across.');
  const x = L.filter(f => /\.xml$/i.test(f.name) && !/cda/i.test(f.name)).sort((a, b) => b.size - a.size)[0], W = x ? await healthRides(file, x, tick) : null, g = W && W.any ? routes.filter(f => W.rides.has(nm(f))) : routes; if (!g.length) throw oops('No bike rides with a route in that Apple Health export.');
  return { health, files: g.map(f => ({ name: nm(f), open: read(f) })) };
}

/* ---------- daylight (NOAA solar equations) ---------- */
function sun(lat, lon, date = Date.now()) {
  const q = new Date(date), base = Date.UTC(q.getFullYear(), q.getMonth(), q.getDate());
  const ev = (zen, dir) => {
    let min = 720 - 4 * lon;
    for (let i = 0; i < 4; i++) {
      const T = ((base + min * 6e4) / DAY + 2440587.5 - 2451545) / 36525, L = (280.46646 + T * (36000.76983 + T * .0003032)) % 360, M = (357.52911 + T * (35999.05029 - .0001537 * T)) * RAD, e = .016708634 - T * (.000042037 + 1.267e-7 * T);
      const C = Math.sin(M) * (1.914602 - T * (.004817 + 1.4e-5 * T)) + Math.sin(2 * M) * (.019993 - .000101 * T) + Math.sin(3 * M) * .000289, om = (125.04 - 1934.136 * T) * RAD, lam = (L + C - .00569 - .00478 * Math.sin(om)) * RAD, ob = (23.439291 - .0130042 * T + .00256 * Math.cos(om)) * RAD;
      const dec = Math.asin(Math.sin(ob) * Math.sin(lam)), y = Math.tan(ob / 2) ** 2, l = L * RAD, eq = 4 / RAD * (y * Math.sin(2 * l) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * l) - .5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * M));
      const ch = (Math.cos(zen * RAD) - Math.sin(lat * RAD) * Math.sin(dec)) / (Math.cos(lat * RAD) * Math.cos(dec)); if (Math.abs(ch) > 1) return null; min = 720 - 4 * lon - eq + dir * 4 * Math.acos(ch) / RAD;
    } return Math.round(base + min * 6e4);
  };
  return { rise: ev(90.833, -1), set: ev(90.833, 1), duskEnd: ev(96, 1) };
}
function leaveBy(lat, lon, minutes, now = Date.now(), buffer = 20) {
  const s = sun(lat, lon, now); if (s.set === null) return null; const at = s.set - (minutes + buffer) * 6e4; return { at, set: s.set, ok: now <= at && at >= s.rise, minutesLeft: Math.floor((at - now) / 6e4) };
}

/* ---------- words ---------- */
const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '), DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
function monthDay(ms) { const d = new Date(ms); return `${MON[d.getMonth()]} ${d.getDate()}`; }
const fmt = {
  miles: (m, unit = true) => { const v = m / MI; return (v >= 99.95 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1)) + (unit ? ' mi' : ''); },
  climb: up => `${Math.round((up || 0) * FT).toLocaleString('en-US')} ft`, mph: v => `${v.toFixed(1)} mph`,
  duration: ms => { const m = Math.round(ms / 6e4); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; },
  clock: ms => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), p = v => String(v).padStart(2, '0'); return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`; },
  time: ms => { const d = new Date(ms), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; },
  date: (ms, now = Date.now()) => { const n = dayNo(now) - dayNo(ms); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n > 1 && n < 7 ? DAYS[new Date(ms).getDay()] : monthDay(ms) + (new Date(ms).getFullYear() === new Date(now).getFullYear() ? '' : `, ${new Date(ms).getFullYear()}`); },
  ordinal, cue: cueText };

const API = { period, history, lifetime, recordBook, span, dayNo, summary, weekly, progress, records, pace, nextStep, milestones, segmentEfforts, leaderboard, timesRidden, fastest, timing, parseFile, toGPX, toFIT, openZip, mileSplits, clockOf, sun, leaveBy, encodeTimes, decodeTimes, weekStart, dayStart, fmt };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Stats = API;
})(typeof self !== 'undefined' ? self : globalThis);
