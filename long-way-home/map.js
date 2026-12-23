/* Long Way Home — the map. Everything is drawn on the phone from data/roads.json and
   data/map.json: no tile server, works offline. Needs Leaflet (L) and Engine.decodeLine.
   Look: a NOAA nautical chart that has discovered cycling. */
(function (root) {
'use strict';

const THEMES = {
  light: {
    paper: '#fbf5e2', land: '#f3e4b7', water: '#9fcae0', shoal: '#bfdde9', shoal2: '#d9ecf0', coast: '#5f91ab',
    green: '#ccdc9f', beach: '#fbf0cb', casing: '#d2b978', road: '#ffffff', tert: '#fffdf4', sec: '#fff0c4', prim: '#fbd58f', bigCase: '#bb9750',
    hwy: '#c8b596', hwyCase: '#a38f6d', path: '#0b8571', pathCase: '#fffdf2', grat: '#2f6b8a', rose: '#c4166c',
    ink: '#2b2618', ink2: '#6d6040', halo: '#f8eecd', street: '#54492c', waterInk: '#1f6283', waterHalo: '#b5d7e6', parkInk: '#4a6b1e',
    route: '#d3156f', gone: '#a59f93', routeInk: '#a20f58', routeCase: '#ffffff', other: '#5b5470', heat: '#c4166c', chip: '#fffdf6',
    puck: '#1264e0', love: '#1a8f4d', avoid: '#c23a1c', coffee: '#7a4a24', shield: '#fffdf6', shieldInk: '#6b5a38'
  },
  dark: {
    paper: '#0d1113', land: '#25261b', water: '#0b2733', shoal: '#113542', shoal2: '#17424f', coast: '#2c6472',
    green: '#2b3a22', beach: '#3b3826', casing: '#1a1b13', road: '#4a4937', tert: '#565440', sec: '#6b6547', prim: '#8a7643', bigCase: '#191a12',
    hwy: '#4f4738', hwyCase: '#1a1812', path: '#35c3a3', pathCase: '#1b2119', grat: '#6fb4c8', rose: '#ff5fa6',
    ink: '#f3ead0', ink2: '#b4a987', halo: '#1b1c14', street: '#d3c8a4', waterInk: '#84c3d6', waterHalo: '#0b2733', parkInk: '#a3c579',
    route: '#ff4f9d', gone: '#6d6c66', routeInk: '#ff8abd', routeCase: '#12120d', other: '#a9a2bd', heat: '#ff4f9d', chip: '#1d1e17',
    puck: '#4d9bff', love: '#4cc97e', avoid: '#ff7a55', coffee: '#d79a63', shield: '#38352a', shieldInk: '#d8ccaa'
  }
};
const FONT = 'Overpass, system-ui, sans-serif';
const BOX = { w: -73.987, s: 40.805, e: -73.205, n: 41.455 };          // extent of the drawn data
const Z0 = 17, W0 = 256 * 2 ** Z0, D2R = Math.PI / 180;
const wx = lon => (lon + 180) / 360 * W0, wy = lat => (1 - Math.asinh(Math.tan(lat * D2R)) / Math.PI) / 2 * W0;
const OX = Math.round(wx((BOX.w + BOX.e) / 2)), OY = Math.round(wy((BOX.s + BOX.n) / 2));   // local origin keeps Float32 exact
const FRAME = [wx(BOX.w) - OX, wy(BOX.n) - OY, wx(BOX.e) - OX, wy(BOX.s) - OY];
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const lerp = (z, stops) => { let i = 1; while (i < stops.length - 1 && z > stops[i][0]) i++; const [a, b] = [stops[i - 1], stops[i]], t = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0]))); return a[1] + (b[1] - a[1]) * t; };

