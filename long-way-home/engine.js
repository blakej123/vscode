/* Long Way Home — routing + taste engine.
   Pure logic, no DOM. Runs in a Web Worker in the app and in Node for tests. */
(function (root) {
'use strict';
const MI = 1609.344, FT = 3.28084, D2R = Math.PI / 180, KY = 110950;

/* ---------- decoding ---------- */
function decode(str) {
  const out = []; let v = 0, s = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i) - 63; v += (c & 31) * 2 ** s; s += 5;
    if (c < 32) { out.push(v % 2 ? -(v + 1) / 2 : v / 2); v = 0; s = 0; }
  }
  return out;
}
function decodeLine(str) {                       // -> [[lat,lon],...]
  const n = decode(str), o = []; let a = 0, b = 0;
  for (let i = 0; i + 1 < n.length; i += 2) { a += n[i]; b += n[i + 1]; o.push([a / 1e5, b / 1e5]); }
  return o;
}
function encodeLine(pts) {
  let s = '', pa = 0, pb = 0;
  const e = v => { v = v < 0 ? -2 * v - 1 : 2 * v; while (v >= 32) { s += String.fromCharCode((32 | (v % 32)) + 63); v = Math.floor(v / 32); } s += String.fromCharCode(v + 63); };
  for (const [la, lo] of pts) { const a = Math.round(la * 1e5), b = Math.round(lo * 1e5); e(a - pa); e(b - pb); pa = a; pb = b; }
  return s;
}
function dist(a, b) { const k = KY * Math.cos((a[0] + b[0]) / 2 * D2R) * 1.0034; return Math.hypot((a[0] - b[0]) * KY, (a[1] - b[1]) * k); }
const lineLen = p => { let d = 0; for (let i = 1; i < p.length; i++) d += dist(p[i - 1], p[i]); return d; };
const hash = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; };
const brg = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * D2R), b[0] - a[0]) / D2R + 360) % 360;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/* ---------- taste model ----------
   Bayesian linear regression: rating = base + Σ weight × (how unusual the ride is on that trait).
   It starts from sensible priors, so it's useful on day one, and the priors fade as ratings arrive. */
const FEATS = ['quiet', 'water', 'green', 'path', 'hills', 'flow', 'fresh'];
const NORM = { quiet: [.69, .07], water: [.08, .09], green: [.23, .12], path: [.08, .14], hills: [38, 11], flow: [-2.7, .7], fresh: [.6, .4] }; // measured on ~200 varied local loops
const PRIOR = { quiet: .30, water: .22, green: .15, path: .18, hills: -.10, flow: .15, fresh: .08 };
const TAGS = {                                    // what a tapped word teaches
  'Quiet': ['quiet', 1], 'Water views': ['water', 1], 'Shady & green': ['green', 1], 'Car-free path': ['path', 1],
  'Good climbs': ['hills', 1], 'Nice flow': ['flow', 1], 'Somewhere new': ['fresh', 1],
  'Too much traffic': ['quiet', 1], 'Too hilly': ['hills', -1], 'Too flat': ['hills', 1], 'Stop and go': ['flow', 1], 'Same old roads': ['fresh', 1],
  'Rough road': null, 'Too long': null, 'Too short': null };
const zs = f => FEATS.map(k => clamp((f[k] - NORM[k][0]) / NORM[k][1], -2.5, 2.5));
function solve(A, B) {                            // Gauss-Jordan; returns [x, inverse]
  const n = A.length, M = A.map((r, i) => [...r, ...r.map((_, j) => +(i === j)), B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c]; for (let j = c; j <= 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const k = M[r][c]; for (let j = c; j <= 2 * n; j++) M[r][j] -= k * M[c][j]; }
  }
  return [M.map(r => r[2 * n]), M.map(r => r.slice(n, 2 * n))];
}
function learn(rides, setup = {}, now = Date.now()) {
  const n = FEATS.length + 1, m0 = [3.6, ...FEATS.map(k => PRIOR[k])];
  if (setup.hills === 'flat') m0[1 + FEATS.indexOf('hills')] = -.40;
  if (setup.hills === 'climb') m0[1 + FEATS.indexOf('hills')] = .30;
  const A = m0.map((_, i) => m0.map((_, j) => i === j ? 1 / (i ? .09 : .30) : 0)), B = m0.map((m, i) => m * A[i][i]);
  const obs = (x, y, w) => { for (let i = 0; i < n; i++) { B[i] += w * x[i] * y; for (let j = 0; j < n; j++) A[i][j] += w * x[i] * x[j]; } };
  let count = 0; const seen = {};
  for (const r of rides) {
    if (!r.rating || !r.feat) continue; count++;
    const age = Math.max(0, now - r.date) / 864e5, fade = Math.pow(.5, age / 365);
    obs([1, ...zs(r.feat)], r.rating, fade / .36);
    for (const t of r.tags || []) {
      const m = TAGS[t]; if (!m) continue; const x = new Array(n).fill(0); x[1 + FEATS.indexOf(m[0])] = 1;
      obs(x, m[1] * .6, fade / .30); seen[m[0]] = (seen[m[0]] || 0) + 1;
    }
  }
  const [w, C] = solve(A, B);
  return { base: w[0], w: Object.fromEntries(FEATS.map((k, i) => [k, w[i + 1]])), sd: Object.fromEntries(FEATS.map((k, i) => [k, Math.sqrt(C[i + 1][i + 1])])), prior: Object.fromEntries(FEATS.map((k, i) => [k, m0[i + 1]])), C, count, tags: seen };
}
function predict(T, feat) {
  const x = [1, ...zs(feat)]; let m = T.base, v = 0;
  FEATS.forEach((k, i) => m += T.w[k] * x[i + 1]);
  for (let i = 0; i < x.length; i++) for (let j = 0; j < x.length; j++) v += x[i] * T.C[i][j] * x[j];
  return { stars: 3.3 + 1.7 * Math.tanh((m - 3.3) / 1.7), raw: m, sd: Math.sqrt(v), parts: Object.fromEntries(FEATS.map((k, i) => [k, T.w[k] * x[i + 1]])) };
}

/* ---------- graph ---------- */
function Graph(raw) {
  const E = raw.edges.length, N = raw.nodes.length, G = this;
  G.raw = raw; G.E = E; G.N = N; G.names = raw.names; G.stops = raw.stops;
  const I = () => new Int32Array(E), F = () => new Float32Array(E);
  Object.assign(G, { ea: I(), eb: I(), len: F(), cls: I(), flag: I(), spd: I(), nm: I(), wat: F(), grn: F(), busy: F(), up: F(), dn: F(), pts: new Array(E), elev: new Array(E) });
  const deg = new Int32Array(N + 1);
  for (let e = 0; e < E; e++) {
    const r = raw.edges[e];
    G.ea[e] = r[0]; G.eb[e] = r[1]; G.len[e] = Math.max(1, r[2]); G.cls[e] = r[3]; G.flag[e] = r[4]; G.spd[e] = r[5]; G.nm[e] = r[6]; G.wat[e] = r[7] / 9; G.grn[e] = r[8] / 9; G.busy[e] = r[9] / 9;
    G.pts[e] = decodeLine(r[10]);
    const d = decode(r[11]); let z = 0; G.elev[e] = d.map(x => (z += x) / 10);
    for (let i = 1; i < d.length; i++) if (d[i] > 0) G.up[e] += d[i] / 10; else G.dn[e] -= d[i] / 10;
    if (r[0] !== r[1]) { deg[r[0]]++; deg[r[1]]++; }
  }
  G.head = new Int32Array(N + 1); for (let i = 0; i < N; i++) G.head[i + 1] = G.head[i] + deg[i];
  G.adj = new Int32Array(G.head[N]); const pos = G.head.slice();
  for (let e = 0; e < E; e++) { const a = G.ea[e], b = G.eb[e]; if (a === b) continue; G.adj[pos[a]++] = 2 * e; G.adj[pos[b]++] = 2 * e + 1; }
  G.deg = deg; G.sig = Uint8Array.from(raw.nodes, n => n[2]);
  // spatial grid of edge vertices (every ≤60 m) for snapping
  G.cell = .0025; G.grid = new Map(); G.ngrid = new Map();
  const put = (g, la, lo, v) => { const k = Math.floor(la / G.cell) * 100003 + Math.floor(lo / G.cell); let a = g.get(k); if (!a) g.set(k, a = []); if (a[a.length - 1] !== v) a.push(v); };
  for (let e = 0; e < E; e++) { const p = G.pts[e]; for (let i = 0; i < p.length; i++) { put(G.grid, p[i][0], p[i][1], e); if (i) { const n = Math.floor(dist(p[i - 1], p[i]) / 80); for (let j = 1; j <= n; j++) { const t = j / (n + 1); put(G.grid, p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t, e); } } } }
  raw.nodes.forEach((n, i) => put(G.ngrid, n[0], n[1], i));
  G.D = new Float64Array(2 * E); G.P = new Int32Array(2 * E); G.S = new Int32Array(2 * E); G.done = new Int32Array(2 * E); G.stamp = 0; G.hk = new Float64Array(1 << 20); G.hv = new Int32Array(1 << 20);
  G.rate();
}
const GP = Graph.prototype;
GP.near = function (g, la, lo, r) { const o = [], y = Math.floor(la / this.cell), x = Math.floor(lo / this.cell); for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const a = g.get((y + i) * 100003 + x + j); if (a) for (const v of a) o.push(v); } return o; };
GP.nodeNear = function (la, lo, maxR = 12) { const p = [la, lo]; for (let r = 1; r <= maxR; r += r < 3 ? 1 : 3) { let b = -1, bd = 1e9; for (const n of this.near(this.ngrid, la, lo, r)) { const d = dist(p, this.raw.nodes[n]); if (d < bd) { bd = d; b = n; } } if (b >= 0 && bd < r * 210) return b; } return -1; };
function segDist(p, a, b) { const kx = Math.cos(p[0] * D2R); const ax = (a[1] - p[1]) * kx, ay = a[0] - p[0], bx = (b[1] - p[1]) * kx, by = b[0] - p[0], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? clamp(-(ax * dx + ay * dy) / L, 0, 1) : 0; return Math.hypot(ax + t * dx, ay + t * dy) * KY; }
GP.edgeDist = function (e, p) { const q = this.pts[e]; let b = 1e9; for (let i = 1; i < q.length; i++) { const d = segDist(p, q[i - 1], q[i]); if (d < b) b = d; } return b; };
GP.edgeNear = function (p, max = 40, prefer) { let b = -1, bd = max; const seen = new Set(this.near(this.grid, p[0], p[1], 1)); for (const e of seen) { let d = this.edgeDist(e, p); if (prefer && prefer.has(e)) d -= 8; if (d < bd) { bd = d; b = e; } } return b; };
GP.other = function (arc) { const e = arc >> 1; return arc & 1 ? this.ea[e] : this.eb[e]; };
GP.from = function (arc) { const e = arc >> 1; return arc & 1 ? this.eb[e] : this.ea[e]; };
GP.to = function (arc) { return this.from(arc ^ 1); };
GP.legal = function (arc) { const f = this.flag[arc >> 1]; return !(arc & 1 ? f & 4 : f & 8); };

