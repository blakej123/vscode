// node --test test/*.test.js
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const X = require('../engine.js'), D = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8'));
const G = new X.Graph(D('roads.json')), map = D('map.json'), S = { lat: 40.932, lon: -73.757 };   // Larchmont village
const T0 = X.learn([]), M0 = G.memory([], []), run = o => G.loops({ ...S, taste: T0, mem: M0, budget: 1500, seed: 1, ...o }).routes;
const avg = (rs, f) => rs.reduce((t, r) => t + f(r), 0) / rs.length;

test('distances land within 8%, are loops, are legal, and stay safe', () => {
  const pooled = [];
  for (const miles of [4, 6, 8, 12, 18, 25, 35, 45]) {
    const rs = run({ miles, budget: 2200 }); assert.equal(rs.length, 3, `${miles} mi gives three`);
    const best = rs[0]; assert.ok(Math.abs(best.meters / X.MI - miles) / miles <= .08, `${miles} -> ${(best.meters / X.MI).toFixed(1)}`);
    for (const r of rs) {
      assert.ok(Math.abs(r.meters / X.MI - miles) / miles <= .125);
      assert.equal(G.from(r.arcs[0]), G.other(r.arcs[r.arcs.length - 1]));
      r.arcs.forEach((a, i) => { assert.ok(G.legal(a), 'one-way respected'); if (i) assert.equal(G.from(a), G.other(r.arcs[i - 1])); });
      assert.match(r.safety.grade, /^[ABC]$/); assert.ok(r.arcs.reduce((t, a) => t + (G.ban[a >> 1] ? G.len[a >> 1] : 0), 0) <= 150);
      assert.ok(r.feat.dirt < .06); structuredClone(r); JSON.stringify(r);
    }
const tpm = avg(rs, r => r.turns / r.meters * X.MI); assert.ok(tpm <= (miles < 8 ? 3.5 : 3.2), `${miles} mi: ${tpm} turns/mi`); if (miles >= 8) pooled.push(tpm);
  }
  assert.ok(avg(pooled, x => x) <= 2.2, `average ${avg(pooled, x => x)} turns/mi`); console.log(`  8+ mi rides average ${avg(pooled, x => x).toFixed(2)} turns/mi`);
});
test('moods change the ride', () => {
  const plain = run({ miles: 12 });
  assert.ok(run({ miles: 12, moods: ['water'] })[0].feat.water > .15);
  assert.ok(avg(run({ miles: 12, moods: ['hills'] }), r => r.up) > 1.3 * avg(run({ miles: 12, moods: ['flat'] }), r => r.up));
  assert.ok(run({ miles: 16, moods: ['path'] })[0].feat.path > .15); assert.ok(run({ miles: 25, moods: ['path'] })[0].feat.path > .35);
  assert.ok(avg(run({ miles: 12, moods: ['quiet'] }), r => r.feat.quiet) > avg(plain, r => r.feat.quiet));
  for (const r of run({ miles: 15, moods: ['coffee'] })) assert.ok(r.stop && G.line(r.arcs).some(p => X.dist(p, [r.stop.lat, r.stop.lon]) < 260), 'passes its coffee stop');
});
test('road safety: the worst roads are never suggested', () => {
  for (let e = 0; e < G.E; e++) if ((G.cls[e] === 5 && G.spd[e] >= 40) || (G.cls[e] && G.spd[e] >= 45)) assert.ok(G.ban[e]);
  const post = [...Array(G.E).keys()].filter(e => G.names[G.nm[e]] === 'Boston Post Road' && G.cls[e] === 5).slice(0, 40).map(e => 2 * e);
  const s = G.safety(post); assert.notEqual(s.grade, 'A'); assert.equal(s.worst[0].name, 'Boston Post Road'); assert.ok(s.worst[0].why && s.worst[0].lat);
});
test('avoid and love marks', () => {
  const r = run({ miles: 12 })[0], by = {}; for (const a of r.arcs) { const e = a >> 1, n = G.names[G.nm[e]]; if (n && X.dist(G.pts[e][0], [S.lat, S.lon]) > 1500) by[n] = (by[n] || 0) + G.len[e]; }
  const n = Object.entries(by).sort((a, b) => b[1] - a[1])[0][0], e = r.arcs.map(a => a >> 1).find(e => G.names[G.nm[e]] === n && G.len[e] > 40), p = G.pts[e], q = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
  const road = new Set(G.road(...q)); assert.ok(road.has(e));
  const mem = G.memory([], [{ kind: 'avoid', lat: q[0], lon: q[1] }]);
  for (const x of run({ miles: 12, mem })) assert.ok(x.arcs.reduce((t, a) => t + (road.has(a >> 1) ? G.len[a >> 1] : 0), 0) < 200, `avoids ${n}`);
  assert.ok(G.memory([], [{ kind: 'love', lat: q[0], lon: q[1] }]).aff[e] > 1);
});
test('reverse rides the same loop the other way, legally', () => {
  for (const r of run({ miles: 14 })) { const b = G.reverse(r.arcs); assert.ok(b); b.forEach((a, i) => { assert.ok(G.legal(a)); if (i) assert.equal(G.from(a), G.other(b[i - 1])); }); assert.ok(Math.abs(G.length(b) - r.meters) / r.meters < .12); assert.equal(G.describe(b).cues[0].t, 'start'); }
});
test('a noisy GPS track is recognised', () => {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.283 * rnd());
  for (const r of run({ miles: 14 })) {
    const pts = []; const l = X.decodeLine(r.line); let ex = 0, ey = 0;
    for (let i = 1; i < l.length; i++) { const n = Math.max(1, Math.round(X.dist(l[i - 1], l[i]) / 12)); for (let j = 0; j < n; j++) { ex = ex * .8 + g() * 3; ey = ey * .8 + g() * 3; pts.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * j / n + ex / 110950, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * j / n + ey / 84000]); } }
    const m = new Set(G.match(pts).edges), all = [...new Set(r.edges)], hit = all.filter(e => m.has(e)).reduce((t, e) => t + G.len[e], 0) / all.reduce((t, e) => t + G.len[e], 0);
    const n = all.filter(e => G.len[e] > 25); assert.ok(n.filter(e => m.has(e)).length / n.length >= .85, 'edges ' + n.filter(e => m.has(e)).length / n.length); assert.ok(hit > .9);
    const f = G.fromTrack(pts); assert.ok(Math.abs(f.meters - r.meters) / r.meters < .12, `track ${f.meters} vs ${r.meters}`); assert.ok(Math.abs(f.feat.water - r.feat.water) < .08); assert.ok(Math.abs(f.up - r.up) / r.up < .35, `climb ${f.up} vs ${r.up}`); assert.ok(f.cover > .95);
    assert.ok(G.memory([{ line: f.line, rating: 5 }], []).ridden.reduce((t, v) => t + v, 0) > 20);
  }
});
test('tracing tapped points follows roads', () => {
  const r = G.trace([[40.932, -73.757], [40.948, -73.733], [40.9635, -73.679]]); assert.ok(r.meters > 6500 && r.meters < 15000); assert.equal(r.cues[r.cues.length - 1].t, 'finish'); assert.equal(G.trace([[40.932, -73.757]]), null);
});
test('cues are terse and ordered; titles are distinct', () => {
  const rs = run({ miles: 14 }), used = new Set(), names = rs.map(r => G.title(r, map.towns, used)); assert.equal(new Set(names).size, 3);
  for (const r of rs) { let d = -1; r.cues.forEach((c, i) => { assert.match(c.t, /^(start|(slight )?(left|right)|straight|uturn|finish)$/); assert.ok(c.d >= d); d = c.d; if (i) assert.ok(c.t === 'finish' || c.name !== undefined); }); assert.ok(r.cues.filter((c, i) => i > 1 && c.d - r.cues[i - 1].d < 40 && c.t !== 'finish').length <= 2); }
});
test('it learns: rides get better for a rider with their own taste', () => {
  const riders = { sailor: { water: .75, hills: -.45 }, climber: { hills: .6, green: .4, path: -.2 } };
  for (const [who, w] of Object.entries(riders)) {
    let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 - .5;
    const joy = f => { const z = X.zs(f); return 3.3 + X.FEATS.reduce((t, k, i) => t + (w[k] || 0) * z[i], 0); }, rides = [], got = [], now = Date.now();
    for (let i = 0; i < 25; i++) {
      const mem = G.memory(rides, []), rs = G.loops({ ...S, miles: [9, 12, 15, 11][i % 4], seed: i + 1, taste: X.learn(rides, {}, now), mem, budget: 450 }).routes, r = i < 6 && rs[i % 3] || rs[0];
      const y = joy(r.feat); got.push(y); rides.push({ date: now - (25 - i) * 3 * 864e5, rating: Math.max(1, Math.min(5, Math.round(y + rnd() * .8))), feat: r.feat, line: r.line });
    }
    const T = X.learn(rides, {}, now); for (const k in w) if (Math.abs(w[k]) >= .4) assert.ok(Math.sign(T.w[k]) === Math.sign(w[k]), `${who} ${k} ${T.w[k]}`);
    // same requests, before and after learning
    const score = t => avg([10, 13, 16].flatMap(miles => [91, 92, 93].flatMap(seed => G.loops({ ...S, miles, seed, taste: t, mem: M0, budget: 900 }).routes.slice(0, 1))), r => joy(r.feat)), a = score(T0), b = score(T);
    console.log(`  ${who}: untrained ${a.toFixed(2)} -> trained ${b.toFixed(2)} hidden stars`, JSON.stringify(T.w, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v)); assert.ok(b > a + .15, `${who} ${a} -> ${b}`);
  }
});

test('riding a past loop again keeps to the same roads, or says it cannot', () => {
  let n = 0, hit = 0; for (const miles of [5, 8, 12]) for (const seed of [1, 2]) for (const r of run({ miles, seed, budget: 500 })) {
    n++; const d = G.retrace(X.decodeLine(r.line)); if (!d) continue; hit++; assert.ok(Math.abs(d.meters / r.meters - 1) < .03, `${r.meters} -> ${d.meters}`); assert.ok(d.cues.length > 2);
  }
  assert.ok(hit / n >= .8, `${hit} of ${n}`);
});

test('explored roads: riding the same loop twice adds nothing new', () => {
  const a = run({ miles: 8, budget: 500 })[0], x = G.explore([{ id: 'b', date: 2, line: a.line }, { id: 'a', date: 1, line: a.line }, { id: 'c', date: 3 }], [S.lat, S.lon]);
  assert.ok(x.fresh.a > a.meters * .7 && x.fresh.a <= a.meters * 1.05, `${x.fresh.a} of ${a.meters}`); assert.equal(x.fresh.b, 0); assert.equal(x.unique, x.fresh.a); assert.ok(x.near > 0 && x.near < x.all * .3); assert.equal(x.roads[0].rides, 2);
});