/* ---------- geometry store: projected once, thinned once per zoom ---------- */
function project(pts) { const o = new Float32Array(pts.length * 2); for (let i = 0; i < pts.length; i++) { o[2 * i] = wx(pts[i][1]) - OX; o[2 * i + 1] = wy(pts[i][0]) - OY; } return o; }
const keepBuf = new Uint8Array(1 << 17), stack = [];
function thin(p, tol) {                                            // Douglas–Peucker on a flat xy array
  const n = p.length >> 1; if (n < 3) return p; if (n > keepBuf.length) return p;
  keepBuf.fill(0, 0, n); keepBuf[0] = keepBuf[n - 1] = 1; stack.length = 0; stack.push(0, n - 1); const t2 = tol * tol; let kept = 2;
  while (stack.length) {
    const b = stack.pop(), a = stack.pop(), ax = p[2 * a], ay = p[2 * a + 1], dx = p[2 * b] - ax, dy = p[2 * b + 1] - ay, L = dx * dx + dy * dy; let m = -1, md = t2;
    for (let i = a + 1; i < b; i++) { const ex = p[2 * i] - ax, ey = p[2 * i + 1] - ay; let d; if (L) { let t = (ex * dx + ey * dy) / L; t = t < 0 ? 0 : t > 1 ? 1 : t; const fx = ex - t * dx, fy = ey - t * dy; d = fx * fx + fy * fy; } else d = ex * ex + ey * ey; if (d > md) { md = d; m = i; } }
    if (m > 0) { keepBuf[m] = 1; kept++; stack.push(a, m, m, b); }
  }
  if (kept === n) return p; const o = new Float32Array(kept * 2); let j = 0; for (let i = 0; i < n; i++) if (keepBuf[i]) { o[j++] = p[2 * i]; o[j++] = p[2 * i + 1]; } return o;
}
function bbox(p) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { const x = p[i], y = p[i + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return [a, b, c, d]; }
const hits = (b, x0, y0, x1, y1) => b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0;
const lodOf = z => z >= 15 ? 15 : Math.max(10, z), tolOf = lod => lod >= 15 ? 0 : .4 * 2 ** (Z0 - lod);

function Geo(roads, map) {
  const E = roads.edges.length, dec = root.Engine.decodeLine;
  this.roads = roads; this.map = map; this.E = E;
  this.line = new Array(E); this.box = new Float32Array(E * 4);
  this.kind = new Uint8Array(E);                                   // 0 path 1 residential 2 minor 3 tertiary 4 secondary 5 primary 6 service 7 dirt path
  this.cs = 2048; this.nx = Math.ceil((FRAME[2] - FRAME[0]) / this.cs) + 1; this.cells = [];
  for (let e = 0; e < E; e++) {
    const r = roads.edges[e], p = this.line[e] = project(dec(r[10])), b = bbox(p); this.box.set(b, e * 4);
    this.kind[e] = r[3] === 0 ? (r[4] & 2 ? 7 : 0) : r[4] & 16 ? 6 : r[3];
    this.eachCell(b, c => (this.cells[c] || (this.cells[c] = [])).push(e));
  }
  this.stamp = new Int32Array(E); this.tick = 0; this.lods = {};
  const poly = list => list.map(rs => { const rings = rs.map(s => project(dec(s))); return { rings, box: bbox(rings[0]), lod: {} }; });
  this.water = poly(map.water); this.green = poly(map.green); this.beach = poly(map.beach);
  this.hwy = map.highways.map(h => { const p = project(dec(h[0])); return { p, name: h[1], box: bbox(p), lod: {} }; });
}
Geo.prototype.eachCell = function (b, fn) { const c = this.cs, x0 = Math.max(0, Math.floor((b[0] - FRAME[0]) / c)), x1 = Math.min(this.nx - 1, Math.floor((b[2] - FRAME[0]) / c)), y0 = Math.max(0, Math.floor((b[1] - FRAME[1]) / c)), y1 = Math.floor((b[3] - FRAME[1]) / c); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn(y * this.nx + x); };
Geo.prototype.lines = function (lod) { let l = this.lods[lod]; if (!l) { const t = tolOf(lod); l = this.lods[lod] = t ? this.line.map(p => thin(p, t)) : this.line; } return l; };
Geo.prototype.edgesIn = function (x0, y0, x1, y1) { const o = [], t = ++this.tick, s = this.stamp, B = this.box; this.eachCell([x0, y0, x1, y1], c => { const l = this.cells[c]; if (l) for (const e of l) if (s[e] !== t) { s[e] = t; const i = e * 4; if (B[i] <= x1 && B[i + 2] >= x0 && B[i + 1] <= y1 && B[i + 3] >= y0) o.push(e); } }); return o; };
Geo.prototype.ringsOf = function (P, lod) {                       // thinned rings, cut into short runs so shore strokes stay cheap
  let l = P.lod[lod]; if (l) return l; const t = tolOf(lod), min = 1.6 * 2 ** (Z0 - lod); l = { rings: [], runs: [] };
  P.rings.forEach((r, i) => { const b = i ? bbox(r) : P.box; if (Math.max(b[2] - b[0], b[3] - b[1]) < min) return; const q = t ? thin(r, t) : r; if (q.length < 8) return; l.rings.push(q);
    for (let s = 0; s < q.length - 2; s += 48) { const run = q.subarray(s, Math.min(q.length, s + 50)); l.runs.push({ run, box: bbox(run) }); } });
  return P.lod[lod] = l;
};
/* same-named blocks joined into long streets, for lettering */
Geo.prototype.streets = function () {
  if (this._st) return this._st; const R = this.roads, by = new Map(), out = [];
  for (let e = 0; e < this.E; e++) { const n = R.edges[e][6]; if (n) { const a = by.get(n); a ? a.push(e) : by.set(n, [e]); } }
  for (const [n, es] of by) {
    const at = new Map(), left = new Set(es); for (const e of es) for (const v of [R.edges[e][0], R.edges[e][1]]) { const a = at.get(v); a ? a.push(e) : at.set(v, [e]); }
    const dir = (e, v) => { const p = this.line[e], m = p.length, f = R.edges[e][0] === v; return f ? Math.atan2(p[3] - p[1], p[2] - p[0]) : Math.atan2(p[m - 3] - p[m - 1], p[m - 4] - p[m - 2]); };
    while (left.size) {
      const e0 = left.values().next().value; left.delete(e0); let pts = [...this.line[e0]], kind = this.kind[e0], ends = [R.edges[e0][0], R.edges[e0][1]];
      for (let side = 0; side < 2; side++) for (;;) {
        const v = ends[1], m = pts.length, a0 = Math.atan2(pts[m - 1] - pts[m - 3], pts[m - 2] - pts[m - 4]); let b = -1, bd = .9;
        for (const e of at.get(v)) if (left.has(e)) { const d = Math.abs(((dir(e, v) - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (d < bd) { bd = d; b = e; } }
        if (b < 0) { if (side === 0) { const r = []; for (let i = pts.length - 2; i >= 0; i -= 2) r.push(pts[i], pts[i + 1]); pts = r; ends = [ends[1], ends[0]]; } break; }
        left.delete(b); const p = this.line[b], fwd = R.edges[b][0] === v; if (fwd) for (let i = 2; i < p.length; i++) pts.push(p[i]); else for (let i = p.length - 4; i >= 0; i -= 2) pts.push(p[i], p[i + 1]);
        ends[1] = fwd ? R.edges[b][1] : R.edges[b][0]; kind = Math.max(kind === 7 ? 0 : kind, this.kind[b] === 7 ? 0 : this.kind[b]);
      }
      const p = Float32Array.from(pts); let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); out.push({ name: R.names[n], p, L, kind, box: bbox(p), rank: [3.2, 1, 1.5, 3, 4, 5, .5, 2.2][kind] });
    }
  }
  return this._st = out.sort((a, b) => b.rank - a.rank || b.L - a.L);
};

/* ---------- painting one tile ---------- */
const trace = (c, p) => { c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); };
const WIDE = {                                                      // px by zoom
  1: [[12, .7], [13, 1.4], [14, 2.8], [15, 5], [16, 8.5], [17, 15]], 2: [[12, .9], [13, 1.6], [14, 3.1], [15, 5.4], [16, 9], [17, 16]],
  3: [[11, .9], [12, 1.5], [13, 2.4], [14, 4.2], [15, 6.6], [16, 10.5], [17, 18]], 4: [[10, .8], [11, 1.4], [12, 2.1], [13, 3.2], [14, 5.2], [15, 7.8], [16, 12], [17, 20]],
  5: [[10, 1.1], [11, 1.8], [12, 2.7], [13, 3.9], [14, 6], [15, 8.8], [16, 13], [17, 21]], 6: [[14, 1.4], [15, 2.8], [16, 5], [17, 9]],
  0: [[10, 1.1], [11, 1.5], [12, 2], [13, 2.5], [14, 3.1], [15, 3.8], [16, 5], [17, 7]], h: [[10, 1.4], [11, 2.1], [12, 3], [13, 4.2], [14, 6.4], [15, 9.5], [16, 14], [17, 22]]
};
WIDE[7] = WIDE[0];
const FROM = { 0: 9, 7: 12, 1: 12, 2: 12, 3: 11, 4: 10, 5: 9, 6: 14 };
function paint(ctx, geo, C, z, px, py, size, dpr) {
  const s = 2 ** (z - Z0), k = s * dpr, lod = lodOf(z), u = 1 / s;                                    // u = one CSS px in world units
  const x0 = px * u - OX, y0 = py * u - OY, x1 = x0 + size * u, y1 = y0 + size * u;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = C.paper; ctx.fillRect(0, 0, size * dpr, size * dpr);
  if (x1 < FRAME[0] || x0 > FRAME[2] || y1 < FRAME[1] || y0 > FRAME[3]) return;
  ctx.setTransform(k, 0, 0, k, -x0 * k, -y0 * k); ctx.lineJoin = ctx.lineCap = 'round';
  ctx.save(); ctx.beginPath(); ctx.rect(FRAME[0], FRAME[1], FRAME[2] - FRAME[0], FRAME[3] - FRAME[1]); ctx.clip();
  ctx.fillStyle = C.land; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  const area = (list, col) => { ctx.beginPath(); for (const P of list) if (hits(P.box, x0, y0, x1, y1)) for (const r of geo.ringsOf(P, lod).rings) trace(ctx, r); ctx.fillStyle = col; ctx.fill('evenodd'); };
  area(geo.green, C.green); area(geo.beach, C.beach);
  // water, then paler bands hugging the shore, like depth tints on a chart
  const wet = geo.water.filter(P => hits(P.box, x0, y0, x1, y1));
  if (wet.length) {
    const m = 40 * u; ctx.save(); ctx.beginPath(); for (const P of wet) for (const r of geo.ringsOf(P, lod).rings) trace(ctx, r); ctx.fillStyle = C.water; ctx.fill('evenodd');
    const runs = []; for (const P of wet) for (const r of geo.ringsOf(P, lod).runs) if (hits(r.box, x0 - m, y0 - m, x1 + m, y1 + m)) runs.push(r.run);
    if (runs.length) {
      ctx.save(); ctx.clip('evenodd'); ctx.beginPath(); for (const r of runs) trace(ctx, r);
      const w = lerp(z, [[10, 7], [12, 13], [14, 26], [17, 60]]); ctx.strokeStyle = C.shoal; ctx.lineWidth = w * u; ctx.stroke(); ctx.strokeStyle = C.shoal2; ctx.lineWidth = w * .42 * u; ctx.stroke(); ctx.restore();
      ctx.beginPath(); for (const r of runs) trace(ctx, r); ctx.strokeStyle = C.coast; ctx.lineWidth = lerp(z, [[10, .5], [13, .8], [17, 1.4]]) * u; ctx.stroke();
    }
    ctx.restore();
  }
  // graticule: a hairline every 5 minutes (1 minute close in)
  const gm = z >= 14 ? 1 : 5; ctx.beginPath(); for (let i = Math.ceil(BOX.w * 60 / gm); i <= BOX.e * 60 / gm; i++) { const x = wx(i * gm / 60) - OX; ctx.moveTo(x, y0); ctx.lineTo(x, y1); } for (let i = Math.ceil(BOX.s * 60 / gm); i <= BOX.n * 60 / gm; i++) { const y = wy(i * gm / 60) - OY; ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
  ctx.globalAlpha = .16; ctx.strokeStyle = C.grat; ctx.lineWidth = .8 * u; ctx.stroke(); ctx.globalAlpha = 1;
  rose(ctx, C, u, z, x0, y0, x1, y1);
  // roads: casings first, quiet to busy, then fills
  const B = [[], [], [], [], [], [], [], []], ln = geo.lines(lod), pad = 14 * u; for (const e of geo.edgesIn(x0 - pad, y0 - pad, x1 + pad, y1 + pad)) { const q = geo.kind[e]; if (z >= FROM[q]) B[q].push(ln[e]); }
  const path = l => { ctx.beginPath(); for (const p of l) trace(ctx, p); }, w = q => lerp(z, WIDE[q]);
  const H = geo.hwy.filter(h => hits(h.box, x0 - pad, y0 - pad, x1 + pad, y1 + pad)).map(h => h.lod[lod] || (h.lod[lod] = tolOf(lod) ? thin(h.p, tolOf(lod)) : h.p));
  const cas = lerp(z, [[13, 0], [14, .7], [15, 1.1], [17, 1.5]]);
  const pass = (q, col, extra) => { if (!B[q].length) return; path(B[q]); ctx.strokeStyle = col; ctx.lineWidth = (w(q) + 2 * extra) * u; ctx.stroke(); };
  if (cas > .1) for (const q of [6, 1, 2]) pass(q, C.casing, cas);
  for (const q of [6, 1, 2]) { ctx.globalAlpha = z < 13 ? .72 : 1; pass(q, C.road, 0); } ctx.globalAlpha = 1;
  if (H.length) { path(H); ctx.strokeStyle = C.hwyCase; ctx.lineWidth = (w('h') + 1.6) * u; ctx.stroke(); ctx.strokeStyle = C.hwy; ctx.lineWidth = w('h') * u; ctx.stroke(); }
  const bc = lerp(z, [[10, .35], [12, .6], [14, 1], [17, 1.6]]); for (const q of [3, 4, 5]) pass(q, q === 3 ? C.casing : C.bigCase, bc);
  pass(3, C.tert, 0); pass(4, C.sec, 0); pass(5, C.prim, 0);
  if (z >= 14) { ctx.globalAlpha = 1; pass(1, C.road, 0); pass(2, C.road, 0); pass(3, C.tert, 0); pass(4, C.sec, 0); pass(5, C.prim, 0); }           // open up the junctions
  // car-free paths always read last and strongest
  if (z >= 11) { pass(7, C.pathCase, 1.2); pass(0, C.pathCase, 1.3); }
  pass(0, C.path, 0); if (B[7].length) { ctx.setLineDash([w(0) * 2.2 * u, w(0) * 1.7 * u]); ctx.lineCap = 'butt'; path(B[7]); ctx.strokeStyle = C.path; ctx.lineWidth = w(0) * .85 * u; ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'round'; }
  ctx.restore(); neatline(ctx, C, u);
}
/* the black-and-white minute scale round the edge of a chart */
function neatline(ctx, C, u) {
  const [a, b, c, d] = FRAME, w = 5 * u; ctx.lineCap = 'butt'; ctx.strokeStyle = C.ink; ctx.lineWidth = 1 * u; ctx.strokeRect(a, b, c - a, d - b); ctx.strokeRect(a - w, b - w, c - a + 2 * w, d - b + 2 * w);
  ctx.beginPath(); for (let i = Math.ceil(BOX.w * 60); i < BOX.e * 60; i += 1) if (i & 1) for (const y of [b - w / 2, d + w / 2]) { ctx.moveTo(wx(i / 60) - OX, y); ctx.lineTo(Math.min(c, wx((i + 1) / 60) - OX), y); }
  for (let i = Math.ceil(BOX.s * 60); i < BOX.n * 60; i += 1) if (i & 1) for (const x of [a - w / 2, c + w / 2]) { ctx.moveTo(x, wy(i / 60) - OY); ctx.lineTo(x, Math.max(b, wy((i + 1) / 60) - OY)); }
  ctx.lineWidth = w; ctx.stroke(); ctx.lineCap = 'round';
}
/* compass rose, out in the Sound; true north */
const ROSE = [wx(-73.652) - OX, wy(40.9365) - OY, 1350];
function rose(ctx, C, u, z, x0, y0, x1, y1) {
  const [x, y, R] = ROSE; if (z > 15 || x + R < x0 || x - R > x1 || y + R < y0 || y - R > y1) return;
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = .5; ctx.strokeStyle = ctx.fillStyle = C.rose; ctx.lineWidth = Math.max(8, .7 * u); ctx.lineCap = 'butt';
  for (const r of [.86, .62]) { ctx.beginPath(); ctx.arc(0, 0, R * r, 0, 7); ctx.stroke(); }
  ctx.beginPath(); for (let i = 0; i < 360; i += z < 12 ? 30 : z < 13 ? 10 : 5) { const l = i % 30 ? .81 : .75, t = i * D2R; ctx.moveTo(Math.sin(t) * R * .86, -Math.cos(t) * R * .86); ctx.lineTo(Math.sin(t) * R * l, -Math.cos(t) * R * l); } ctx.stroke();
  for (let i = 0; i < 8; i++) { const l = i % 2 ? .34 : .58, t = i * 45 * D2R, a = R * l, b = R * .1; ctx.save(); ctx.rotate(t); ctx.beginPath(); ctx.moveTo(0, -a); ctx.lineTo(b, -b); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.moveTo(0, -a); ctx.lineTo(-b, -b); ctx.lineTo(0, 0); ctx.closePath(); ctx.stroke(); ctx.restore(); }
  ctx.beginPath(); ctx.moveTo(0, -R * 1.08); ctx.lineTo(R * .07, -R * .88); ctx.lineTo(-R * .07, -R * .88); ctx.closePath(); ctx.fill(); ctx.restore();
}

/* ---------- base layer ---------- */
const Base = L.GridLayer.extend({
  options: { tileSize: 512, updateWhenZooming: false, updateWhenIdle: false, keepBuffer: 1, minZoom: 9, maxZoom: 17, pane: 'tilePane' },
  initialize(geo, C) { L.setOptions(this, {}); this.geo = geo; this.C = C; this.q = []; this.times = []; },
  createTile(co, done) {
    const c = document.createElement('canvas'), dpr = Math.min(2, root.devicePixelRatio || 1), s = this.options.tileSize; c.width = c.height = s * dpr;
    this.q.push({ c, co, dpr, done }); this.kick(); return c;
  },
  kick() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; const t0 = performance.now(); while (this.q.length && performance.now() - t0 < 14) this.one(this.q.shift()); if (this.q.length) this.kick(); }); },
  one(j) { const key = this._tileCoordsToKey(j.co); if (!this._tiles[key] || this._tiles[key].el !== j.c) return; const t = performance.now(), s = this.options.tileSize; paint(j.c.getContext('2d', { alpha: false }), this.geo, this.C, j.co.z, j.co.x * s, j.co.y * s, s, j.dpr); this.times.push([j.co.z, performance.now() - t]); if (this.times.length > 200) this.times.shift(); j.done(null, j.c); },
  repaint(C) { this.C = C; for (const k in this._tiles) { const t = this._tiles[k]; if (t.el.width) this.q.push({ c: t.el, co: t.coords, dpr: t.el.width / this.options.tileSize, done() {} }); } this.kick(); }
});