/* ---------- how safe a road is ----------
   Judged only from what the map knows: road type, posted limit and how built-up it is.
   0 = no cars at all, 1 = please don't. `ban` roads are never suggested: anything posted 50 or more,
   main roads at 45, and the parkways. The 40 mph main roads and 45 mph through roads are the way north
   (Mamaroneck Avenue, King Street, Purchase Street), so they're allowed but priced as a last resort. */
const RISK = [0, .06, .16, .36, .62, .88];
const BANNED = /thruway|expressway|memorial highway|central park ave|cross county/i;
GP.rate = function () {
  const { E, N, cls, flag, spd, busy, nm } = this;
  this.risk = new Float32Array(E); this.ban = new Uint8Array(E); this.hot = new Uint8Array(N);
  this.bi = new Float32Array(2 * E); this.bo = new Float32Array(2 * E);
  for (let e = 0; e < E; e++) {
    const c = cls[e], s = spd[e];
    let r = RISK[c]; if (c) r += (s >= 45 ? .38 : s >= 40 ? .3 : s >= 35 ? .14 : s && s <= 25 ? -.04 : 0) + (c >= 3 ? busy[e] * .22 : busy[e] * .08) + (flag[e] & 32 ? .15 : 0);
    this.risk[e] = clamp(r, 0, 1);
    if (c && (s >= 50 || (c === 5 && s >= 45) || (c >= 4 && BANNED.test(this.names[nm[e]])))) { this.ban[e] = 1; this.risk[e] = 1; }
    if (this.risk[e] >= .7) this.hot[this.ea[e]] = this.hot[this.eb[e]] = 1;
    const p = this.pts[e], n = p.length; let i = 1, j = n - 2;
    while (i < n - 1 && dist(p[0], p[i]) < 22) i++; while (j > 0 && dist(p[n - 1], p[j]) < 22) j--;
    const a = brg(p[0], p[i]), b = brg(p[j], p[n - 1]);
    this.bi[2 * e] = a; this.bo[2 * e] = b; this.bi[2 * e + 1] = (b + 180) % 360; this.bo[2 * e + 1] = (a + 180) % 360;
  }
  this.stress = this.risk;
};
const why = (G, e) => { const s = G.spd[e], c = G.cls[e]; return (c === 5 ? 'Main road' : c === 4 ? 'Through road' : 'Busy connector') + (s >= 35 ? `, ${s} mph` : '') + (G.busy[e] > .55 ? ', lots of shops and driveways' : ''); };
GP.safety = function (arcs) {
  const by = new Map(); let L = 0, main = 0, run = 0, longest = 0, ban = 0, top = 0;
  for (const a of arcs) {
    const e = a >> 1, l = this.len[e]; L += l;
    if (this.ban[e]) ban += l; if (this.risk[e] >= .85) top += l;
    if (this.risk[e] >= .7) {
      main += l; run += l; longest = Math.max(longest, run); const n = this.names[this.nm[e]] || 'Unnamed road', b = by.get(n) || { name: n, meters: 0, score: 0, e, big: 0 };
      b.meters += l; b.score += l * this.risk[e]; if (l > b.big) { b.big = l; b.e = e; } by.set(n, b);
    } else if (l > 60) run = 0;
  }
  const f = main / (L || 1), t = top / (L || 1);
  const grade = ban > 150 || f > .32 || longest > 3400 || t > .14 ? 'D' : f > .18 || longest > 1700 || top > Math.max(1200, L * .025) ? 'C' : f > .07 || main > Math.max(1500, L * .04) || longest > 650 || top > Math.max(300, L * .006) ? 'B' : 'A';
  const worst = [...by.values()].filter(b => b.meters > 60).sort((a, b) => b.score - a.score).slice(0, 4).map(b => { const p = this.pts[b.e], q = p[p.length >> 1]; return { name: b.name, meters: Math.round(b.meters), why: why(this, b.e), lat: q[0], lon: q[1] }; });
  return { grade, mainMeters: Math.round(main), longestMainMeters: Math.round(longest), worst };
};

