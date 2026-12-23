/* Runs the engine off the main thread. If workers aren't available the app calls makeOps() directly. */
function makeOps(Engine, getJSON) {
  let G, map, mem, T, setup = {};
  const cost = () => G.costs({ pref: G.prefs(T, []), paved: setup.paved !== false, aff: mem.aff, seed: 1 });
  const dress = (r, taken) => { r.name = G.title(r, map.towns, taken); r.ver = G.E + '.' + G.N; return r; };
  return {
    async init() {
      const [roads, m] = await Promise.all([getJSON('data/roads.json'), getJSON('data/map.json')]);
      map = m; G = new Engine.Graph(roads); T = Engine.learn([], {}); mem = G.memory([], []); return { ver: G.E + '.' + G.N };
    },
    sync({ rides, marks, setup: s }) {
      setup = s || {}; T = Engine.learn(rides, setup); mem = G.memory(rides, marks);
      return { taste: T, marks: marks.map(m => ({ id: m.id, kind: m.kind, lines: G.road(m.lat, m.lon).map(e => G.raw.edges[e][10]) })) };
    },
    loops(o) { const r = G.loops({ paved: setup.paved !== false, ...o, taste: T, mem }); const names = new Set(); if (r.routes) r.routes.forEach(q => { dress(q, names); names.add(q.name); }); return r; },
    areas({ lat, lon }) { return G.areas(map.towns, [lat, lon]); },
    reverse({ arcs }) { const a = G.reverse(arcs, cost()); if (!a) return null; const d = G.describe(a, mem.ridden); d.pred = Engine.predict(T, d.feat); return dress(d); },
    trace({ points }) { if (points.length < 2) return null; const d = G.trace(points, mem.ridden); if (!d) return null; d.pred = Engine.predict(T, d.feat); return dress(d); },
    again({ line }) { const d = G.retrace(Engine.decodeLine(line), mem.ridden); if (!d) return null; d.pred = Engine.predict(T, d.feat); return dress(d); },
    explore({ rides, home }) { return G.explore(rides, [home.lat, home.lon]); },
    toward({ from, to }) { const a = G.nodeNear(from.lat, from.lon), b = G.nodeNear(to.lat, to.lon); if (a < 0 || b < 0 || a === b) return null; const arcs = G.through([a, b], cost(), undefined, false); return arcs && dress(G.describe(arcs, mem.ridden)); },
    /* ---- changes of plan mid-ride ---- */
    reroute({ p, hd, arcs, line, along, flip }) {
      let R = arcs, u = along; if (!R || !R.length) { const d = G.retrace(Engine.decodeLine(line), mem.ridden); if (!d) return null; R = d.arcs; }
      if (flip) { const b = G.reverse(R, cost()); if (b) { R = b; u = 0; let best = 60, L = 0; for (const a of b) { if (L > 4000) break; const x = G.edgeDist(a >> 1, p); if (x < best) { best = x; u = L; } L += G.len[a >> 1]; } } }
      const d = G.reroute({ p, hd, arcs: R, along: u, cost: cost(), ridden: mem.ridden }); return d && dress(d); },
    onward({ p, hd, to, miles, been, pick }) { const d = G.onward({ p, hd, to, miles, pick, been: been ? G.match(Engine.decodeLine(been)).edges : [], cost: cost(), ridden: mem.ridden }); return d && dress(d); },
    byway({ p, hd, spot, to }) { const d = G.byWay({ p, hd, spot, to, cost: cost(), ridden: mem.ridden }); return d && dress(d); },
    /* how long a there-and-back to a pinned spot would be */
    reach({ from, to }) { const a = G.nodeNear(from.lat, from.lon), b = G.nodeNear(to.lat, to.lon); if (a < 0 || b < 0) return null; if (a === b) return { meters: 0 }; G.hw = .4; const l = G.path(a, b, cost(), null); return l && { meters: G.length(l) }; },
    heights({ line }) { return G.heights(Engine.decodeLine(line)); },
    track({ line }) { const d = G.fromTrack(Engine.decodeLine(line), mem.ridden); const p = Engine.decodeLine(d.line); d.name = ''; if (d.cover > .5) { const m = G.match(p); d.name = G.title({ line: d.line, arcs: m.edges.map(e => e * 2) }, map.towns); } return d; },
    road({ lat, lon, name }) {
      let e = G.edgeNear([lat, lon], 60); if (name && (e < 0 || G.names[G.nm[e]] !== name)) { let b = 400; for (const x of new Set(G.near(G.grid, lat, lon, 2))) if (G.names[G.nm[x]] === name) { const d = G.edgeDist(x, [lat, lon]); if (d < b) { b = d; e = x; } } }
      if (e < 0) return null; if (name) { const q = G.pts[e], k = q.length >> 1, a = q[k - 1] || q[0]; lat = (a[0] + q[k][0]) / 2; lon = (a[1] + q[k][1]) / 2; } const es = G.road(lat, lon); return { name: G.names[G.nm[e]] || (G.cls[e] === 0 ? 'Bike path' : 'This road'), cls: G.cls[e], stress: G.stress[e], spd: G.spd[e], lines: es.map(i => G.raw.edges[i][10]), lat, lon }; }
  };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  importScripts('engine.js');
  const ops = makeOps(self.Engine, u => fetch(u).then(r => { if (!r.ok) throw new Error('Could not load ' + u); return r.json(); }));
  let q = Promise.resolve();
  onmessage = e => { const { id, op, arg } = e.data; q = q.then(async () => { try { postMessage({ id, ok: await ops[op](arg || {}) }); } catch (x) { postMessage({ id, err: String(x && x.message || x) }); } }); };
}