/* ---------- a canvas that covers the view, redrawn at rest, scaled along while zooming ---------- */
const Ink = L.Layer.extend({
  initialize(draw, pane) { this.draw = draw; L.setOptions(this, { pane }); },
  onAdd(m) { this.c = L.DomUtil.create('canvas', 'mv-ink', this.getPane()); this.update(); },
  onRemove() { this.c.remove(); },
  getEvents() { return { moveend: this.update, zoom: this.slide, zoomanim: this.anim, resize: this.update }; },
  anim(e) { this.put(e.center, e.zoom); }, slide() { this.put(this._map.getCenter(), this._map.getZoom()); },
  put(c, z) { if (!this.org) return; const m = this._map, k = m.getZoomScale(z, this.z), p = m.project(this.org, z).subtract(m._getNewPixelOrigin(c, z)); L.DomUtil.setTransform(this.c, p, k); },
  update() {
    const m = this._map; if (!m || !this.c) return; const s = m.getSize(), pad = Math.round(Math.min(s.x, s.y) * .22), w = s.x + 2 * pad, h = s.y + 2 * pad, dpr = Math.min(3, root.devicePixelRatio || 1);
    if (this.c.width !== Math.round(w * dpr) || this.c.height !== Math.round(h * dpr)) { this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr); this.c.style.width = w + 'px'; this.c.style.height = h + 'px'; }
    const tl = m.containerPointToLayerPoint([-pad, -pad]); this.org = m.layerPointToLatLng(tl); this.z = m.getZoom(); L.DomUtil.setTransform(this.c, tl, 1);
    const x = this.c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, this.c.width, this.c.height); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = m.project(this.org, this.z), k = 2 ** (this.z - Z0); this.draw(x, { z: this.z, k, w, h, pad, X: X => (X + OX) * k - g.x, Y: Y => (Y + OY) * k - g.y, x0: g.x / k - OX, y0: g.y / k - OY, x1: (g.x + w) / k - OX, y1: (g.y + h) / k - OY });
  }
});

/* ---------- lettering ---------- */
const HOMETOWNS = ['Larchmont', 'Rye', 'Mamaroneck', 'Scarsdale', 'Greenwich', 'Port Chester', 'Bronxville', 'Harrison', 'Tarrytown', 'Armonk', 'Purchase', 'Pelham', 'City Island', 'Valhalla'];
const BIGWATER = { 'Long Island Sound': 1, 'Tappan Zee': 1, 'Kensico Reservoir / Rye Lake': 1 };
const HAND = [['Long Island Sound', 40.9680, -73.585, 9000], ['Long Island Sound', 40.8905, -73.732, 5200], ['Hudson River', 40.990, -73.8935, 4000], ['Hempstead Harbor', 40.8505, -73.6655, 1600], ['Execution Rocks', 40.8782, -73.7378, 500]];
const SHIELD = { 'New England Thruway': '95', 'Connecticut Turnpike': '95', 'Governor John Davis Lodge Turnpike': '95', 'Cross Westchester Expressway': '287', 'New York State Thruway': '87', 'Major Deegan Expressway': '87', 'Interstate 684': '684' };
const Boxes = function () { const g = new Map(), S = 64; const ea = (b, f) => { for (let y = Math.floor(b[1] / S); y <= Math.floor(b[3] / S); y++) for (let x = Math.floor(b[0] / S); x <= Math.floor(b[2] / S); x++) if (f(y * 9973 + x)) return true; return false; };
  return { free: b => !ea(b, k => (g.get(k) || []).some(o => o[0] < b[2] && o[2] > b[0] && o[1] < b[3] && o[3] > b[1])), add: b => { ea(b, k => { const a = g.get(k); a ? a.push(b) : g.set(k, [b]); return false; }); } }; };