/* cost of riding each road, given what this rider wants today */
GP.costs = function (o) {
  const { E, len, cls, flag, spd, risk, ban, wat, grn, up, dn } = this, c = new Float32Array(2 * E), p = o.pref;
  for (let e = 0; e < E; e++) {
    const k = risk[e]; let m = 1 + p.quiet * (k < .3 ? k * .5 : k < .7 ? .15 + (k - .3) * 1.5 : .75 + (k - .7) * 9 + (spd[e] >= 45 ? 2 : 0));
    m -= .42 * p.water * wat[e] + .22 * p.green * grn[e] + (cls[e] === 0 ? .30 * p.path : 0);
    if (flag[e] & 2) m = m * (o.paved ? 9 : 1.35) + (o.paved ? 3 : 0); if (flag[e] & 16) m += .15;
    m = Math.max(.42, m); if (ban[e]) m = 30;
    if (o.aff) { const a = o.aff[e]; m *= a <= -2 ? 10 : Math.exp(-a * .55); }
    m *= 1 + .24 * (hash(this.nm[e] || e + 9e4, o.seed) - .5);          // same street, same luck: keeps routes smooth
    const b = len[e] * m, lo = len[e] * .4; c[2 * e] = Math.max(lo, b + up[e] * p.climb); c[2 * e + 1] = Math.max(lo, b + dn[e] * p.climb);
    if (flag[e] & 4) c[2 * e + 1] = Infinity; if (flag[e] & 8) c[2 * e] = Infinity;
  }
  return c;
};
const TURN_M = 420;                               // he'd ride this much farther to skip a turn
/* what a junction costs: turning, changing street, lights, and lefts on or across busy roads */
GP.turn = function (p, a) {
  const n = this.from(a), t = ((this.bi[a] - this.bo[p] + 540) % 360) - 180, x = Math.abs(t); let c = this.sig[n] ? 40 : 0;
  if (x > 150) c += 600; else if (x > 42) c += TURN_M; else if (this.nm[a >> 1] !== this.nm[p >> 1]) c += x > 22 ? 110 : 40;
  if (this.hot[n] && !this.sig[n]) c += t < -42 ? 160 : 50;
  return c;
};
/* A* over road segments (not junctions), so turn costs are exact and zig-zags don't pay */
GP.path = function (s, t, C, used, first = -1, prevUsed) {
  if (s === t) return [];
  const { D, P, S, hk, hv, head, adj, raw, eb, ea } = this, st = ++this.stamp, goal = raw.nodes[t], kx = KY * Math.cos(goal[0] * D2R) * 1.0034, done = this.done, cap = hk.length - 2;
  const hw = this.hw || .4, H = n => { const q = raw.nodes[n]; return hw * Math.hypot((q[0] - goal[0]) * KY, (q[1] - goal[1]) * kx); };
  let n = 0, end = -1;
  const push = (k, v) => { if (n > cap) return; let i = n++; while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
  const pop = () => { const r = hv[0], k = hk[--n], v = hv[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = v; return r; };
  const relax = (u, pa, base) => {
    for (let i = head[u]; i < head[u + 1]; i++) {
      const a = adj[i]; let w = C[a]; if (w === Infinity || done[a] === st || (pa >= 0 && (pa ^ 1) === a)) continue;
      const e = a >> 1; if (used && used[e]) w = w * (1 + 2.8 * used[e]) + 40;
      if (pa >= 0) w += this.turn(pa, a);
      const d = base + w; if (S[a] !== st || d < D[a]) { S[a] = st; D[a] = d; P[a] = pa; push(d + H(a & 1 ? ea[e] : eb[e]), a); }
    }
  };
  relax(s, first, 0);
  const root = first;
  while (n) { const a = pop(); if (done[a] === st) continue; done[a] = st; const u = a & 1 ? ea[a >> 1] : eb[a >> 1]; if (u === t) { end = a; break; } relax(u, a, D[a]); }
  if (end < 0) return null;
  const out = []; for (let a = end; ; a = P[a]) { out.push(a); if (P[a] === root) { if (this.from(a) === s) break; } if (P[a] < 0) break; }
  return out.reverse();
};
GP.trim = function (arcs, keep) {                 // drop there-and-back spurs, unless there's a reason to go
  const o = []; for (const a of arcs) { const l = o[o.length - 1]; if (o.length && l === (a ^ 1) && !keep.has(this.from(a))) o.pop(); else o.push(a); } return o;
};
GP.through = function (nodes, C, keep = new Set(), reuse = true, trim = true) {
  const used = reuse ? new Uint8Array(this.E) : null; let out = [];
  for (let i = 1; i < nodes.length; i++) {
    const leg = this.path(nodes[i - 1], nodes[i], C, used, out.length ? out[out.length - 1] : -1) || this.path(nodes[i - 1], nodes[i], C, used); if (!leg) return null;
    if (used) for (const a of leg) used[a >> 1] = Math.min(2, used[a >> 1] + 1);
    for (const a of leg) out.push(a);
  }
  return trim ? this.trim(out, keep) : out;
};
GP.length = function (arcs) { let L = 0; for (const a of arcs) L += this.len[a >> 1]; return L; };
/* re-route around each via point so the loop flows past it instead of poking into it */
GP.relax = function (arcs, vias, C, win) {
  for (const v of vias) {
    const k = arcs.findIndex((a, i) => i && this.from(a) === v); if (k < 0) continue;
    let i = k, j = k, l = 0; while (i > 1 && l < win) l += this.len[arcs[--i] >> 1]; l = 0; while (j < arcs.length - 1 && l < win) l += this.len[arcs[j++] >> 1];
    if (j - i < 2) continue; const s = this.from(arcs[i]), t = this.from(arcs[j]); if (s === t) { arcs = [...arcs.slice(0, i), ...arcs.slice(j)]; continue; }
    const used = new Uint8Array(this.E); arcs.forEach((a, x) => { if (x < i || x >= j) used[a >> 1] = 1; });
    const m = this.path(s, t, C, used, arcs[i - 1]); if (m) arcs = this.trim([...arcs.slice(0, i), ...m, ...arcs.slice(j)], new Set());
  }
  return arcs;
};

/* everything the app shows about a route */
GP.line = function (arcs) { const o = []; for (const a of arcs) { const p = this.pts[a >> 1], n = p.length; for (let i = o.length ? 1 : 0; i < n; i++) o.push(p[a & 1 ? n - 1 - i : i]); } return o; };
GP.profile = function (arcs) {
  const d = [], z = []; let L = 0;
  for (const a of arcs) { const e = a >> 1, q = this.elev[e], n = q.length - 1; for (let i = d.length ? 1 : 0; i <= n; i++) { d.push(L + this.len[e] * i / n); z.push(q[a & 1 ? n - i : i]); } L += this.len[e]; }
  const s = z.map((_, i) => { let t = 0, c = 0; for (let j = Math.max(0, i - 2); j <= Math.min(z.length - 1, i + 2); j++) { const w = 3 - Math.abs(i - j); t += w * z[j]; c += w; } return t / c; });
  return { d, z: s, up: climbOf(s, 2) };
};
function climbOf(s, tol) { let up = 0, lo = s[0] || 0, hi = lo; for (const v of s) { if (v > hi) hi = v; if (v < hi - tol) { if (hi - lo > tol) up += hi - lo; lo = hi = v; } if (v < lo) lo = hi = v; } return hi - lo > tol ? up + hi - lo : up; }
/* Turn-by-turn, the way a friend would say it: only real decisions, jogs folded together */
GP.cues = function (arcs) {
  if (!arcs.length) return [];
  const lab = arcs.map(a => { const e = a >> 1; return this.names[this.nm[e]] || ''; }), cum = [0]; for (const a of arcs) cum.push(cum[cum.length - 1] + this.len[a >> 1]);
  // short unnamed links borrow the next street's name; long ones are paths or plain roads
  for (let i = 0; i < arcs.length;) { if (lab[i]) { i++; continue; } let j = i, path = 0; while (j < arcs.length && !lab[j]) { if (this.cls[arcs[j] >> 1] === 0) path += this.len[arcs[j] >> 1]; j++; } const l = cum[j] - cum[i], pick = l < 90 ? (lab[j] || lab[i - 1] || '') : path > l / 2 ? 'the bike path' : ''; for (let k = i; k < j; k++) lab[k] = pick || ' '; i = j; }
  const line = [], ld = []; let acc = 0; for (const a of arcs) { const p = this.pts[a >> 1], n = p.length, q = a & 1 ? p.slice().reverse() : p; for (let i = line.length ? 1 : 0; i < n; i++) { if (line.length) acc += dist(line[line.length - 1], q[i]); line.push(q[i]); ld.push(acc); } }
  const sc = acc / (cum[arcs.length] || 1), at = m => { m = clamp(m * sc, 0, acc); let i = 1, hi = ld.length - 1; while (i < hi) { const h = (i + hi) >> 1; if (ld[h] < m) i = h + 1; else hi = h; } const t = ld[i] > ld[i - 1] ? (m - ld[i - 1]) / (ld[i] - ld[i - 1]) : 0; return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]; };
  const ang = (a, b) => { const p = at(a - 28), q = at(a), r = at(b), s = at(b + 28); return ((brg(r, s) - brg(p, q) + 540) % 360) - 180; };
  const J = [];                                   // junctions worth a word
  for (let i = 1; i < arcs.length; i++) {
    const a = arcs[i], p = arcs[i - 1], n = this.from(a), changed = lab[i] !== lab[i - 1], t = ((this.bi[a] - this.bo[p] + 540) % 360) - 180, x = Math.abs(t); let need = changed;
    if (!changed && x > 40 && this.deg[n] > 2) for (let k = this.head[n]; k < this.head[n + 1]; k++) { const b = this.adj[k]; if (b === a || b === (p ^ 1)) continue; if (Math.abs(((this.bi[b] - this.bo[p] + 540) % 360) - 180) < x - 15) need = true; }
    if (need) J.push({ a: cum[i], b: cum[i], from: lab[i - 1], to: lab[i] });
  }
  const M = []; for (const j of J) { const l = M[M.length - 1]; if (l && j.a - l.b < 45 && j.a - l.a < 80) { l.b = j.b; l.to = j.to; } else M.push({ ...j }); }
  const o = [{ d: 0, t: 'start', name: lab[0].trim(), at: at(0) }];
  for (const j of M) {
    const t = ang(j.a, j.b), x = Math.abs(t), same = j.from === j.to; if (same && x < 40) continue;
    const kind = x > 150 ? 'uturn' : x < 26 ? 'straight' : (x < 48 ? 'slight ' : '') + (t > 0 ? 'right' : 'left');
    const l = o[o.length - 1]; if (kind === 'straight' && l.name === j.to.trim()) continue;
    o.push({ d: j.a, t: kind, name: j.to.trim(), at: at(j.a) });
  }
  o.push({ d: cum[arcs.length], t: 'finish', name: '', at: line[line.length - 1] });
  return o;
};
GP.features = function (edges, meters, up, turns, sigs, ridden) {
  let L = 0, q = 0, w = 0, g = 0, p = 0, f = 0, big = 0, unp = 0;
  for (const e of edges) { const l = this.len[e]; L += l; q += l * this.risk[e]; w += l * this.wat[e]; g += l * this.grn[e]; if (this.cls[e] === 0) p += l; if (this.risk[e] >= .7) big += l; if (this.flag[e] & 2) unp += l; if (!ridden || !ridden[e]) f += l; }
  L = L || 1; const mi = (meters || L) / MI;
  return { quiet: 1 - q / L, water: w / L, green: g / L, path: p / L, hills: up * FT / mi, flow: -(turns + sigs * .6) / mi, fresh: f / L, main: big / L, dirt: unp / L };
};
GP.lights = function (arcs) { let n = 0, L = 0, last = -99; for (const a of arcs) { if (this.sig[this.from(a)] && this.cls[a >> 1] !== 0) { if (L - last > 70) n++; last = L; } L += this.len[a >> 1]; } return n; };
GP.describe = function (arcs, ridden) {
  const L = this.length(arcs), pr = this.profile(arcs), cues = this.cues(arcs), edges = arcs.map(a => a >> 1), sg = this.lights(arcs);
  let twice = 0; const cnt = new Map(); for (const e of edges) cnt.set(e, (cnt.get(e) || 0) + 1);
  for (const [e, n] of cnt) if (n > 1) twice += this.len[e] * n;
  const turns = cues.filter(c => !/start|finish|straight/.test(c.t)).length;
  const feat = this.features(edges, L, pr.up, turns, sg, ridden), line = this.line(arcs);
  const step = Math.max(1, Math.ceil(pr.d.length / 160)), keep = (_, i) => i % step === 0 || i === pr.d.length - 1;
  return { arcs, meters: L, up: pr.up, feat, cues, turns, signals: sg, overlap: twice / (L || 1), safety: this.safety(arcs), line: encodeLine(line), prof: { d: pr.d.filter(keep).map(Math.round), z: pr.z.filter(keep).map(v => Math.round(v * 10) / 10) } };
};

/* roads the rider has marked, plus a gentle memory of how rides on each road were rated */
GP.memory = function (rides, marks) {
  const aff = new Float32Array(this.E), cnt = new Float32Array(this.E), ridden = new Uint8Array(this.E); this.cache = this.cache || new Map();
  for (const r of rides) {
    if (!r.line) continue; let m = this.cache.get(r.line); if (!m) this.cache.set(r.line, m = [...new Set(this.match(decodeLine(r.line)).edges)]);
    for (const e of m) { ridden[e] = 1; if (r.rating) { aff[e] += (r.rating - 3.4) * .35; cnt[e]++; } }
  }
  for (let e = 0; e < this.E; e++) if (cnt[e]) aff[e] /= cnt[e] + .8;
  for (const m of marks) for (const e of this.road(m.lat, m.lon)) aff[e] = m.kind === 'avoid' ? -3 : 1.2;
  return { aff, ridden };
};
/* how much of the map he has covered: different roads, new ground on each ride, share of roads near home */
GP.explore = function (rides, home, reach = 3 * MI) {
  const seen = new Uint8Array(this.E), fresh = {}, road = new Map(); let unique = 0, near = 0, all = 0; this.cache = this.cache || new Map();
  for (const r of [...rides].filter(r => r.line).sort((a, b) => a.date - b.date)) {
    let m = this.cache.get(r.line), n = 0; if (!m) this.cache.set(r.line, m = [...new Set(this.match(decodeLine(r.line)).edges)]); const names = new Map();
    for (const e of m) { if (!seen[e]) { seen[e] = 1; n += this.len[e]; } if (this.nm[e]) names.set(this.nm[e], (names.get(this.nm[e]) || 0) + this.len[e]); } fresh[r.id] = n; unique += n;
    for (const [k, L] of names) if (L > 150) { const q = road.get(k) || { name: this.names[k], rides: 0, meters: 0 }; q.rides++; q.meters += L; road.set(k, q); }
  }
  for (let e = 0; e < this.E; e++) if (dist(this.raw.nodes[this.ea[e]], home) < reach && dist(this.raw.nodes[this.eb[e]], home) < reach) { all += this.len[e]; if (seen[e]) near += this.len[e]; }
  return { unique, fresh, near, all, roads: [...road.values()].sort((a, b) => b.rides - a.rides || b.meters - a.meters).slice(0, 8) };
};
/* the stretch of same-named road around a tap */
GP.road = function (la, lo, reach = 1600) {
  const e0 = this.edgeNear([la, lo], 60); if (e0 < 0) return []; const n = this.nm[e0]; if (!n) return [e0];
  const seen = new Set([e0]), q = [e0]; while (q.length) { const e = q.pop(); for (const v of [this.ea[e], this.eb[e]]) if (dist(this.raw.nodes[v], [la, lo]) < reach) for (let i = this.head[v]; i < this.head[v + 1]; i++) { const f = this.adj[i] >> 1; if (this.nm[f] === n && !seen.has(f)) { seen.add(f); q.push(f); } } } return [...seen];
};
/* GPS track or drawn line -> roads. Sticks with the current road unless another is clearly
   better, prefers roads that connect to it and run the same way, and drops one-sample blips. */
GP.match = function (pts) {
  const S = []; let meters = 0, next = 0, tot = 0, cur = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]); if (!d) continue;
    for (; next <= meters + d; next += 20) {
      const t = (next - meters) / d, p = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; tot++;
      const q = pts[Math.max(0, i - 3)], r = pts[Math.min(pts.length - 1, i + 2)], h = dist(q, r) > 15 ? brg(q, r) : null;
      let b = -1, bs = 38;
      for (const e of new Set(this.near(this.grid, p[0], p[1], 1))) {
        let s = this.edgeDist(e, p); if (s > 38) continue;
        if (cur >= 0) s += e === cur ? -9 : this.ea[e] === this.ea[cur] || this.ea[e] === this.eb[cur] || this.eb[e] === this.ea[cur] || this.eb[e] === this.eb[cur] ? -4 : 0;
        if (h !== null && this.len[e] > 25) { const g = this.pts[e]; let k = 1, kd = 1e9; for (let j = 1; j < g.length; j++) { const x = segDist(p, g[j - 1], g[j]); if (x < kd) { kd = x; k = j; } } const u = Math.abs(((brg(g[k - 1], g[k]) - h + 540) % 360) - 180); s += Math.min(u, 180 - u) * .28; }
        if (s < bs) { bs = s; b = e; }
      }
      cur = b; S.push(b);
    }
    meters += d;
  }
  const runs = []; for (const e of S) { const l = runs[runs.length - 1]; if (l && l.e === e) l.n++; else runs.push({ e, n: 1 }); }
  const edges = []; for (const r of runs) { if (r.e < 0 || (r.n * 20 < Math.min(this.len[r.e] * .35, 60))) continue; if (edges[edges.length - 1] !== r.e) edges.push(r.e); }
  return { edges, meters, cover: tot ? S.filter(e => e >= 0).length / tot : 0 };
};
GP.fromTrack = function (pts, ridden) {
  if (!pts.length) return null;
  const thin = [pts[0]]; for (const p of pts) if (dist(p, thin[thin.length - 1]) > 8) thin.push(p);
  const m = this.match(thin), prof = { d: [], z: [] }, samples = []; let up = 0, sg = 0, turns = 0, L = 0, c = 0, pn = -1, run = 0;
  for (let i = 1; i < thin.length; i++) { const d = dist(thin[i - 1], thin[i]); c += d; L += d; if (c > 90) { c = 0; const e = this.edgeNear(thin[i], 60); if (e >= 0) { const q = this.elev[e], a = this.raw.nodes[this.ea[e]], b = this.raw.nodes[this.eb[e]], x = dist(thin[i], a), y = dist(thin[i], b), t = x / (x + y || 1); samples.push([L, q[Math.round(t * (q.length - 1))]]); } } }
  if (samples.length > 2) {
    const z = samples.map((s, i) => { const w = samples.slice(Math.max(0, i - 1), i + 2); return w.reduce((t, v) => t + v[1], 0) / w.length; }); up = climbOf(z, 2.5);
    const st = Math.max(1, Math.ceil(z.length / 160)); samples.forEach((s, i) => { if (i % st === 0 || i === z.length - 1) { prof.d.push(Math.round(s[0])); prof.z.push(Math.round(z[i] * 10) / 10); } });
  }
  const seen = []; for (const e of m.edges) { if (this.nm[e] !== pn) { if (pn >= 0 && run > 90) turns++; pn = this.nm[e]; run = 0; } run += this.len[e]; if (this.cls[e]) for (const v of [this.ea[e], this.eb[e]]) if (this.sig[v] && !seen.some(s => dist(s, this.raw.nodes[v]) < 70)) { seen.push(this.raw.nodes[v]); sg++; } }
  return { meters: m.meters, up, feat: m.edges.length ? this.features(m.edges, m.meters, up, turns * .85, sg, ridden) : null, cover: m.cover, safety: m.edges.length ? this.safety(m.edges.map(e => 2 * e)) : null, line: encodeLine(thin), prof };
};
/* tapped points -> the route along roads between them */
GP.trace = function (points, ridden) {
  const n = []; for (const p of points) { const v = this.nodeNear(p[0], p[1]); if (v >= 0 && v !== n[n.length - 1]) n.push(v); } if (n.length < 2) return null;
  this.traceC = this.traceC || this.costs({ pref: { quiet: .25, water: 0, green: 0, path: .3, climb: 0 }, paved: false, seed: 0 });
  const arcs = this.through(n, this.traceC, undefined, false, false); return arcs && arcs.length ? this.describe(arcs, ridden) : null;
};

