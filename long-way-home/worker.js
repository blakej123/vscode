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
    reverse({ arcs }) { const a = G.reverse(arcs, cost()); if (!a) return null; const d = G.describe(a, mem.ridden); d.pred = Engine.predict(T, d.feat); return dress(d); },
    trace({ points }) { if (points.length < 2) return null; const d = G.trace(points, mem.ridden); if (!d) return null; d.pred = Engine.predict(T, d.feat); return dress(d); },
    again({ line }) { const d = G.retrace(Engine.decodeLine(line), mem.ridden); if (!d) return null; d.pred = Engine.predict(T, d.feat); return dress(d); },
    explore({ rides, home }) { return G.explore(rides, [home.lat, home.lon]); },
    toward({ from, to }) { const a = G.nodeNear(from.lat, from.lon), b = G.nodeNear(to.lat, to.lon); if (a < 0 || b < 0 || a === b) return null; const arcs = G.through([a, b], cost(), undefined, false); return arcs && dress(G.describe(arcs, mem.ridden)); },
    track({ line }) { const d = G.fromTrack(Engine.decodeLine(line), mem.ridden); const p = Engine.decodeLine(d.line); d.name = ''; if (d.cover > .5) { const m = G.match(p); d.name = G.title({ line: d.line, arcs: m.edges.map(e => e * 2) }, map.towns); } return d; },
    road({ lat, lon }) { const e = G.edgeNear([lat, lon], 60); if (e < 0) return null; const es = G.road(lat, lon); return { name: G.names[G.nm[e]] || (G.cls[e] === 0 ? 'Bike path' : 'This road'), cls: G.cls[e], stress: G.stress[e], spd: G.spd[e], lines: es.map(i => G.raw.edges[i][10]), lat, lon }; }
  };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  importScripts('engine.js');
  const ops = makeOps(self.Engine, u => fetch(u).then(r => { if (!r.ok) throw new Error('Could not load ' + u); return r.json(); }));
  let q = Promise.resolve();
  onmessage = e => { const { id, op, arg } = e.data; q = q.then(async () => { try { postMessage({ id, ok: await ops[op](arg || {}) }); } catch (x) { postMessage({ id, err: String(x && x.message || x) }); } }); };
}