const widths = new Map();
function measure(x, font, t) { const k = font + '|' + t; let w = widths.get(k); if (w === undefined) { x.font = font; w = x.measureText(t).width; if (widths.size > 6000) widths.clear(); widths.set(k, w); } return w; }

function letters(view) {
  const { geo } = view, water = [...HAND.map(h => [...h, 1]), ...geo.map.waters.filter(w => !['The Lagoon', 'Long Island Sound', 'Hudson River', 'Hempstead Harbor'].includes(w[0])).map(w => [w[0].replace('Kensico Reservoir / Rye Lake', 'Kensico Reservoir'), w[1], w[2], w[3] || 0, 0])].map(w => ({ n: w[0], x: wx(w[2]) - OX, y: wy(w[1]) - OY, s: w[3], big: w[4] || w[0] === 'Kensico Reservoir' || w[0] === 'Tappan Zee' }));
  const towns = geo.map.towns.map(t => ({ r: t[0], n: t[1], x: wx(t[3]) - OX, y: wy(t[2]) - OY, p: (HOMETOWNS.indexOf(t[1]) + 1 || 50) + t[0] * 100 - (HOMETOWNS.includes(t[1]) ? 200 : 0) })).sort((a, b) => a.p - b.p);
  const parks = geo.map.parks.filter(p => !/\bClub\b/.test(p[0])).map(p => ({ n: p[0], x: wx(p[2]) - OX, y: wy(p[1]) - OY }));
  return (ctx, v) => {
    const C = view.C, z = v.z, B = Boxes(), t0 = performance.now(); ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.textAlign = 'center';
    const seen = (X, Y, m = 60) => X > -m && Y > -20 && X < v.w + m && Y < v.h + 20;
    // keep lettering off the routes
    for (const p of view.lanes || []) { let lx = 1e9, ly = 1e9; for (let i = 0; i < p.length; i += 2) { const X = v.X(p[i]), Y = v.Y(p[i + 1]); if (seen(X, Y) && Math.hypot(X - lx, Y - ly) > 9) { B.add([X - 5, Y - 5, X + 5, Y + 5]); lx = X; ly = Y; } } }
    for (const q of [view.state && view.state.home, view.state && view.state.start]) if (q) { const X = v.X(wx(q.lon) - OX), Y = v.Y(wy(q.lat) - OY); B.add([X - 17, Y - 20, X + 17, Y + 17]); }
    for (const q of view.stopsShown || []) { const X = v.X(q.x), Y = v.Y(q.y), a = z < 12.8 ? 6 : 15; if (seen(X, Y)) B.add([X - a, Y - a, X + a, Y + a]); }
    const wrap = (font, t, max) => { const W = t.split(' '), o = ['']; for (const w of W) { const l = o[o.length - 1]; if (l && measure(ctx, font, l + ' ' + w) > max) o.push(w); else o[o.length - 1] = l ? l + ' ' + w : w; } return o; };
    const point = (t, X, Y, size, font, col, halo, max, o = {}) => {
      const rows = wrap(font, t, max), lh = size * 1.12, w = Math.max(...rows.map(r => measure(ctx, font, r) + (o.sp || 0) * r.length)), h = lh * rows.length;
      for (const dy of o.fix ? [0] : [0, h / 2 + 11, -h / 2 - 11, h * 1.6, -h * 1.6]) {
        const b = [X - w / 2 - 5, Y + dy - h / 2 - 3, X + w / 2 + 5, Y + dy + h / 2 + 3]; if (!B.free(b)) continue; B.add(b);
        ctx.font = font; if ('letterSpacing' in ctx) ctx.letterSpacing = (o.sp || 0) + 'px'; ctx.globalAlpha = o.a || 1;
        rows.forEach((r, i) => { const yy = Y + dy - h / 2 + lh * i + size * .87; if (halo) { ctx.strokeStyle = halo; ctx.lineWidth = o.hw || 3.4; ctx.strokeText(r, X, yy); } ctx.fillStyle = col; ctx.fillText(r, X, yy); });
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'; ctx.globalAlpha = 1; return true;
      } return false;
    };
    for (const w of water) if (w.big) { const X = v.X(w.x), Y = v.Y(w.y), px = w.s * v.k * .0 + (w.n === 'Long Island Sound' ? lerp(z, [[10, 13], [12, 19], [14, 26]]) : lerp(z, [[10, 11], [13, 15], [15, 18]])); if (w.n === 'Long Island Sound' && w.s < 6000 && z < 12.4 || (w.n === 'Execution Rocks' && z < 13) || (w.n === 'Hempstead Harbor' && z < 11.6) || (w.n === 'Kensico Reservoir' && z < 11.5) || (w.n === 'Hudson River' && z < 11)) continue; if (seen(X, Y, 200)) point(w.n, X, Y, px, `italic 500 ${px}px ${FONT}`, C.waterInk, null, w.n === 'Long Island Sound' ? 999 : 90, { fix: 1, sp: w.n === 'Long Island Sound' ? px * .16 : .4 }); }
    { const X = v.X(wx(-73.60) - OX), Y = v.Y(wy(40.853) - OY); if (z < 13 && seen(X, Y, 200)) { const s = lerp(z, [[10, 12], [12, 20]]); point('Long Island', X, Y, s, `600 ${s}px ${FONT}`, C.ink2, C.halo, 999, { sp: s * .22, a: .75, fix: 1 }); } }
    for (const t of towns) {
      if (t.r === 4 ? z < 13.4 : t.r === 3 ? z < 12 : t.r === 2 && t.p > 100 ? z < 11.3 : t.r > 1 && z < 10) continue; if (z > 15.6 && t.r < 4) continue;
      const X = v.X(t.x), Y = v.Y(t.y); if (!seen(X, Y)) continue; const home = t.p < 100, s = t.r === 1 ? lerp(z, [[10, 12.5], [12, 16], [15, 22]]) : t.r === 4 ? lerp(z, [[13, 11.5], [16, 14]]) : home || t.r === 2 ? lerp(z, [[10, 11.5], [12, 14], [15, 20]]) : lerp(z, [[12, 12], [15, 15]]);
      point(t.n, X, Y, s, `${t.r === 4 ? 600 : t.r === 1 ? 800 : 700} ${s}px ${FONT}`, t.r === 4 ? C.ink2 : C.ink, C.halo, s * 8.5, { hw: 4 });
    }
    if (z >= 10.8) for (const h of view.shields()) { const X = v.X(h.x), Y = v.Y(h.y); if (!seen(X, Y)) continue; const w = h.n.length * 6.2 + 9, b = [X - w / 2 - 26, Y - 34, X + w / 2 + 26, Y + 34], c = [X - w / 2 - 2, Y - 10, X + w / 2 + 2, Y + 10]; if (!B.free(c) || !B.free(b)) continue; B.add(c); ctx.fillStyle = C.shield; ctx.strokeStyle = C.hwyCase; ctx.lineWidth = 1.2; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(X - w / 2, Y - 7.5, w, 15, 4); else ctx.rect(X - w / 2, Y - 7.5, w, 15); ctx.fill(); ctx.stroke(); ctx.font = `700 10.5px ${FONT}`; ctx.fillStyle = C.shieldInk; ctx.fillText(h.n, X, Y + 4); }
    for (const w of water) if (!w.big) { const px = w.s * v.k * .59 * 1.3; if (w.s ? px < 46 : z < 13.2) continue; const X = v.X(w.x), Y = v.Y(w.y); if (seen(X, Y)) { const s = lerp(z, [[11, 11], [14, 12.5], [16, 14.5]]); point(w.n, X, Y, s, `italic 500 ${s}px ${FONT}`, C.waterInk, C.waterHalo, 84, { fix: 1, hw: 2.6 }); } }
    if (z >= 13.3) for (const p of parks) { const X = v.X(p.x), Y = v.Y(p.y); if (seen(X, Y)) point(p.n, X, Y, 12, `600 12px ${FONT}`, C.parkInk, C.halo, 92, { fix: !(view.stopsShown || []).length, hw: 3 }); }
    // street names, bent along the road
    if (z >= 12.6) {
      let n = 0; const max = 130, min = z >= 15.4 ? 0 : z >= 14.4 ? 1 : z >= 13.4 ? 3 : 3.2, laid = new Map();
      for (const st of geo.streets()) {
        if (n >= max) break; if (st.rank < min) break; if (!hits(st.box, v.x0, v.y0, v.x1, v.y1)) continue;
        const path = st.kind === 0 || st.kind === 7, s = st.rank > 3.5 ? lerp(z, [[13, 11], [16, 13.5]]) : lerp(z, [[14, 10.8], [17, 13.5]]), font = `${path ? 'italic 700' : st.rank > 3.5 ? 700 : 600} ${s}px ${FONT}`, w = measure(ctx, font, st.name) + 2; if (st.L * v.k < w * 1.15) continue;
        n += along(ctx, v, B, st, w, s, font, path ? C.path : C.street, C.halo, laid);
      }
    }
    view.inkMs = performance.now() - t0;
  };
}
/* lay a name along a street wherever a straight-enough, empty stretch shows */
function along(ctx, v, B, st, w, size, font, col, halo, laid) {
  const p = st.p, m = p.length >> 1, X = [], Y = [], D = [0]; for (let i = 0; i < m; i++) { X.push(v.X(p[2 * i])); Y.push(v.Y(p[2 * i + 1])); if (i) D.push(D[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1])); }
  const T = D[m - 1], gap = 420; let done = 0, i = 0; const at = d => { while (i < m - 2 && D[i + 1] < d) i++; while (i > 0 && D[i] > d) i--; const t = (d - D[i]) / (D[i + 1] - D[i] || 1); return [X[i] + (X[i + 1] - X[i]) * t, Y[i] + (Y[i + 1] - Y[i]) * t, Math.atan2(Y[i + 1] - Y[i], X[i + 1] - X[i])]; };
  const first = T < w * 2.4 ? (T - w) / 2 : Math.min((T - w) / 2, 60 + (st.L % 90)), prior = laid.get(st.name) || [];
  for (let s = first; s + w <= T && done < 3;) {
    const mid = at(s + w / 2); if (mid[0] < 0 || mid[1] < 0 || mid[0] > v.w || mid[1] > v.h || prior.some(q => Math.hypot(q[0] - mid[0], q[1] - mid[1]) < 230)) { s += 40; continue; }
    const a = at(s), b = at(s + w), base = Math.atan2(b[1] - a[1], b[0] - a[0]), chord = Math.hypot(b[0] - a[0], b[1] - a[1]); let bend = 0; const N = Math.max(3, Math.round(w / 9)), box = [];
    for (let k = 0; k <= N; k++) { const q = at(s + w * k / N), d = Math.abs(((q[2] - base + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); bend = Math.max(bend, d); box.push([q[0] - size * .62, q[1] - size * .62, q[0] + size * .62, q[1] + size * .62]); }
    if (bend > .62 || chord < w * .93 || !box.every(B.free)) { s += 26; continue; } box.forEach(B.add); prior.push(mid); laid.set(st.name, prior);
    const flip = Math.abs(base) > Math.PI / 2; ctx.font = font; ctx.lineWidth = 3; ctx.strokeStyle = halo; ctx.fillStyle = col;
    if (bend < .09) { ctx.save(); ctx.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); ctx.rotate(flip ? base + Math.PI : base); ctx.strokeText(st.name, 0, size * .35); ctx.fillText(st.name, 0, size * .35); ctx.restore(); }
    else { const ch = [...st.name], g = []; let o = 1; for (const c of ch) { const cw = measure(ctx, font, c), q = at(flip ? s + w - o - cw / 2 : s + o + cw / 2); g.push([c, q[0], q[1], flip ? q[2] + Math.PI : q[2]]); o += cw; }
      for (const pass of [0, 1]) for (const [c, x, y, r] of g) { ctx.save(); ctx.translate(x, y); ctx.rotate(r); pass ? ctx.fillText(c, 0, size * .35) : ctx.strokeText(c, 0, size * .35); ctx.restore(); } }
    done++; s += w + gap;
  }
  return done;
}