/* a ride already taken -> the same roads again, with turns. Null unless it really is the same ride. */
GP.retrace = function (pts, ridden) {
  const m = this.match(pts), E = m.edges, C = this.traceC || (this.traceC = this.costs({ pref: { quiet: .25, water: 0, green: 0, path: .3, climb: 0 }, paved: false, seed: 0 })), N = this.raw.nodes; if (m.cover < .9 || !E.length) return null;
  const ends = e => [this.ea[e], this.eb[e]], arcs = []; let at = -1;
  for (let i = 0; i < E.length; i++) {
    const e = E[i], [a, b] = ends(e);
    if (at < 0) { const n = E[i + 1] === undefined ? [] : ends(E[i + 1]), out = n.includes(b) && !n.includes(a) ? b : n.includes(a) && !n.includes(b) ? a : dist(N[a], pts[0]) < dist(N[b], pts[0]) ? b : a; arcs.push(e * 2 + (out === b ? 0 : 1)); at = out; continue; }
    if (at !== a && at !== b) {                    // a short hole in the match: bridge it
      const legs = [a, b].map(v => { const l = this.path(at, v, C, null); return l && { l, v, m: this.length(l) }; }).filter(Boolean).sort((x, y) => x.m - y.m)[0]; if (!legs || legs.m > 400) return null;
      arcs.push(...legs.l); at = legs.v; if (legs.l.length && legs.l[legs.l.length - 1] >> 1 === e) continue;
    }
    arcs.push(e * 2 + (at === a ? 0 : 1)); at = at === a ? b : a;
  }
  const d = this.describe(arcs, ridden), L = decodeLine(d.line), far = (P, Q) => { let n = 0, off = 0; for (let i = 0; i < P.length; i += 3) { n++; let k = 1e9; for (let j = 1; j < Q.length && k > 45; j++) k = Math.min(k, segDist(P[i], Q[j - 1], Q[j])); if (k > 45) off++; } return off / n; };
  return Math.abs(d.meters / m.meters - 1) < .03 && far(L, pts) < .02 && far(pts, L) < .02 ? d : null;
};

