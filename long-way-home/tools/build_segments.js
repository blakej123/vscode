/* Picks ~30 named local stretches worth timing: climbs, shoreline, pathways, easy flats.
   node tools/build_segments.js        (reads data/roads.json + data/map.json, writes data/segments.json) */
'use strict';
const fs = require('fs'), path = require('path'), X = require('../engine.js'), dir = path.join(__dirname, '../data/');
const G = new X.Graph(JSON.parse(fs.readFileSync(dir + 'roads.json'))), towns = JSON.parse(fs.readFileSync(dir + 'map.json')).towns;
const C = [40.932, -73.757], MI = X.MI, REACH = 10 * MI, D2R = Math.PI / 180, WANT = { climb: 12, shore: 7, path: 8, flat: 4 };
const okEdge = e => G.nm[e] && G.cls[e] <= 3 && !(G.flag[e] & 2) && G.stress[e] <= .62 && G.spd[e] < 40 && X.dist(C, G.pts[e][0]) < REACH;
const head = (a, end) => { let p = G.pts[a >> 1]; if (a & 1) p = p.slice().reverse(); const i = end ? p.length - 2 : 0, q = p[i], r = p[i + 1]; return Math.atan2((r[1] - q[1]) * Math.cos(q[0] * D2R), r[0] - q[0]) / D2R; };
const turn = (a, b) => Math.abs((head(b) - head(a, true) + 540) % 360 - 180);
const extend = (a0, used) => { const o = [a0]; for (let a = a0; ;) { const v = G.other(a); let b = -1, bt = 60; for (let i = G.head[v]; i < G.head[v + 1]; i++) { const n = G.adj[i], e = n >> 1; if (used.has(e) || G.nm[e] !== G.nm[a >> 1] || !okEdge(e) || !G.legal(n)) continue; const t = turn(a, n); if (t < bt) { bt = t; b = n; } } if (b < 0) return o; used.add(b >> 1); o.push(b); a = b; } };
const cand = [];
function windows(ch) {
  const n = ch.length, L = [0]; for (const a of ch) L.push(L[L.length - 1] + G.len[a >> 1]);
  for (let i = 0; i < n; i++) for (let j = i + 1; j <= n; j++) {
    const m = L[j] - L[i]; if (m < .3 * MI) continue; if (m > 2.5 * MI) break; const arcs = ch.slice(i, j); let w = 0, g = 0, s = 0, b = 0, p = 0, sg = 0;
    for (const a of arcs) { const e = a >> 1, l = G.len[e]; w += l * G.wat[e]; g += l * G.grn[e]; s += l * G.stress[e]; b += l * G.busy[e]; p += G.cls[e] === 0 ? l : 0; if (a !== arcs[0]) sg += G.sig[G.from(a)]; }
    if (sg > (m > MI ? 2 : 1) || b / m > .3) continue; const z0 = G.elev[arcs[0] >> 1], z1 = G.elev[arcs[arcs.length - 1] >> 1], a0 = arcs[0] & 1 ? z0[z0.length - 1] : z0[0], a1 = arcs[arcs.length - 1] & 1 ? z1[0] : z1[z1.length - 1], net = a1 - a0, grade = net / m;
    const q = G.raw.nodes[G.from(arcs[0])], r = G.raw.nodes[G.other(arcs[arcs.length - 1])]; if (X.dist(q, r) < m * .45) continue;
    const near = Math.exp(-X.dist(C, q) / (3.2 * MI)), calm = 1 - s / m * .5, base = { arcs, m, net, w: w / m }; if (p / m < .5 && s / m > .55) continue;
    if (net > 13 && grade > .018 && p / m < .5) cand.push({ ...base, kind: 'climb', score: net * Math.sqrt(grade * 30) * near * calm });
    if (w / m > .6 && p / m < .5) cand.push({ ...base, kind: 'shore', score: (w / m) ** 2 * Math.min(m, 2200) / 100 * near * calm });
    if (p / m > .85) cand.push({ ...base, kind: 'path', score: Math.min(m, 3200) / 100 * near * (1 - sg * .15) });
    if (Math.abs(grade) < .006 && g / m > .45 && m > 900 && w / m < .5 && p / m < .5) cand.push({ ...base, kind: 'flat', score: Math.min(m, 2500) / 100 * near * calm * (g / m) });
  }
}
const seenCh = new Set();
for (let e = 0; e < G.E; e++) if (okEdge(e)) for (const a of [2 * e, 2 * e + 1]) {
  if (!G.legal(a)) continue; const rev = extend(a ^ 1, new Set([e])).map(x => x ^ 1).reverse(); if (rev.some(x => !G.legal(x))) { if (seenCh.has(a)) continue; const c = extend(a, new Set([e])); c.forEach(x => seenCh.add(x)); if (c.length < 400) windows(c); continue; }
  const s0 = rev[0], c = extend(s0, new Set([s0 >> 1])); if (c.some(x => seenCh.has(x)) && seenCh.has(a)) continue; c.forEach(x => seenCh.add(x)); windows(c);
}
cand.sort((a, b) => b.score - a.score);
const picks = [], cnt = {}, perTown = {}, edges = new Set(), names = {};
const town = p => { let b = '', bd = 1e9; for (const t of towns) if (t[0] <= 2) { const d = X.dist(p, [t[2], t[3]]); if (d < bd) { bd = d; b = t[1]; } } return b; };
for (const kind of ['path', 'climb', 'shore', 'flat']) for (const c of cand) {
  if (c.kind !== kind || (cnt[kind] || 0) >= WANT[kind]) continue; const nm = G.names[G.nm[c.arcs[0] >> 1]];
  const pl = kind + town(G.pts[c.arcs[c.arcs.length >> 1] >> 1][0]); if (kind === 'climb' && (perTown[pl] || 0) >= 3) continue;
  if ((names[nm] || 0) >= (kind === 'path' ? 2 : 1) || c.arcs.some(a => edges.has(a >> 1))) continue; if (/sidewalk|driveway|parking|entrance|boardwalk|ramp|service road|ridge hill/i.test(nm)) continue;
  c.arcs.forEach(a => edges.add(a >> 1)); names[nm] = (names[nm] || 0) + 1; perTown[pl] = (perTown[pl] || 0) + 1; cnt[kind] = (cnt[kind] || 0) + 1; picks.push({ ...c, nm });
}
const out = picks.map(c => {
  const pts = G.line(c.arcs), d = G.profile(c.arcs), place = town(pts[pts.length >> 1]), many = names[c.nm] > 1;
  const name = c.nm + (c.kind === 'climb' ? ' climb' : c.kind === 'shore' ? ' shoreline' : c.kind === 'flat' ? ' cruise' : '') + (many ? `, ${place}` : '');
  return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, place, kind: c.kind, meters: Math.round(X.lineLen(pts)), up: Math.round(d.up * 10) / 10, line: X.encodeLine(pts) };
});
const ids = {}; for (const s of out) { ids[s.id] = (ids[s.id] || 0) + 1; if (ids[s.id] > 1) { s.id += '-' + ids[s.id]; s.name += ` (${ids[s.id.replace(/-\d+$/, '')]})`; } }
fs.writeFileSync(dir + 'segments.json', '[\n' + out.map(s => JSON.stringify(s)).join(',\n') + '\n]\n');
for (const s of out) console.log(s.kind.padEnd(6), (s.meters / MI).toFixed(2), Math.round(s.up * 3.28) + 'ft', s.name, '—', s.place);