/* ---------- icons ---------- */
const ICON = {
  c: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h10v4.5A3.5 3.5 0 0 1 10.500 16h-3A3.500 3.500 0 0 1 4 12.500zM14 9.200h1.200a2 2 0 0 1 0 4H14M7.200 5.400V3.600M10.800 5.400V3.600"/></svg>',
  p: '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M10 1.800 15.200 9h-2.400l3.400 5H11v4H9v-4H3.800l3.400-5H4.800z"/></svg>',
  b: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2.500 7.500c2.500-2.300 5 2.300 7.500 0s5 2.300 7.500 0M2.500 12.800c2.500-2.300 5 2.300 7.500 0s5 2.300 7.500 0"/></svg>'
};
const disc = (C, inner) => `<svg width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="15" fill="${C.ink}" stroke="${C.chip}" stroke-width="2.500"/>${inner}</svg>`;

/* ---------- the view ---------- */
class MapView {
  constructor(el, o) {
    this.el = el; this.fns = {}; this.theme = o.theme || 'light'; this.pad = { top: 0, right: 0, bottom: 0, left: 0 }; el.classList.add('mv'); this.vars();
    this.geo = new Geo(o.roads, o.map); this.sel = null; this.track = []; this.routes = [];
    const bounds = L.latLngBounds([BOX.s, BOX.w], [BOX.n, BOX.e]), touch = root.matchMedia && matchMedia('(pointer:coarse)').matches;
    const m = this.map = L.map(el, { zoomControl: false, attributionControl: false, minZoom: 9, maxZoom: 17, zoomSnap: 0, zoomDelta: 1, wheelPxPerZoomLevel: 110, wheelDebounceTime: 20, maxBounds: bounds.pad(.12), maxBoundsViscosity: .8, bounceAtZoomLimits: false, tapHold: true, center: [40.945, -73.74], zoom: 12.6, zoomAnimationThreshold: 6 });
    const pane = (n, z, ev) => { const p = m.createPane(n); p.style.zIndex = z; if (!ev) p.style.pointerEvents = 'none'; };
    pane('names', 350); pane('heat', 380); pane('marksP', 390); pane('routes', 400, 1); pane('chev', 420); pane('live', 430); pane('ring', 440); pane('puck', 690);
    this.svg = L.svg({ pane: 'routes', padding: .6 }); this.liveR = L.svg({ pane: 'live', padding: .6 }); this.marksR = L.canvas({ pane: 'marksP', padding: .4 }); this.heatR = L.canvas({ pane: 'heat', padding: .4 }); this.ringR = L.svg({ pane: 'ring', padding: .6 });
    this.base = new Base(this.geo, this.C).addTo(m); this.names = new Ink(letters(this), 'names').addTo(m); this.chev = new Ink((x, v) => this.arrows(x, v), 'chev').addTo(m);
    L.control.attribution({ prefix: false, position: 'bottomright' }).addAttribution('\u00a9 OpenStreetMap contributors, Overture Maps').addTo(m);
    if (o.zoomControl !== undefined ? o.zoomControl : !touch) L.control.zoom({ position: o.zoomPosition || 'bottomright' }).addTo(m);
    m.on('click', e => this.fire('tap', { lat: e.latlng.lat, lon: e.latlng.lng })); m.on('contextmenu', e => { if (e.originalEvent && e.originalEvent.preventDefault) e.originalEvent.preventDefault(); this.fire('longpress', { lat: e.latlng.lat, lon: e.latlng.lng }); });
    m.on('dragstart', () => { if (this.following) { this.following = false; this.fire('followoff'); } }); m.on('moveend', () => { const c = m.getCenter(); this.fire('move', { lat: c.lat, lon: c.lng, zoom: m.getZoom() }); });
    m.on('zoomend', () => { this.leash(m.getZoom()); this.zclass(); this.sift(); }); this.zclass(); this.floor(); m.on('resize', () => this.floor());
    if (document.fonts && document.fonts.load) Promise.all(['600 12px Overpass', 'italic 500 12px Overpass'].map(f => document.fonts.load(f))).then(() => { widths.clear(); this.names.update(); }).catch(() => {});
    if (root.ResizeObserver) { this.ro = new ResizeObserver(() => m.invalidateSize({ pan: false })); this.ro.observe(el); }
    // build street lettering when nobody's waiting
    (root.requestIdleCallback || (f => setTimeout(f, 400)))(() => { this.geo.streets(); });
  }
  get C() { return THEMES[this.theme]; }
  vars() { for (const k in this.C) this.el.style.setProperty('--m-' + k, this.C[k]); }
  floor() { const s = this.map.getSize(); if (!s.x) return; const wide = this.map.getBoundsZoom([[BOX.s, BOX.w], [BOX.n, BOX.e]], false); this.map.setMinZoom(Math.max(9, Math.min(12, wide - .25))); }
  zclass() { this.el.classList.toggle('z-far', this.map.getZoom() < 12.8); }
  on(n, f) { (this.fns[n] = this.fns[n] || []).push(f); return this; }
  off(n, f) { this.fns[n] = (this.fns[n] || []).filter(g => g !== f); return this; }
  fire(n, a) { for (const f of this.fns[n] || []) f(a); }
  invalidate() { this.map.invalidateSize({ pan: false }); return this; }
  setTheme(t) { if (t === this.theme || !THEMES[t]) return this; this.theme = t; this.vars(); this.base.repaint(this.C); this.names.update(); this.redraw(); return this; }
  redraw() { const s = this.state || {}; if (this.routes.length) this.showRoutes(this.routes); if (s.heat) this.showHeat(s.heat); if (s.ride) this.showRide(s.ride); if (this.track.length) this.showTrack(this.track.slice()); if (s.marks) this.setMarks(s.marks); if (s.draft) this.showDraft(...s.draft); if (s.high) this.highlight(s.high); if (s.home) this.setHome(s.home); if (s.start) this.setStart(s.start); if (s.pin) this.setPin(s.pin); if (this.ring) this.ring.setStyle({ color: this.C.puck, fillColor: this.C.puck }); if (this.pos) { const p = this.pos; this.puckHTML(); this.setPosition(p); } this.chev.update(); }
  save(k, v) { (this.state = this.state || {})[k] = v; }
  setPadding(p) { this.pad = { ...this.pad, ...p }; for (const k of ['top', 'right', 'bottom', 'left']) this.el.style.setProperty('--mv-' + k[0], this.pad[k] + 'px'); this.leash(this.map.getZoom()); return this; }
  /* visible-area helpers */
  shift() { return L.point((this.pad.left - this.pad.right) / 2, (this.pad.top - this.pad.bottom) / 2); }
  aim(ll, z) { const m = this.map; return m.unproject(m.project(ll, z).subtract(this.shift()), z); }
  /* the chart may slide under the panel, so its edges stay reachable in the part you can see */
  leash(z) { const m = this.map, b = L.latLngBounds([[BOX.s, BOX.w], [BOX.n, BOX.e]]).pad(.12), P = this.pad, sw = m.project(b.getSouthWest(), z), ne = m.project(b.getNorthEast(), z); m.options.maxBounds = L.latLngBounds(m.unproject(sw.add([-P.left, P.bottom]), z), m.unproject(ne.add([P.right, -P.top]), z)); }
  center(p, z) { z = Math.max(this.map.getMinZoom(), Math.min(17, z === undefined ? this.map.getZoom() : z)); this.leash(z); this.map.setView(this.aim([p.lat, p.lon], z), z, { animate: this.motion(), duration: .5 }); return this; }
  motion() { return !(root.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches); }
  fit(b, o = {}) {
    b = typeof b === 'string' ? L.latLngBounds(root.Engine.decodeLine(b)) : L.latLngBounds(b); if (!b.isValid()) return this; const e = 28, s = this.map.getSize(), P = this.pad, tight = Math.min(s.x - P.left - P.right, s.y - P.top - P.bottom) < 90; if (!s.x || tight) return this.center({ lat: b.getCenter().lat, lon: b.getCenter().lng }, 13);
    this.leash(Math.max(this.map.getMinZoom(), Math.min(o.maxZoom || 15.5, this.map.getBoundsZoom(b, false, L.point(P.left + P.right + 2 * e, P.top + P.bottom + 2 * e)))));
    this.map.fitBounds(b, { paddingTopLeft: [P.left + e, P.top + e], paddingBottomRight: [P.right + e, P.bottom + e + (this.sel ? 14 : 0)], maxZoom: o.maxZoom || 15.5, animate: o.animate === false ? false : this.motion(), duration: .6 }); return this;
  }
  mark(k, p, html, size, o = {}) {
    if (this[k]) { this[k].remove(); this[k] = null; } if (!p) return null; const label = o.label || '';
    this[k] = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'mk ' + (o.cls || ''), html, iconSize: [size, size], iconAnchor: o.anchor || [size / 2, size / 2] }), interactive: !!o.tap, keyboard: !!o.tap, title: label, alt: label, zIndexOffset: o.z || 0, pane: o.pane || 'markerPane' }).addTo(this.map); const el = this[k].getElement(); if (o.tap) { el.setAttribute('aria-label', label); this[k].on('click', o.tap); } else if (label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); } else el.setAttribute('aria-hidden', 'true'); return this[k];
  }
  setHome(p) { this.save('home', p); this.mark('mHome', p, disc(this.C, `<path d="M9.500 17.500 17 10.500l7.500 7M12 16.200V23h3.500v-4h3v4H22v-6.800" fill="none" stroke="${this.C.chip}" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round"/>`), 34, { cls: 'mk-home', label: 'Home', z: 300 }); this.names.update(); return this; }
  setStart(p) { this.save('start', p); this.mark('mStart', p, `<svg width="34" height="44" viewBox="0 0 34 44"><path d="M17 42C10 31.500 3 25 3 16a14 14 0 0 1 28 0c0 9-7 15.500-14 26z" fill="${this.C.route}" stroke="${this.C.chip}" stroke-width="2.500"/><circle cx="17" cy="16" r="5" fill="${this.C.chip}"/></svg>`, 34, { cls: 'mk-home', label: 'Start point', z: 320, anchor: [17, 42] }); return this; }
  setPin(p) { this.save('pin', p); this.mark('mPin', p, `<svg width="38" height="50" viewBox="0 0 34 44"><path d="M17 42C10 31.500 3 25 3 16a14 14 0 0 1 28 0c0 9-7 15.500-14 26z" fill="${this.C.ink}" stroke="${this.C.chip}" stroke-width="2.500"/><path d="m17 8.500 2.300 4.700 5.200.7-3.800 3.600.9 5.100-4.600-2.500-4.600 2.500.9-5.100-3.800-3.600 5.200-.7z" fill="${this.C.chip}"/></svg>`, 38, { cls: 'mk-home', label: 'Your pin', z: 340, anchor: [19, 48] }); return this; }
  poly(line, st, r, pane) { return L.polyline(typeof line === 'string' ? root.Engine.decodeLine(line) : line, { lineJoin: 'round', lineCap: 'round', interactive: false, smoothFactor: .6, renderer: r, pane, ...st }); }
  showRoutes(list, o = {}) {
    this.dropRoutes(); this.routes = list; const g = this.gRoutes = L.layerGroup(), C = this.C, order = [...list].sort((a, b) => !!a.selected - !!b.selected); this.sel = null; this.lanes = list.map(r => project(root.Engine.decodeLine(r.line)));
    for (const r of order) {
      const pts = root.Engine.decodeLine(r.line), P = st => { const l = this.poly(pts, st, this.svg, 'routes'); g.addLayer(l); return l; };
      if (r.selected) { this.sel = this.plan(pts, r.cues); const w = this.sel.L > 6e4 ? 5.5 : 7.5; P({ color: C.ink, weight: w + 5.5, opacity: .3 }); P({ color: C.routeCase, weight: w + 4 }); this.done = P({ color: C.gone, weight: w - 1.5 }); this.left = P({ color: C.route, weight: w }); this.along = 0; } else { P({ color: C.routeCase, weight: 5.5, opacity: .55 }); P({ color: C.other, weight: 2.6, opacity: .6 }); }
      const hit = this.poly(pts, { color: '#000', opacity: 0, weight: 28, interactive: true, bubblingMouseEvents: false }, this.svg, 'routes'); hit.on('click', () => this.fire('route', r.id)); g.addLayer(hit);
    }
    g.addTo(this.map); this.names.update(); this.chev.update(); if (o.fit && list.length) { const s = list.filter(r => r.selected && o.fit === 'selected'); const b = L.latLngBounds([]); for (const r of s.length ? s : list) b.extend(L.latLngBounds(root.Engine.decodeLine(r.line))); this.fit(b); } return this;
  }
  /* a route as something you can walk along: distance at every point, plus the turns that need a decision */
  plan(pts, cues) {
    const p = project(pts), cum = new Float64Array(pts.length); for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + root.Engine.dist(pts[i - 1], pts[i]); const L = cum[cum.length - 1] || 1, last = cues && cues.length ? cues[cues.length - 1].d || L : L; let n = 0;
    return { pts, p, cum, L, turns: (cues || []).map((c, i) => ({ i, t: c.t, d: c.d / last * L })).filter(c => !/start|finish|straight/.test(c.t)).map(c => ({ ...c, n: ++n })) };
  }
  /* world x, y a given distance along */
  spot(R, d) { const { cum, p } = R; d = Math.max(0, Math.min(R.L, d)); let a = 1, b = cum.length - 1; while (a < b) { const m = (a + b) >> 1; if (cum[m] < d) a = m + 1; else b = m; } const t = cum[a] > cum[a - 1] ? (d - cum[a - 1]) / (cum[a] - cum[a - 1]) : 0; return [p[2 * a - 2] + (p[2 * a] - p[2 * a - 2]) * t, p[2 * a - 1] + (p[2 * a + 1] - p[2 * a - 1]) * t]; }
  latlon(d) { const R = this.sel; if (!R) return null; const [x, y] = this.spot(R, d), q = this.map.unproject([x + OX, y + OY], Z0); return [q.lat, q.lng]; }
  /* while riding: what's behind goes grey, the next turn gets the big arrow */
  progress(d, next) {
    const R = this.sel; if (!R || !this.left) return this; const moved = Math.abs(d - this.along) > 12, turned = next !== this.next; if (!moved && !turned) return this; this.next = next;
    if (moved) { this.along = d; let i = 1; while (i < R.cum.length - 1 && R.cum[i] < d) i++; this.left.setLatLngs(d < 5 ? R.pts : [this.latlon(d), ...R.pts.slice(i)]); } this.chev.update(); return this;
  }
  /* where a label can sit beside the start without covering the route (and not below it, where the map credit is) */
  quiet(R, at, s, m) { const N = []; for (let d = 0; d < R.L; d += Math.max(30, 8 / m)) { const q = at(d); if (Math.abs(q[0] - s[0]) < 90 && Math.abs(q[1] - s[1]) < 60) N.push(q); } let best = null, bs = 1e9; for (const [dx, dy, k] of [[0, -32, 0], [46, 0, 0], [-46, 0, 0], [42, -24, 0], [-42, -24, 0], [42, 20, 2], [-42, 20, 2], [0, 32, 4]]) { const c = [s[0] + dx, s[1] + dy], n = k + N.filter(q => Math.abs(q[0] - c[0]) < 31 && Math.abs(q[1] - c[1]) < 18).length; if (n < bs) { bs = n; best = c; } } return best; }
  /* preview: point at one turn from the list */
  pick(i) { this.next = i; this.chev.update(); return this; }
  dropRoutes() { if (this.gRoutes) { this.gRoutes.remove(); this.gRoutes = null; } this.left = this.done = null; this.next = undefined; }
  clearRoutes() { this.dropRoutes(); this.routes = []; this.sel = null; this.lanes = []; this.names.update(); this.chev.update(); return this; }
  /* everything that says which way: start, arrows, miles, turns. Most useful things claim their space first. */
  arrows(x, v) {
    const R = this.sel || this.rideR; if (!R) return; const C = this.C, B = new Boxes(), z = v.z, m = R.p.length > 2 ? v.k / Math.cos(R.pts[0][0] * D2R) * W0 / 40075017 : 1;   // screen px per metre
    const at = d => { const q = this.spot(R, d); return [v.X(q[0]), v.Y(q[1])]; }, on = q => q[0] > -20 && q[1] > -20 && q[0] < v.w + 20 && q[1] < v.h + 20, box = (q, r) => [q[0] - r, q[1] - r, q[0] + r, q[1] + r], from = this.along || 0, live = from > 0;
    const head = (q, a, s, fill, line) => { x.save(); x.translate(q[0], q[1]); x.rotate(a); x.beginPath(); x.moveTo(s, 0); x.lineTo(-s * .72, -s * .86); x.lineTo(-s * .3, 0); x.lineTo(-s * .72, s * .86); x.closePath(); x.lineJoin = 'round'; x.lineWidth = 4.5; x.strokeStyle = line; x.stroke(); x.fillStyle = fill; x.fill(); x.restore(); };
    const way = (d, w) => { const a = at(d - w), b = at(d + w); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    const pill = (q, t, bg, fg, edge, size = 12) => { x.font = `800 ${size}px ${FONT}`; const w = x.measureText(t).width + size * .95, h = size * 1.55; x.beginPath(); if (x.roundRect) x.roundRect(q[0] - w / 2, q[1] - h / 2, w, h, h / 2); else x.rect(q[0] - w / 2, q[1] - h / 2, w, h); x.fillStyle = bg; x.fill(); if (edge) { x.lineWidth = 2; x.strokeStyle = edge; x.stroke(); } x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, q[0], q[1] + size * .08); return w; };
    const bend = (d, big) => {                                      // an arrow that follows the road through the turn
      const r = (big ? 46 : 26) / m, n = 16, P = []; for (let i = 0; i <= n; i++) P.push(at(Math.max(0, d - r * .8) + (Math.min(R.L, d + r) - Math.max(0, d - r * .8)) * i / n)); const e = P[n], f = P[n - 3], a = Math.atan2(e[1] - f[1], e[0] - f[0]);
      x.lineCap = x.lineJoin = 'round'; for (const [w, c] of [[big ? 16 : 10, C.routeCase], [big ? 9.5 : 5.5, C.ink]]) { x.beginPath(); P.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.lineWidth = w; x.strokeStyle = c; x.stroke(); }
      head([e[0] + Math.cos(a) * (big ? 7 : 4), e[1] + Math.sin(a) * (big ? 7 : 4)], a, big ? 17 : 10.5, C.ink, C.routeCase);
    };
    const later = [];
    // the way out, in green, so nobody starts the loop backwards
    if (!live && R.L * m > 90) { const d = Math.min(38 / m, R.L * .2), q = at(d), a = way(d, 9 / m), s = at(0); if (on(q)) { const c = way(12 / m, 12 / m), l = this.quiet(R, at, s, m); B.add(box(q, 15)); B.add(box(s, 20)); B.add([l[0] - 24, l[1] - 11, l[0] + 24, l[1] + 11]); later.push(() => { head(q, a, 14, C.love, C.routeCase); pill(l, 'Start', C.love, C.routeCase, C.routeCase, 13); }); } }
    // turns: numbers to match the list once there's room for them
    const T = R.turns.filter(t => t.d > from + 4), mark = T.find(t => t.i === this.next);
    if (mark && z > 12.2) { const q = at(mark.d); if (on(q)) { B.add(box(q, 38)); later.push(() => bend(mark.d, true)); } }
    if (z >= 13) for (const t of T) {
      const q = at(t.d); if (!on(q)) continue; const a = at(t.d - 22 / m), b = at(t.d + 22 / m); let ox = q[0] - (a[0] + b[0]) / 2, oy = q[1] - (a[1] + b[1]) / 2; const l = Math.hypot(ox, oy) || 1, big = t === mark, o = big ? 34 : 21, c = [q[0] + ox / l * o, q[1] + oy / l * o]; if (!big && !B.free(box(c, 11))) continue;
      B.add(box(c, 11)); if (!big && z >= 14.2 && B.free(box(q, 13))) { B.add(box(q, 13)); later.push(() => bend(t.d, false)); }
      later.push(() => { x.beginPath(); x.arc(c[0], c[1], big ? 14 : 11, 0, 7); x.fillStyle = big ? C.ink : C.chip; x.fill(); x.lineWidth = 2; x.strokeStyle = big ? C.routeCase : C.ink; x.stroke(); x.font = `800 ${big ? 14.5 : 12}px ${FONT}`; x.fillStyle = big ? C.chip : C.ink; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t.n, c[0], c[1] + 1); });
    }
    // miles
    const mi = root.Engine.MI, total = R.L / mi; let st = [1, 2, 5, 10, 20].find(s => s * mi * m > 105) || 20; for (let k = st; k < total - st * .35; k += st) { const q = at(k * mi); if (k * mi < from || !on(q)) continue; const b = [q[0] - 21, q[1] - 11, q[0] + 21, q[1] + 11]; if (!B.free(b)) continue; B.add(b); later.push(() => pill(q, `${k} mi`, C.chip, C.ink, C.route, 12)); }
    // direction, often enough that any stretch on screen shows one
    const gap = 78 / m; for (let d = Math.max(from, 0) + gap * .7; d < R.L - 16 / m; d += gap) for (const j of [0, .16, -.16, .3]) { const e = d + gap * j, q = at(e); if (!on(q)) break; if (!B.free(box(q, 12))) continue; B.add(box(q, 12)); const a = way(e, 7 / m); later.unshift(() => head(q, a, 9.5, C.ink, C.routeCase)); break; }
    for (const f of later) f();
  }
  showHeat(lines) { this.clearHeat(); this.save('heat', lines); const g = this.gHeat = L.layerGroup(), a = Math.max(.16, Math.min(.5, 1.5 / Math.sqrt(lines.length + 6))); for (const l of lines) if (l) g.addLayer(this.poly(l, { color: this.C.heat, weight: 9, opacity: a * .4 }, this.heatR, 'heat')); for (const l of lines) if (l) g.addLayer(this.poly(l, { color: this.C.heat, weight: 3.6, opacity: a }, this.heatR, 'heat')); g.addTo(this.map); return this; }
  clearHeat() { if (this.gHeat) { this.gHeat.remove(); this.gHeat = null; } this.save('heat', null); return this; }
  showRide(line) { if (this.gRide) { this.gRide.remove(); this.gRide = null; } this.rideR = null; this.save('ride', line); this.lanes = line ? [project(root.Engine.decodeLine(line))] : []; this.names.update(); if (line) { const pts = root.Engine.decodeLine(line); this.rideR = this.plan(pts); this.gRide = L.layerGroup([this.poly(pts, { color: this.C.ink, weight: 13, opacity: .3 }, this.svg, 'routes'), this.poly(pts, { color: this.C.routeCase, weight: 11.5 }, this.svg, 'routes'), this.poly(pts, { color: this.C.route, weight: 7.5 }, this.svg, 'routes')]).addTo(this.map); } this.chev.update(); return this; }
  /* breadcrumb in 150-point pieces, so adding a point never touches the whole track */
  piece(pts) { const C = this.C, a = this.poly(pts, { color: C.chip, weight: 8, opacity: .9 }, this.liveR, 'live'), b = this.poly(pts, { color: C.puck, weight: 4.5 }, this.liveR, 'live'); this.gCase.addLayer(a); this.gTrack.addLayer(b); b.bringToFront(); this.tip = [a, b]; }
  showTrack(pts) { for (const k of ['gCase', 'gTrack']) if (this[k]) { this[k].remove(); this[k] = null; } this.track = (pts || []).map(p => [p[0], p[1]]); this.tip = null; if (!this.track.length) return this; this.gCase = L.layerGroup().addTo(this.map); this.gTrack = L.layerGroup().addTo(this.map); for (let i = 0; i < this.track.length; i += 150) this.piece(this.track.slice(i, i + 151)); return this; }
  addTrack(p) { const q = [p[0], p[1]]; if (!this.tip) return this.showTrack([...this.track, q]); this.track.push(q); if (this.tip[1].getLatLngs().length >= 151) { const l = this.tip[1].getLatLngs(), e = l[l.length - 1]; this.piece([[e.lat, e.lng], q]); } else for (const l of this.tip) l.addLatLng(q); return this; }
  puckHTML() { if (this.mPuck) { this.mPuck.remove(); this.mPuck = null; } }
  setPosition(p) {
    if (!p) { cancelAnimationFrame(this.pf); for (const k of ['mPuck', 'ring']) if (this[k]) { this[k].remove(); this[k] = null; } this.pos = this.at = null; return this; }
    this.pos = p; const now = performance.now(), dur = Math.min(1000, Math.max(200, now - (this.pt || 0))); this.pt = now;
    if (!this.mPuck) { this.mark('mPuck', this.at || p, `<svg viewBox="-32 -32 64 64"><path d="M0 0 L-15 -27 A31 31 0 0 1 15 -27 Z" fill="${this.C.puck}" opacity=".45"/></svg><u></u><b></b>`, 48, { cls: 'mk-puck', label: 'You are here', pane: 'puck' }); this.at = this.at || { lat: p.lat, lon: p.lon }; }
    if (!this.ring) this.ring = L.circle([p.lat, p.lon], { radius: 1, renderer: this.ringR, pane: 'ring', interactive: false, color: this.C.puck, weight: 1, opacity: .5, fillColor: this.C.puck, fillOpacity: .12 }).addTo(this.map); this.ring.setRadius(Math.min(p.acc || 0, 400) > 12 ? Math.min(p.acc, 400) : 0);
    const cone = this.mPuck.getElement().querySelector('svg'), h = p.heading; cone.style.display = h === null || h === undefined || isNaN(h) ? 'none' : ''; cone.style.transform = `rotate(${h || 0}deg)`;
    const a = { ...this.at }, jump = this.map.distance([a.lat, a.lon], [p.lat, p.lon]) > 250 || !this.motion(); cancelAnimationFrame(this.pf);
    const step = t => { const f = jump ? 1 : Math.min(1, Math.max(0, (t - now) / dur)); this.at = { lat: a.lat + (p.lat - a.lat) * f, lon: a.lon + (p.lon - a.lon) * f }; const ll = [this.at.lat, this.at.lon]; if (!this.mPuck) return; this.mPuck.setLatLng(ll); this.ring.setLatLng(ll); if (f < 1) this.pf = requestAnimationFrame(step); }; step(now + (jump ? dur : 0));
    if (this.following) this.chase(); return this;
  }
  chase() { const m = this.map, z = m.getZoom(), t = this.aim([this.pos.lat, this.pos.lon], z), d = m.project(t, z).subtract(m.project(m.getCenter(), z)), far = Math.abs(d.x) + Math.abs(d.y); if (far < 24) return; m.panTo(t, { animate: far < 900 && this.motion(), duration: .9, easeLinearity: .6 }); }
  follow(on) { this.following = !!on; if (on && this.pos) { if (this.map.getZoom() < 15) this.center(this.pos, 16); else this.chase(); } return this; }
  showStops(list) {
    if (this.gStops) this.gStops.remove(); const g = this.gStops = L.layerGroup(), T = { c: 'Coffee', p: 'Park', b: 'Beach' };
    for (const s of list || []) { const m = L.marker([s.lat, s.lon], { icon: L.divIcon({ className: 'mk mk-stop mk-' + (ICON[s.kind] ? s.kind : 'p'), html: `<i>${ICON[s.kind] || ICON.p}</i>`, iconSize: [44, 44] }), title: s.name, alt: s.name, riseOnHover: true, bubblingMouseEvents: false }); m.on('add', () => m.getElement().setAttribute('aria-label', `${T[s.kind] || 'Stop'}: ${s.name}`)); m.on('click', () => this.fire('stop', s)); g.addLayer(m); m.at = { x: wx(s.lon) - OX, y: wy(s.lat) - OY }; }
    g.addTo(this.map); this.sift(); this.names.update(); return this;
  }
  /* where icons would pile up, show the first and hide the rest until you zoom in */
  sift() {
    const k = 2 ** (this.map.getZoom() - Z0), gap = this.map.getZoom() < 12.8 ? 13 : 33, kept = this.stopsShown = []; if (!this.gStops) return;
    this.gStops.eachLayer(m => { const ok = !kept.some(q => Math.hypot(q.x - m.at.x, q.y - m.at.y) * k < gap), el = m.getElement(); if (ok) kept.push(m.at); if (el) el.style.display = ok ? '' : 'none'; });
  }
  setMarks(list) { this.save('marks', list); if (this.gMarks) this.gMarks.remove(); const g = this.gMarks = L.layerGroup(), C = this.C; for (const k of list || []) for (const l of k.lines || []) { const c = k.kind === 'avoid' ? C.avoid : C.love; g.addLayer(this.poly(l, { color: c, weight: 11, opacity: .28, smoothFactor: 0 }, this.marksR, 'marksP')); g.addLayer(this.poly(l, { color: c, weight: 3, dashArray: k.kind === 'avoid' ? '3 8' : null, smoothFactor: 0 }, this.marksR, 'marksP')); } g.addTo(this.map); return this; }
  setCursor(p) { if (p && this.mCur) this.mCur.setLatLng(p); else this.mark('mCur', p && { lat: p[0], lon: p[1] }, '', 20, { cls: 'mk-cur', z: 900 }); return this; }
  showDraft(pts, line) { this.save('draft', pts && pts.length ? [pts, line] : null); if (this.gDraft) this.gDraft.remove(); const g = this.gDraft = L.layerGroup(); if (line) { g.addLayer(this.poly(line, { color: this.C.routeCase, weight: 9.5 }, this.svg, 'routes')); g.addLayer(this.poly(line, { color: this.C.route, weight: 5.5 }, this.svg, 'routes')); } (pts || []).forEach((p, i) => g.addLayer(L.marker(p, { icon: L.divIcon({ className: 'mk mk-num', html: String(i + 1), iconSize: [26, 26] }), interactive: false, keyboard: false }))); g.addTo(this.map); return this; }
  highlight(line) { this.save('high', line); if (this.gHigh) { this.gHigh.remove(); this.gHigh = null; } if (line) this.gHigh = L.layerGroup((Array.isArray(line) && typeof line[0] === 'string' ? line : [line]).map(l => this.poly(l, { color: this.C.puck, weight: 11, opacity: .5 }, this.svg, 'routes'))).addTo(this.map); return this; }
  shields() {                                                       // a badge every ~2.5 km along the interstates
    if (this._sh) return this._sh; const o = []; for (const h of this.geo.hwy) { const n = SHIELD[h.name]; if (!n) continue; const i = (h.p.length >> 2) << 1, x = h.p[i], y = h.p[i + 1]; if (!o.some(q => Math.hypot(q.x - x, q.y - y) < 2600)) o.push({ n, x, y }); } return this._sh = o;
  }
  destroy() { if (this.ro) this.ro.disconnect(); cancelAnimationFrame(this.pf); this.map.remove(); }
  /* tiny drawing of a route's shape, for lists */
  static glyph(line, size = 48, o = {}) {
    let p = project(root.Engine.decodeLine(line)); if (p.length < 4) return `<svg width="${size}" height="${size}" aria-hidden="true"></svg>`; const b = bbox(p), m = o.pad || 4, s = Math.max(b[2] - b[0], b[3] - b[1], 1), k = (size - 2 * m) / s; p = thin(p, .5 / k);
    const ox = (size - (b[2] - b[0]) * k) / 2, oy = (size - (b[3] - b[1]) * k) / 2; let d = ''; for (let i = 0; i < p.length; i += 2) d += (i ? 'L' : 'M') + ((p[i] - b[0]) * k + ox).toFixed(1) + ' ' + ((p[i + 1] - b[1]) * k + oy).toFixed(1);
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="${o.stroke || 2.4}" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${d}"/></svg>`;
  }
}
MapView.THEMES = THEMES; MapView.ICONS = ICON; MapView.BOUNDS = BOX; root.MapView = MapView;
})(typeof self !== 'undefined' ? self : globalThis);