/* ---------- plans that change mid-ride ---------- */
/* the road he is on and which way he is going along it: {a: arc, back: metres of it already behind him} */
GP.facing = function (p, hd) {
  const e = this.edgeNear(p, 45); if (e < 0) return null; const q = this.pts[e]; let b = 1e9, at = 0, L = 0, dir = 0;
  for (let i = 1; i < q.length; i++) { const d = segDist(p, q[i - 1], q[i]), l = dist(q[i - 1], q[i]); if (d < b) { b = d; dir = brg(q[i - 1], q[i]); const x = dist(q[i - 1], p); at = L + Math.min(l, Math.sqrt(Math.max(0, x * x - d * d))); } L += l; }
  at *= this.len[e] / (L || 1); const o = [2 * e, 2 * e + 1].filter(a => this.legal(a)).map(a => ({ a, back: a & 1 ? this.len[e] - at : at, off: hd == null ? 0 : Math.abs(((hd - dir - (a & 1 ? 180 : 0) + 900) % 360) - 180) }));
  return o.sort((x, y) => x.off - y.off);
};
/* start a described route part way along its first road */
GP.clip = function (d, m) {
  if (!(m > 1)) return d; const p = decodeLine(d.line), k = lineLen(p) / (d.meters || 1); let L = 0, i = 1; m = Math.min(m, d.meters - 1); while (i < p.length - 1 && L + dist(p[i - 1], p[i]) < m * k) L += dist(p[i - 1], p[i++]);
  const w = dist(p[i - 1], p[i]) || 1, t = clamp((m * k - L) / w, 0, 1), at = [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t], cues = d.cues.filter(c => c.t !== 'start' && c.d > m).map(c => ({ ...c, d: c.d - m })), was = [...d.cues].reverse().find(c => c.d <= m);
  return { ...d, clipped: m, meters: d.meters - m, line: encodeLine([at, ...p.slice(i)]), cues: [{ d: 0, t: 'start', name: was ? was.name : '', at }, ...cues], prof: { d: d.prof.d.map(v => Math.max(0, Math.round(v - m))), z: d.prof.z } };
};
/* from where he is, facing the way he faces, to a junction. Turning round on the spot is allowed but costs half a mile. */
GP.legFrom = function (at, t, C, used, extra = () => 0) {
  let best = null; for (const [i, f] of at.entries()) { const n = this.to(f.a), l = n === t ? [] : this.path(n, t, C, used, f.a); if (!l) continue; const last = l.length ? l[l.length - 1] : f.a; let c = (i || f.off > 110 ? 850 : 0) + C[f.a] * (1 - f.back / this.len[f.a >> 1]) + extra(last), p = f.a; for (const a of l) { c += C[a] + this.turn(p, a); p = a; } if (!best || c < best.c) best = { c, arcs: [f.a, ...l], back: f.back, round: f.off > 110 }; } return best;
};
/* he left the route: the least bother to get back on it further along, never by simply turning him round if going on is as good */
GP.reroute = function (o) {
  const { p, hd, arcs, along = 0, cost: C, ridden } = o, at = this.facing(p, hd); if (!at || !at.length || !arcs || !arcs.length) return null; this.hw = .4;
  const cum = [0]; for (const a of arcs) cum.push(cum[cum.length - 1] + this.len[a >> 1]); const total = cum[arcs.length], left = total - along, reach = along + clamp(left * .25, 1200, 5000), at0 = []; let last = -1e9;
  for (let i = 0; i < arcs.length; i++) if (cum[i] > along + 40 && cum[i] <= reach && cum[i] - last >= (reach - along) / 16) { at0.push(i); last = cum[i]; } if (left < 1500 || !at0.length) at0.push(arcs.length);
  let best = null; for (const i of at0) { const n = i < arcs.length ? this.from(arcs[i]) : this.to(arcs[arcs.length - 1]), l = this.legFrom(at, n, C, null, a => i < arcs.length ? this.turn(a, arcs[i]) : 0); if (!l) continue; const c = l.c + (cum[i] - along); if (!best || c < best.c) best = { ...l, c, i }; }
  if (!best) return null; const d = this.clip(this.describe([...best.arcs, ...arcs.slice(best.i)], ridden), best.back); d.skipped = cum[best.i] - along; d.round = best.round; return d;
};
/* he wants to carry on his own way: a fresh route home from here, about `miles` long, on roads he hasn't just ridden */
GP.onward = function (o) {
  const { p, hd, to, miles, cost: C, ridden, been = [], pick = 0 } = o, at = this.facing(p, hd), end = this.nodeNear(to.lat, to.lon); if (!at || !at.length || end < 0) return null; this.hw = .4;
  const N = this.raw.nodes, E = N[end], M = miles * MI, kx = KY * Math.cos(p[0] * D2R) * 1.0034, h0 = hd == null ? brg(p, E) : hd, used = new Uint8Array(this.E), out = []; for (const e of been) used[e] = 1;
  const run = (th, scale) => {
    const v = r => [p[0] + Math.cos(th * D2R) * r / KY, p[1] + Math.sin(th * D2R) * r / kx]; let lo = 0, hi = M; for (let i = 0; i < 20; i++) { const r = (lo + hi) / 2; r + dist(v(r), E) < M * scale ? lo = r : hi = r; } const n = this.nodeNear(...v(lo), 3); if (n < 0 || n === end) return null;
    const a = this.legFrom(at, n, C, used); if (!a) return null; const u = used.slice(); for (const x of a.arcs) u[x >> 1] = 1; const b = this.path(n, end, C, u, a.arcs[a.arcs.length - 1]); if (!b) return null;
    const arcs = this.trim([...a.arcs, ...b], new Set()), L = this.length(arcs) - a.back; if (!arcs.length || arcs[0] !== a.arcs[0]) return null; let c = 0, twice = 0, spin = a.round ? 1 : 0; for (let i = 1; i < arcs.length; i++) if (Math.abs(((this.bi[arcs[i]] - this.bo[arcs[i - 1]] + 540) % 360) - 180) > 145) spin++; const s = new Set(); for (const x of arcs) { c += C[x]; const e = x >> 1; if (s.has(e) || used[e]) twice += this.len[e]; s.add(e); }
    return { arcs, back: a.back, round: a.round, spin, L, th, v: spin * 4 + Math.abs(L - M) / M * 7 + c / (L || 1) * .7 + twice / (L || 1) * 3 - Math.cos((th - h0) * D2R) * .5 };
  };
  if (M > dist(p, E) * 1.35) for (const da of [0, 30, -30, 60, -60, 95, -95, 135, -135]) { let r = run(h0 + da, .78); if (r && Math.abs(r.L - M) > M * .08) r = [r, run(h0 + da, clamp(.78 * M / r.L, .3, .98))].filter(Boolean).sort((a, b) => a.v - b.v)[0]; if (r) out.push(r); }
  out.sort((a, b) => a.v - b.v); const far = []; for (const r of out) if ((!r.spin || out.every(q => q.spin)) && far.every(q => Math.cos((q.th - r.th) * D2R) < .92)) far.push(r); let g = far.length ? far[pick % far.length] : null;
  if (!g || g.L > M * 1.6) { const l = this.legFrom(at, end, C, used); if (!l) return null; g = l; } return { ...this.clip(this.describe(g.arcs, ridden), g.back), round: g.round };
};
/* by way of a pinned spot, then home a different way */
GP.byWay = function (o) {
  const { p, hd, spot, to, cost: C, ridden } = o, at = this.facing(p, hd), n = this.nodeNear(spot.lat, spot.lon), end = this.nodeNear(to.lat, to.lon); if (!at || !at.length || n < 0 || end < 0) return null; this.hw = .4;
  const a = this.legFrom(at, n, C, null); if (!a) return null; const used = new Uint8Array(this.E); for (const x of a.arcs) used[x >> 1] = 1; const b = n === end ? [] : this.path(n, end, C, used, a.arcs[a.arcs.length - 1]) || this.path(n, end, C, used); return b && { ...this.clip(this.describe([...a.arcs, ...b], ridden), a.back), round: a.round };
};
/* ground height every 90 m along a ridden line, for climbing mile by mile */
GP.heights = function (pts) {
  const o = { d: [], z: [] }; let L = 0, c = 0; for (let i = 1; i < pts.length; i++) { const d = dist(pts[i - 1], pts[i]); c += d; L += d; if (c > 90 || !o.d.length) { c = 0; const e = this.edgeNear(pts[i], 60); if (e >= 0) { const q = this.elev[e], a = this.raw.nodes[this.ea[e]], b = this.raw.nodes[this.eb[e]], x = dist(pts[i], a), y = dist(pts[i], b); o.d.push(L); o.z.push(q[Math.round(x / (x + y || 1) * (q.length - 1))]); } } }
  o.z = o.z.map((_, i) => { const w = o.z.slice(Math.max(0, i - 1), i + 2); return w.reduce((t, v) => t + v, 0) / w.length; }); o.L = L; return o;
};

/* ---------- finding loops ---------- */
const MOOD = { water: { pref: { water: 1.5 }, f: ['water', 1.0] }, quiet: { pref: { quiet: .9 }, f: ['quiet', .8] }, green: { pref: { green: 1.8 }, f: ['green', .9] }, path: { pref: { path: 1.8 }, f: ['path', 1.0] }, flat: { pref: { climb: 22 }, f: ['hills', -.9] }, hills: { pref: { climb: -14 }, f: ['hills', .9] }, fresh: { pref: {}, f: ['fresh', .7] } };
GP.prefs = function (T, moods) {
  const w = T.w, p = { quiet: clamp(.7 + w.quiet * 1.3, .5, 2), water: clamp(w.water * 2.4, -.4, 1.8), green: clamp(w.green * 2.4, -.4, 1.8), path: clamp(w.path * 2.6, -.4, 2), climb: clamp(5 - w.hills * 18, -8, 18) };
  for (const m of moods) { const q = (MOOD[m] || {}).pref; if (q) for (const k in q) p[k] = k === 'climb' ? q[k] : p[k] + q[k]; } return p;
};
/* nice places to ride *through*: ~600 m cells ranked by waterfront, greenery, car-free path and hilliness */
GP.spots = function (paved) {
  const key = paved ? 'sp1' : 'sp0'; if (this[key]) return this[key]; const m = new Map();
  for (let e = 0; e < this.E; e++) {
    if (this.risk[e] >= .7 || (paved && this.flag[e] & 2)) continue; const p = this.pts[e][this.pts[e].length >> 1], k = Math.floor(p[0] / .0055) * 1e5 + Math.floor(p[1] / .0072), l = this.len[e];
    let c = m.get(k); if (!c) m.set(k, c = { water: 0, green: 0, path: 0, climb: 0, len: 0, best: new Map() });
    c.water += l * this.wat[e]; c.green += l * this.grn[e]; if (this.cls[e] === 0) c.path += l; c.climb += this.up[e] + this.dn[e]; c.len += l;
    for (const v of [this.ea[e], this.eb[e]]) if (this.deg[v] >= 2) c.best.set(v, (c.best.get(v) || 0) + l * (.1 + this.wat[e] + this.grn[e] * .5 + (this.cls[e] === 0 ? 1.4 : 0)) - this.risk[e] * 120 + (this.deg[v] < 3 ? -60 : 0));
  }
  const o = []; for (const c of m.values()) { if (!c.best.size || c.len < 150) continue; let b = -1, s = -1e9; for (const [v, x] of c.best) if (x > s) { s = x; b = v; } o.push({ n: b, ll: this.raw.nodes[b], water: Math.min(1, c.water / 900), green: Math.min(1, c.green / 1500), path: Math.min(1, c.path / 600), climb: Math.min(1, c.climb / c.len * 18) }); }
  return this[key] = o;
};
/* a town or neighbourhood he can ask for: its pleasant junctions, best first, and which nodes count as being there */
const CITY_ISLAND = [40.8473, -73.7866];
GP.zone = function (a, r = dist([a.lat, a.lon], CITY_ISLAND) < 300 ? 1000 : 1300) {   // tighter there, so the mainland end of the bridge doesn't count
  const key = a.lat.toFixed(4) + a.lon.toFixed(4); this.zones = this.zones || new Map(); if (this.zones.has(key)) return this.zones.get(key);
  const c = [a.lat, a.lon], has = new Uint8Array(this.N), all = []; for (const n of new Set(this.near(this.ngrid, a.lat, a.lon, Math.ceil(r / 200)))) { const d = dist(c, this.raw.nodes[n]); if (d > r) continue; has[n] = 1; if (this.deg[n] < 3) continue; let s = -d / r * .8, w = 0; for (let i = this.head[n]; i < this.head[n + 1]; i++) { const e = this.adj[i] >> 1; s -= this.risk[e] * .35; w++; if (this.cls[e] === 3 || this.cls[e] === 2) s += .1; } all.push([s, n]); }
  const z = all.length < 5 ? null : { has, nodes: all.sort((p, q) => q[0] - p[0]).slice(0, 14).map(p => p[1]) }; this.zones.set(key, z); return z;
};
/* the shortest way round a handful of places and back (cheapest insertion, then uncrossing) */
GP.ring = function (home, nodes) {
  const P = n => this.raw.nodes[n], d = (a, b) => dist(P(a), P(b)); let r = [home, home];
  for (const n of nodes.slice().sort((a, b) => d(home, b) - d(home, a))) { let at = 1, bd = Infinity; for (let i = 1; i < r.length; i++) { const x = d(r[i - 1], n) + d(n, r[i]) - d(r[i - 1], r[i]); if (x < bd) { bd = x; at = i; } } r.splice(at, 0, n); }
  for (let go = r.length > 4, t = 0; go && t < 12; t++) { go = false; for (let i = 1; i < r.length - 2; i++) for (let j = i + 1; j < r.length - 1; j++) if (d(r[i - 1], r[j]) + d(r[i], r[j + 1]) < d(r[i - 1], r[i]) + d(r[j], r[j + 1]) - 1) { r = [...r.slice(0, i), ...r.slice(i, j + 1).reverse(), ...r.slice(j + 1)]; go = true; } }
  let len = 0; for (let i = 1; i < r.length; i++) len += d(r[i - 1], r[i]); return { list: r.slice(1, -1), len };
};
/* the towns he can pick from: only ones with roads to ride, nearest first */
GP.areas = function (towns, from) {
  const o = []; for (const t of towns.filter(t => (t[0] <= 2 || KNOWN.test(t[1])) && !/\//.test(t[1])).sort((a, b) => a[0] - b[0])) { const p = [t[2], t[3]]; if (o.some(q => q.name === t[1] || dist(p, [q.lat, q.lon]) < 450) || !this.zone({ lat: t[2], lon: t[3] })) continue; o.push({ name: t[1], lat: t[2], lon: t[3], miles: dist(from, p) / MI }); }
  return o.filter(a => a.miles > .8).sort((a, b) => a.miles - b.miles);
};
GP.loops = function (o) {
  const { lat, lon, miles, moods = [], seed = 1, taste, mem, paved = true, avoidSig = [], areas = [], tries = 72 } = o, t0 = Date.now(), D = miles * MI, budget = (o.budget || 2200) * (miles > 30 ? Math.min(2, 1 + (miles - 30) / 50) : 1); this.hw = miles > 20 ? .62 : .4;
  const home = this.nodeNear(lat, lon); if (home < 0) return { error: 'far' };
  const H = this.raw.nodes[home], T = taste, pref = this.prefs(T, moods), kx = KY * Math.cos(H[0] * D2R) * 1.0034, cands = [];
  const aff = mem && Float32Array.from(mem.aff); if (aff && moods.includes('fresh')) for (let e = 0; e < this.E; e++) if (mem.ridden[e] && aff[e] > -2) aff[e] -= .8;
  const C = [0, 1, 2].map(i => this.costs({ pref, paved, aff, seed: seed * 7 + i }));
  let rs = seed * 977; const rnd = () => hash(++rs, seed);
  const pull = n => { let b = 0, w = 0; for (let i = this.head[n]; i < this.head[n + 1]; i++) { const e = this.adj[i] >> 1; b += this.wat[e] * (.3 + pref.water) + this.grn[e] * (.2 + pref.green * .6) + (this.cls[e] === 0 ? .5 + pref.path : 0) - this.risk[e] * 1.2 + (this.cls[e] === 3 || this.cls[e] === 2 ? .45 : 0) - (this.flag[e] & 2 && paved ? 3 : 0) + (aff ? clamp(aff[e], -2, 1) * .5 : 0); w++; } return w ? b / w : -9; };
  const spot = (th, r, k) => {                    // a pleasant junction near bearing th, distance r
    const la = H[0] + Math.cos(th) * r / KY, lo = H[1] + Math.sin(th) * r / kx, R = Math.max(250, r * .16); let b = -1, bs = -1e9;
    for (const n of this.near(this.ngrid, la, lo, Math.min(Math.max(1, Math.ceil(R / 210)), 6))) { if (this.deg[n] < 3) continue; const d = dist([la, lo], this.raw.nodes[n]); if (d > R) continue; const s = pull(n) + hash(n, seed * 31 + k) * .8 - d / R * .5; if (s > bs) { bs = s; b = n; } } return b;
  };
  // attractors within reach, valued by what the rider wants
  const reach = D / 2.35, want = { water: Math.max(0, .15 + pref.water), green: Math.max(0, .1 + pref.green * .6), path: Math.max(0, .15 + pref.path), climb: clamp(-pref.climb / 7, 0, 2) };
  const pool = this.spots(paved).map(s => ({ ...s, d: dist(H, s.ll), v: s.water * want.water + s.green * want.green + s.path * want.path + (s.climb - .45) * want.climb - s.climb * clamp((pref.climb - 9) / 9, 0, 1.4) + (aff && this.hatedAt(s.n, aff) ? -3 : 0) })).filter(s => s.d > Math.min(500, D * .06) && s.d < reach && s.v > .1);
  pool.sort((a, b) => b.v - a.v);
  // a few from each part of the map, so one great bike path can't claim every long ride
  const cell = Math.max(1200, D / 22), tally = new Map(), top = pool.filter(s => { const k = Math.floor((s.ll[0] - H[0]) * KY / cell) * 1000 + Math.floor((s.ll[1] - H[1]) * kx / cell), n = tally.get(k) || 0; tally.set(k, n + 1); return n < 4; }).slice(0, 320), wsum = top.reduce((t, s) => t + (s.w = s.v ** 1.6), 0);
  const themed = moods.includes('water') || moods.includes('path') || moods.includes('green');
  const draw = () => { let x = rnd() * wsum; for (const s of top) if ((x -= s.w) <= 0) return s; return top[top.length - 1]; };
  // the compass directions that have somewhere to go (no use aiming at the Sound), in a shuffled order
  const wayOf = ll => Math.atan2((ll[1] - H[1]) * kx, (ll[0] - H[0]) * KY), room = new Array(8).fill(0); for (const s of top) if (s.d > reach * .35) room[Math.round(wayOf(s.ll) / (Math.PI / 4) + 8) % 8]++;
  const open = room.map((n, i) => [i * Math.PI / 4, n]).filter(x => x[1] >= Math.max(4, Math.max(...room) * .3)).map((x, i) => [x[0], hash(i, seed * 3 + 11)]).sort((a, b) => a[1] - b[1]).map(x => x[0]), aim = k => !open.length ? k * 2.4 : k % 3 ? open[(k - (k / 3 | 0)) % open.length] : open[0];
  const trio = (stop, scale, k) => {              // attractors that make a round trip of about the right length
    let best = null, bs = -1e9; const nv = Math.min(5, 2 + (k % 3 === 2) + (themed && D > 9000 ? k % 3 : 0));
    for (let i = 0; i < 220; i++) {
      const v = stop >= 0 ? [{ n: stop, ll: this.raw.nodes[stop], v: 0, d: dist(H, this.raw.nodes[stop]) }, draw()] : [draw(), draw()]; while (v.length < nv) v.push(draw()); if (new Set(v.map(s => s.n)).size < v.length) continue;
      const a = v.map(s => Math.atan2((s.ll[1] - H[1]) * kx, (s.ll[0] - H[0]) * KY)); let cx = 0, cy = 0; a.forEach(t => { cx += Math.cos(t); cy += Math.sin(t); }); const mid = Math.atan2(cy, cx), ord = v.map((s, j) => [s, ((a[j] - mid) / D2R + 540) % 360 - 180]).sort((p, q) => p[1] - q[1]).map(p => p[0]);
      let per = ord[0].d + ord[ord.length - 1].d, tight = 0; for (let j = 1; j < ord.length; j++) { const g = dist(ord[j - 1].ll, ord[j].ll); per += g; if (g < D * .06) tight++; }
      const s = v.reduce((t, q) => t + q.v, 0) / v.length * 1.4 - Math.abs(per * scale - D) / D * 9 - tight * (nv > 3 ? .2 : .5) + rnd() * .4 + (moods.length ? .5 : 2) * Math.cos(mid - aim(k)); if (s > bs) { bs = s; best = ord.map(q => q.n); }
    } return best;
  };
  // places he asked for: every loop has to touch all of them
  const via = o.via ? this.nodeNear(o.via.lat, o.via.lon) : -1; if (o.via && via < 0) return { error: 'far' };
  const zones = areas.map(a => this.zone(a)).filter(Boolean); if (zones.length < areas.length) return { error: 'far' };
  const asked = zones.length > 0 || via >= 0, ringOf = v => this.ring(home, v);
  let must = null, swell = 1.32;
  if (asked) {
    must = k => { const v = zones.map((z, i) => z.nodes[k ? Math.floor(hash(k * 7 + i, seed) ** 1.6 * z.nodes.length) : 0]); if (via >= 0) v.push(via); return [...new Set(v)].filter(n => n !== home); };
    let least = Infinity; for (let k = 0; k < 3; k++) { const v = ringOf(must(k)); if (!v.list.length) { least = 0; break; } const a = this.through([home, ...v.list, home], C[k], new Set(v.list)); if (a) { const L = this.length(a); if (L < least) { least = L; swell = clamp(L / v.len, 1.05, 2); } } }
    if (least > D * 1.1) return { error: 'short', need: Math.ceil(least / MI / 1.04) };
  }
  let cafes = [];
  if (via < 0 && moods.includes('coffee')) { const all = this.stops.filter(s => s[0] === 'c').map(s => ({ s, d: dist(H, [s[2], s[3]]) })); cafes = all.filter(x => x.d * 1.3 > D * .14 && x.d * 1.3 < D * .42).map(x => ({ ...x, k: hash(x.s[4], seed) + pull(x.s[4]) * .5 - (/dunkin|starbucks|tim horton|mcdonald/i.test(x.s[1]) ? .6 : 0) })).sort((a, b) => b.k - a.k).slice(0, 18); if (!cafes.length) cafes = all.filter(x => x.d * 2.6 < D).sort((a, b) => b.d - a.d).slice(0, 6); }
  const GR = { A: 0, B: .3, C: 2.2, D: 9 }, seenLoop = new Set();
  const add = c => {
    const id = Math.round(c.L) + ':' + c.arcs[c.arcs.length >> 1]; if (seenLoop.has(id)) return null; seenLoop.add(id);
    Object.assign(c, this.quick(c.arcs, mem && mem.ridden)); if (c.overlap > .5) return null;
    c.pred = predict(T, c.feat); c.set = new Set(c.arcs.map(a => a >> 1)); c.safe = this.safety(c.arcs); let s = c.pred.raw, af = 0;
    for (const m of moods) { const q = MOOD[m]; if (q) s += q.f[1] * clamp((c.feat[q.f[0]] - NORM[q.f[0]][0]) / NORM[q.f[0]][1], -3, 5); }
    if (aff) { for (const e of c.set) af += aff[e] * this.len[e]; s += clamp(af / c.L, -1, .5); }
    s -= 8 * Math.max(0, c.off - .03) + (c.off > .08 ? 2 : 0) + 4.5 * Math.max(0, c.overlap - .06) + (paved ? 4 : .5) * c.feat.dirt + GR[c.safe.grade] + (moods.length ? .55 : 1.1) * Math.max(0, c.tpm - (D < 11000 ? 1.6 : 1)) + 2.5 * c.feat.main; c.score = s; cands.push(c); return c;
  };
  let ran = 0; const near = D > 25 * MI ? .05 : .04;
  let best = null;
  const go = (vias, stop, cost, win) => {
    const keep = new Set([stop, via].filter(v => v >= 0));
    let arcs = this.through([home, ...vias, home], cost, keep); if (!arcs || arcs.length < 4) return null;
    arcs = this.relax(arcs, vias.filter(v => !keep.has(v)), cost, win); ran++; const L = this.length(arcs), off = Math.abs(L - D) / D; if (!zones.every(z => arcs.some(a => z.has[this.from(a)]))) return L; if (!best || off < best.off) best = { arcs, off, L, vias, stop, cost }; return L;
  };
  for (let k = 0; k < tries && Date.now() - t0 < budget * (cands.length < 3 ? 4 : cands.length < (D > 50 * MI ? 14 : 8) ? 2 : cands.length < 14 ? .6 : .42); k++) {
    const stop = cafes.length ? cafes[k % cafes.length].s[4] : -1;
    const pulls = top.length > 6 && (stop < 0 ? k % 4 !== 1 : k % 2 === 0), cost = C[k % 3]; best = null;
    const attempt = vias => go(vias, stop, cost, pulls ? 450 : clamp(D * .06, 250, 1600));
    if (asked) {                                    // his places first, then nice detours until it's long enough
      const base = must(k); if (stop >= 0 && !base.includes(stop)) base.push(stop); let sc = swell;
      for (let it = 0; it < 4; it++) {
        let pick = null, bs = -1e9; const bare = ringOf(base), room = D - bare.len * sc, most = room < D * .1 || !top.length ? 0 : room < D * .3 ? 1 : 1 + (k + it) % 3;
        for (let i = 0; i < (most ? 120 : 1); i++) { const x = []; for (let j = 0; j < most; j++) x.push(draw()); const v = ringOf([...new Set([...base, ...x.map(s => s.n)])]), s = (most ? x.reduce((t, q) => t + q.v, 0) / most * 1.2 : 0) - Math.abs(v.len * sc - D) / D * 10 + rnd() * .5; if (s > bs) { bs = s; pick = v; } }
        if (!pick.list.length) break; const L = attempt(k % 2 ? pick.list.slice().reverse() : pick.list); if (!L || (best && best.off < near)) break; sc = clamp(sc * .4 + L / pick.len * .6, 1.02, 2.4);
      }
    }
    else if (pulls) { let sc = 1.32; for (let it = 0; it < 4; it++) { const v = trio(stop, sc, k); if (!v) break; const L = attempt(v); if (!L || (best && best.off < near)) break; let per = 0, p = H; for (const n of v) { per += dist(p, this.raw.nodes[n]); p = this.raw.nodes[n]; } per += dist(p, H); sc = clamp(sc * .4 + L / per * .6, 1.05, 2.2); } }
    else {
      const th = (k * 137.508 + hash(seed, 5) * 360) * D2R, phi = [24, 38, 52][k % 3] * D2R, three = k % 8 === 5; let lo = 0, hi = Infinity, r = D / (1.32 * (2 + 2 * Math.sin(phi) + (three ? .25 : 0)));
      if (stop >= 0) r = Math.max(300, (D / 1.32 - dist(H, this.raw.nodes[stop])) * .52);
      for (let it = 0; it < 5; it++) {
        let vias;
        if (stop >= 0) { const q = this.raw.nodes[stop], a = Math.atan2((q[1] - H[1]) * kx, (q[0] - H[0]) * KY), off = (k % 4 < 2 ? 1 : -1) * [35, 60, 90, 125][(k >> 2) % 4] * D2R, x = spot(a + off, r, k); if (x < 0) break; vias = k % 4 < 2 ? [stop, x] : [x, stop]; }
        else { vias = three ? [spot(th - phi, r * .85, k), spot(th, r * 1.12, k + 100), spot(th + phi, r * .85, k + 200)] : [spot(th - phi, r, k), spot(th + phi, r, k + 100)]; if (vias.some(v => v < 0)) break; }
        const L = attempt(vias); if (!L || (best && best.off < near)) break; if (L > D) hi = Math.min(hi, r); else lo = Math.max(lo, r);
        let nr = r * clamp(D / L, .55, 1.7); if (nr <= lo || nr >= hi) nr = hi < Infinity ? (lo + hi) / 2 : lo * 1.2; if (Math.abs(nr - r) < 25) break; r = nr;
      }
    }
    if (best && best.off < .25) add(best);
  }
  if (!cands.length) return { routes: [], ran, tried: 0, ms: Date.now() - t0 };
  // polish: nudge the most promising loops one waypoint at a time and keep what gets better
  const ctr = c => c.ctr || (c.ctr = c.arcs.reduce((t, a) => { const n = this.raw.nodes[this.from(a)], l = this.len[a >> 1] / c.L; t[0] += n[0] * l; t[1] += n[1] * l; return t; }, [0, 0])), way = c => wayOf(ctr(c)), lean = aim(0), sector = c => Math.round(way(c) / (Math.PI / 4) + 8) % 8;
  const ranked = cands.slice().sort((a, b) => b.score - a.score), quota = {}, elite = ranked.filter(c => { const k = asked ? 0 : sector(c); quota[k] = (quota[k] || 0) + 1; return quota[k] <= (asked ? 8 : Math.cos(k * Math.PI / 4 - lean) > .6 ? 4 : 2); });
  for (let k = 0, miss = 0; Date.now() - t0 < budget * .92 && k < 500 && miss < 160; k++) {
    const c = elite[Math.floor(rnd() ** 1.5 * elite.length)], v = c.vias.slice(), x = rnd(), i = Math.floor(rnd() * v.length), fixedVia = v[i] === c.stop || v[i] === via; let p = -1;
    const at = this.raw.nodes[v[i]], rad = D * (.05 + rnd() * .14);
    if (x < .15 && v.length > 2 && !fixedVia) v.splice(i, 1);
    else {
      if (top.length > 6 && rnd() < .6) for (let t = 0; t < 12 && p < 0; t++) { const s = draw(); if (dist(s.ll, at) < rad * 2 && !v.includes(s.n)) p = s.n; }
      if (p < 0) { const th = rnd() * 6.283, la = at[0] + Math.cos(th) * rad / KY, lo = at[1] + Math.sin(th) * rad / kx, near = this.near(this.ngrid, la, lo, 1).filter(n => this.deg[n] > 2 && !(aff && this.hatedAt(n, aff))); if (near.length) p = near.reduce((b, n) => pull(n) > pull(b) ? n : b, near[Math.floor(rnd() * near.length)]); }
      if (p < 0) continue; if (x < .45 && v.length < 6 || fixedVia) v.splice(i + (rnd() < .5 ? 1 : 0), 0, p); else v[i] = p;
    }
    best = null; miss++; if (!go(v, c.stop, c.cost, 450) || !best || best.off > .16) continue; const n = add(best); if (n && n.score > c.score) { elite[elite.indexOf(c)] = n; miss = 0; }
  }
  const lenOf = s => { let t = 0; for (const e of s) t += this.len[e]; return t; };
  const jac = (a, b) => { let i = 0; const [x, y] = a.size < b.size ? [a, b] : [b, a]; for (const e of x) if (y.has(e)) i += this.len[e]; return i / (Math.min(lenOf(a), lenOf(b)) || 1); };
  if (o.debug) o.debug(cands, { lean, way, open });
  const old = avoidSig.map(a => new Set(a)); let ok3 = cands.filter(c => c.safe.grade !== 'D' && c.off <= .08); if (ok3.length < 3) ok3 = cands.filter(c => c.safe.grade !== 'D'); ok3.sort((a, b) => b.score - a.score);
  if (!ok3.length) return { routes: [], ran, tried: cands.length, ms: Date.now() - t0 };
  const picks = [], ok = (c, lim) => picks.every(p => jac(p.set, c.set) < lim) && old.every(s => jac(s, c.set) < .72);
  const take = (list, lim) => { const c = list.find(c => !picks.includes(c) && ok(c, lim)); if (c) picks.push(c); return c; };
  // three loops should go three ways: each search leans toward one side of town, and the others look elsewhere
  if (!asked) {                                    // lead with the best loop that way, unless it's clearly worse than the best anywhere
    const slack = moods.length ? .3 : .6 + 3 / (1 + (T.count || 0) / 4), top = ok3[0].score; for (const c of ok3) if (Math.cos(way(c) - lean) > .7 && c.score > top - slack && (c.safe.grade !== 'C' || moods.length)) c.lead = slack; ok3.sort((a, b) => b.score + (b.lead || 0) - a.score - (a.lead || 0));
  }
  take(ok3, 1) || picks.push(ok3[0]);
  if (!asked && !moods.length) { const top = Math.max(...ok3.map(c => c.score)), slack = .6 + 3 / (1 + (T.count || 0) / 4); for (const w of open.slice(1)) { if (picks.length > 2) break; take(ok3.filter(c => Math.cos(way(c) - w) > .8 && c.score > top - slack && c.safe.grade !== 'C' && c.off <= .08 && picks.every(p => Math.cos(way(p) - way(c)) < .8)), .6); } }
  const fl = picks[0].score - 2.2, fits = moods.filter(m => MOOD[m]).map(m => { const [f, w] = MOOD[m].f, g = Math.sign(w), v = ok3.map(c => c.feat[f] * g).sort((a, b) => b - a); return [f, g, v[Math.floor(v.length * .4)]]; });
  const good = ok3.filter(c => c.score > fl && fits.every(([f, g, lim]) => c.feat[f] * g >= lim));   // alternates honour the moods too
  const apart = list => list.filter(c => c.score > picks[0].score - 1.6 && picks.every(p => dist(ctr(p), ctr(c)) > D * .07));   // a different part of town, if it's nearly as good
  const other = list => asked ? [] : list.filter(c => c.score > Math.max(picks[0].score, ok3[0].score) - 3.2 && c.safe.grade !== 'C' && picks.every(p => Math.cos(way(p) - way(c)) < .6));   // a different direction altogether
  if (picks.length < 2) take(other(good), .4) || take(apart(good), .4) || take(good, .4) || take(good, .6) || take(ok3, .8);
  const wild = good.slice().sort((a, b) => (b.feat.fresh * 1.2 + b.pred.sd * 1.5 + b.score * .7) - (a.feat.fresh * 1.2 + a.pred.sd * 1.5 + a.score * .7));
  if (picks.length < 3) take(other(wild), .4) || take(apart(wild), .4) || take(wild, .4) || take(wild, .6) || take(ok3, .8);
  const routes = [], full = picks.map(c => { const d = this.describe(c.arcs, mem && mem.ridden); d.pred = predict(T, d.feat); d.cw = this.clockwise(c.arcs); const st = c.stop >= 0 && this.stops.find(s => s[4] === c.stop && s[0] === 'c'); if (st) d.stop = { name: st[1], lat: st[2], lon: st[3] }; d.edges = [...c.set]; return d; });
  if (!moods.length && asked) full.sort((a, b) => b.pred.raw - GR[b.safety.grade] - (a.pred.raw - GR[a.safety.grade]));
  full.forEach((d, i) => { d.role = i === 0 ? 'best' : i === full.length - 1 && full.length > 2 ? 'wild' : 'alt'; routes.push(d); });
  return { routes, ran, tried: cands.length, ms: Date.now() - t0 };
};
GP.hatedAt = function (n, aff) { for (let i = this.head[n]; i < this.head[n + 1]; i++) if (aff[this.adj[i] >> 1] <= -2) return true; return false; };
GP.clockwise = function (arcs) { let s = 0; const p = arcs.map(a => this.raw.nodes[this.from(a)]); for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += (q[1] - p[i][1]) * (q[0] + p[i][0]); } return s > 0; };
GP.quick = function (arcs, ridden) {              // cheap version of describe for ranking
  let L = 0, up = 0, tw = 0, turns = 0, prev = -1; const c = new Map();
  for (const a of arcs) { const e = a >> 1; L += this.len[e]; up += a & 1 ? this.dn[e] : this.up[e]; if (prev >= 0) { const x = Math.abs(((this.bi[a] - this.bo[prev] + 540) % 360) - 180); if (x > 45 && (this.nm[e] !== this.nm[prev >> 1] || this.deg[this.from(a)] > 3)) turns++; } prev = a; const n = c.get(e) || 0; if (n) tw += this.len[e] * (n === 1 ? 2 : 1) * (this.cls[e] ? 1 : .35); c.set(e, n + 1); }
  return { feat: this.features(arcs.map(a => a >> 1), L, up * .92, turns, this.lights(arcs), ridden), overlap: tw / L, tpm: turns / L * MI };
};
GP.reverse = function (arcs, cost) {
  const r = arcs.slice().reverse().map(a => a ^ 1); if (r.every(a => this.legal(a))) return r;
  // keep every legal stretch as is; only route around the one-way bits
  cost = cost || this.costs({ pref: { quiet: 1, water: 0, green: 0, path: .4, climb: 0 }, paved: true, seed: 0 });
  let out = []; for (let i = 0; i < r.length;) { if (this.legal(r[i])) { out.push(r[i++]); continue; } const s = out.length ? this.other(out[out.length - 1]) : this.from(r[0]); let j = i; while (j < r.length && !this.legal(r[j])) j++; let l = 0; while (j < r.length && l < 150) l += this.len[r[j++] >> 1]; const t = j < r.length ? this.from(r[j]) : this.other(r[r.length - 1]); const leg = this.path(s, t, cost, null, out.length ? out[out.length - 1] : -1); if (!leg) return null; out = out.concat(leg); i = j; }
  return this.trim(out, new Set());
};
/* a name a local would recognise: the landmark or town you ride out to + the road or path that makes it */
const KNOWN = /^(Orienta|Heathcote|Quaker Ridge|Wykagyl|City Island|Riverdale|Woodlawn|Old Greenwich|Cos Cob|Hartsdale|Valhalla|Byram|Glenville|Banksville|Throggs Neck|Fleetwood|Hawthorne|Thornwood|Chappaqua|Crestwood|Edgemont|Belle Haven|Fox Meadow|Springdale|Greenburgh|Katonah|Bedford Hills|Yorktown Heights|North Greenwich|North Stamford|South Norwalk|Purdys|Greens Farms)$/;
const DULL = /^(Long Ridge|Turn of River|Milton|Philipse Manor|Greenville|Mount Pleasant|Noroton Heights|Scarborough|Riverside)$/;
const LAND = { 'Playland Lake': 'Playland', 'Edith G. Read Wildlife Sanctuary': 'Playland', 'Rye Town Park': 'Rye Beach', 'Pelham Bay Park': 'Pelham Bay', 'Orchard Beach': 'Orchard Beach', 'Kensico Dam Plaza': 'Kensico Dam', 'Greenwich Point Park': 'Tod\u2019s Point', 'Rockefeller State Park Preserve': 'Rockefeller Preserve', 'Harbor Island Park': 'Harbor Island', 'Manor Park': 'Manor Park', 'Marshlands Conservancy': 'Marshlands', 'Five Islands Park': 'Five Islands', 'Saxon Woods Park': 'Saxon Woods', 'Kingsland Point Park': 'Sleepy Hollow', 'Van Cortlandt Park': 'Van Cortlandt Park', 'Byram Park': 'Byram', 'Silver Lake Preserve': 'Silver Lake', 'Tibbetts Brook Park': 'Tibbetts Brook', 'Binney Park': 'Old Greenwich', 'Hudson Park': 'Hudson Park', 'Cove Island Park': 'Cove Island', 'Cummings Park': 'Cummings Park' };
GP.title = function (d, towns, used) {
  const pts = decodeLine(d.line), o = pts[0], far = pts.reduce((b, p) => dist(o, p) > dist(o, b) ? p : b, o), R = dist(o, far), step = Math.max(1, Math.floor(pts.length / 400)), thin = pts.filter((_, i) => i % step === 0);
  const T = towns.filter(t => (t[0] <= 2 && !DULL.test(t[1])) || KNOWN.test(t[1]));
  const near = (p, max) => { let b = null, bd = max; for (const t of T) { const x = dist(p, [t[2], t[3]]) * (t[0] <= 2 ? 1 : 1.15); if (x < bd) { bd = x; b = t; } } return b && b[1]; };
  const here = near(o, 5000), places = [];
  for (const s of this.stops) { const n = LAND[s[1]]; if (!n) continue; const c = [s[2], s[3]], h = dist(o, c); if (h < R * .45) continue; const m = Math.min(...thin.map(p => dist(p, this.raw.nodes[s[4]]))); if (m < 260 && !places.some(p => p[0] === n)) places.push([n, h / R + .25]); }
  const tn = near(far, 4500); if (tn && tn !== here) places.push([tn, 1.1]);
  for (const f of [.33, .5, .67]) { const t = near(thin[Math.floor(thin.length * f)], 2500); if (t && t !== here && !places.some(p => p[0] === t)) places.push([t, .6]); }
  places.sort((a, b) => b[1] - a[1]);
  const by = new Map(); for (const a of d.arcs) { const e = a >> 1, n = this.names[this.nm[e]]; if (!n || this.risk[e] >= .75 || dist(o, this.pts[e][0]) < Math.min(700, R * .3)) continue; const b = by.get(n) || [0, 0]; b[0] += this.len[e]; b[1] += this.len[e] * (1 + this.wat[e] * 1.6 + this.grn[e] * .8 + (this.cls[e] === 0 ? 2 : 0)) * (this.cls[e] === 1 ? .7 : 1); by.set(n, b); }
  const short = n => n.replace(/\bAvenue\b/, 'Ave').replace(/\bRoad$/, 'Rd').replace(/\bStreet$/, 'St').replace(/\bDrive$/, 'Dr').replace(/\bLane$/, 'Ln').replace(/\bBoulevard$/, 'Blvd').replace(/\bParkway$/, 'Pkwy').replace(/^Mosholu-Pelham Greenway$/, 'the Pelham Greenway').replace(/^(Bronx River|South County|North County|Hutchinson River|City Island) /, 'the $1 ');
  const roads = [...by].sort((a, b) => b[1][1] - a[1][1]).filter((r, i) => !i || r[1][0] > 500).slice(0, 5).map(r => short(r[0])), out = [];
  for (const p of places.slice(0, 3)) for (const r of roads.slice(0, 3)) if (!r.includes(p[0])) out.push([`${p[0]} via ${r}`, places.indexOf(p) + roads.indexOf(r) * .9]);
  out.sort((a, b) => a[1] - b[1]); const list = [...out.map(x => x[0]), ...places.map(p => p[0] + ' loop'), ...roads.map(r => r.replace(/^the /, '') + ' loop'), 'Neighborhood loop'];
  const taken = used || new Set(), head = s => s.split(' via ')[0]; const pick = list.find(s => !taken.has(s) && ![...taken].some(u => head(u) === head(s))) || list.find(s => !taken.has(s)) || list[0]; if (used) used.add(pick); return pick;
};

const API = { Graph, decode, decodeLine, encodeLine, dist, lineLen, learn, predict, zs, FEATS, NORM, PRIOR, TAGS, MI, FT };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Engine = API;
})(typeof self !== 'undefined' ? self : globalThis);
