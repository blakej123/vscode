"""Turn Overture Maps extracts + AWS terrain tiles into the two files the app loads.

  python3 build_data.py <dir with *.parquet and elev.npz> <output dir>

Inputs are plain bbox extracts of Overture's segment / water / land / land_use /
infrastructure / place / division themes, and a stitched Terrarium DEM (see README).
Outputs: roads.json (routable graph) and map.json (what gets drawn).
"""
import sys, json, math, re
import numpy as np, shapely, pyarrow.parquet as pq
from shapely import wkb, STRtree
from shapely.geometry import box, LineString, Point
from shapely.ops import unary_union
from scipy.ndimage import gaussian_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from collections import defaultdict, Counter

SRC, OUT = sys.argv[1], sys.argv[2]
W, S, E, N = -73.975, 40.815, -73.22, 41.44           # routable area: room for a 100-mile day
CORE = (-73.915, 40.815, -73.50, 41.165)              # every road is kept here; beyond it, dead ends are dropped
CLIP = box(W - .012, S - .01, E + .015, N + .015)     # drawn area
LAT0 = 40.98
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110950.
rd = lambda t, cols=None: pq.read_table(f"{SRC}/{t}.parquet", columns=cols).to_pylist()
to_m = lambda g: shapely.transform(g, lambda a: np.column_stack([(a[:, 0] + 73.7) * KX, (a[:, 1] - LAT0) * KY]))
to_ll = lambda g: shapely.transform(g, lambda a: np.column_stack([a[:, 0] / KX - 73.7, a[:, 1] / KY + LAT0]))
name = lambda x: ((x.get("names") or {}).get("primary") or "").strip()
hav = lambda a, b: math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)

def enc(vals):
    """Google-style signed varint text."""
    o = []
    for v in vals:
        v = ~(v << 1) if v < 0 else v << 1
        while v >= 32: o.append(chr((32 | (v & 31)) + 63)); v >>= 5
        o.append(chr(v + 63))
    return "".join(o)
def enc_line(c, p=1e5):
    o, la, lo = [], 0, 0
    for x, y in c:
        a, b = round(y * p), round(x * p); o += [a - la, b - lo]; la, lo = a, b
    return enc(o)

# ---------- elevation ----------
z = np.load(f"{SRC}/elev.npz"); A = z["A"].astype(np.float32); A[(A < -5) | (A > 500)] = 0
A = gaussian_filter(np.maximum(A, 0), 2.2); Z, X0, Y0 = int(z["Z"]), int(z["x0"]), int(z["y0"])
def elev(lon, lat):
    px = ((lon + 180) / 360 * 2**Z - X0) * 256 - .5
    py = ((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**Z - Y0) * 256 - .5
    i, j = int(px), int(py); fx, fy = px - i, py - j
    return float((A[j, i] * (1 - fx) + A[j, i + 1] * fx) * (1 - fy) + (A[j + 1, i] * (1 - fx) + A[j + 1, i + 1] * fx) * fy)

# ---------- area layers ----------
def polys(rows, keep, min_m2):
    o = []
    for x in rows:
        if keep(x):
            g = wkb.loads(x["geometry"])
            if g.geom_type in ("Polygon", "MultiPolygon"):
                g = g if g.is_valid else g.buffer(0)
                g = to_m(g.intersection(CLIP))
                if g.area >= min_m2: o.append(g)
    return o
water, land, use = rd("water"), rd("land"), rd("land_use")
wp = polys(water, lambda x: x["subtype"] in ("ocean", "lake", "pond", "reservoir", "river", "water") and x["class"] != "wastewater", 2500)
big_water = unary_union([g for g in wp if g.area > 40000])
tidal = unary_union(polys(water, lambda x: x["subtype"] == "ocean" or (x.get("is_salt") and x["subtype"] != "human_made") or (x["subtype"] == "river" and "Hudson" in name(x)), 40000))
all_water = unary_union(wp)
green = unary_union(polys(use, lambda x: x["class"] in ("park", "nature_reserve", "state_park", "golf_course", "cemetery", "meadow", "farmland"), 6000)
                    + polys(land, lambda x: x["subtype"] == "forest", 6000))
beach = unary_union(polys(land, lambda x: x["class"] == "beach", 800))
print("areas done")

# ---------- which segments can be ridden ----------
R = {"primary": 5, "secondary": 4, "tertiary": 3, "unclassified": 2, "residential": 1, "living_street": 1, "cycleway": 0,
     "path": 0, "footway": 0, "track": 0, "pedestrian": 0, "service": 2}
BIKEY = {"bicycle", "vehicle"}
# The source marks these public roads closed to everyone, which cuts off the whole island. They are open and rideable.
OPEN = re.compile(r"^City Island (Avenue|Road|Bridge)$")
def access(x):
    """(rideable, oneway, explicitly_bike)"""
    deny_all = deny_bike = yes = private = False; ow = 0
    for a in x["access_restrictions"] or []:
        w = a["when"] or {}; m = set(w.get("mode") or []); h = w.get("heading"); u = w.get("using") or w.get("recognized")
        t = a["access_type"]
        if t == "denied" and w.get("vehicle"): continue       # a truck limit (low bridge, weight), not a closure: bikes go through
        if t == "denied":
            if h and (not m or m & BIKEY): ow = 1 if h == "backward" else -1
            elif not h and not m: deny_all = not OPEN.match(name(x))
            elif not h and m & BIKEY: deny_bike = True
        elif "bicycle" in m and not h: yes = True
        if u and t == "allowed" and not m: private = True
        if t in ("allowed", "designated") and "bicycle" in m and h == "backward": ow = 0
    ok = yes or not (deny_all or deny_bike or private)
    return ok and not (deny_bike and not yes), ow, yes
segs, hw = [], []
rows = rd("segment", ["names", "subtype", "class", "subclass", "connectors", "road_surface", "access_restrictions", "speed_limits", "road_flags", "geometry"])
LI = box(-73.775, 40.7, -73.40, 40.925).difference(box(-73.80, 40.875, -73.735, 40.93))
for x in rows:
    c = x["class"]
    if x["subtype"] != "road": continue
    g = wkb.loads(x["geometry"])
    if c in ("motorway", "trunk"):
        if x["subclass"] != "link" and not LI.contains(g):
            h = g.intersection(CLIP)
            if not h.is_empty: hw.append((h, name(x)))
        continue
    if c not in R: continue
    ok, ow, yes = access(x); nm = name(x)
    if not ok: continue
    if c in ("path", "footway", "track", "pedestrian") and not yes: continue
    if c == "service" and not (yes or (nm and x["subclass"] is None)): continue
    if c == "footway" and x["subclass"] in ("sidewalk", "crosswalk") and not yes: continue
    b = g.bounds
    if b[0] < W or b[1] < S or b[2] > E or b[3] > N: continue
    if b[0] < -73.915 and b[1] < 41.15: continue           # the Hudson's far shore, until the river bends west
    if b[0] < -73.900 and b[1] < 40.880: continue          # keep out of Manhattan
    sp = 0
    for s in x["speed_limits"] or []:
        m = s.get("max_speed") or {}
        if m.get("value"): sp = max(sp, m["value"] if m.get("unit") == "mph" else round(m["value"] * .621))
    sf = {s["value"] for s in x["road_surface"] or []}
    unp = bool(sf & {"unpaved", "dirt", "gravel"})
    if not sf and (c == "track" or (c == "path" and not re.search("pathway|greenway|trailway|riverwalk|promenade|boardwalk", nm, re.I))): unp = True
    if not sf and re.search(r"\b(trail|loop|aqueduct)\b", nm, re.I) and c in ("path", "footway"): unp = True
    segs.append(dict(g=g, c=c, k=R[c], n=nm, ow=ow, sp=sp, unp=unp, link=x["subclass"] == "link", con=x["connectors"]))
print("rideable segments", len(segs), "highways", len(hw))

# ---------- split at shared connectors ----------
use_n = Counter(c["connector_id"] for s in segs for c in s["con"])
raw = []
for s in segs:
    L = s["g"].length; cs = sorted({(c["at"], c["connector_id"]) for c in s["con"]})
    cut = [c for i, c in enumerate(cs) if i in (0, len(cs) - 1) or use_n[c[1]] > 1]
    xy = np.array(s["g"].coords)
    m = np.concatenate([[0], np.cumsum([hav(xy[i], xy[i + 1]) for i in range(len(xy) - 1)])]); T = m[-1]
    if T <= 0: continue
    at = lambda f: (np.interp(f * T, m, xy[:, 0]), np.interp(f * T, m, xy[:, 1]))
    for (a, ia), (b, ib) in zip(cut, cut[1:]):
        if b - a <= 0: continue
        mid = [tuple(p) for p, q in zip(xy, m) if a * T + .01 < q < b * T - .01]
        raw.append((ia, ib, [at(a), *mid, at(b)], s))
# beyond the core, cul-de-sacs only cost download: peel them off until every road goes somewhere
far = lambda c: not any(CORE[0] <= x <= CORE[2] and CORE[1] <= y <= CORE[3] for x, y in (c[0], c[-1]))
while True:
    n_at = Counter(i for a, b, _, _ in raw for i in (a, b)); keep = [r for r in raw if not (far(r[2]) and (n_at[r[0]] < 2 or n_at[r[1]] < 2 or (r[0] == r[1])))]
    if len(keep) == len(raw): break
    raw = keep
# merge degree-2 chains that share attributes
key = lambda s: (s["k"], s["c"] in ("cycleway", "path", "footway"), s["n"], s["ow"], s["sp"], s["unp"], s["link"])
adj = defaultdict(set)
E_ = {i: [a, b, c, s] for i, (a, b, c, s) in enumerate(raw)}
for i, (a, b, c, s) in E_.items(): adj[a].add(i); adj[b].add(i)
for n_ in list(adj):
    e = list(adj[n_])
    if len(e) != 2 or e[0] == e[1]: continue
    p, q = E_[e[0]], E_[e[1]]
    if key(p[3]) != key(q[3]) or p[0] == p[1] or q[0] == q[1]: continue
    ow = p[3]["ow"]
    if ow:                                     # only join head to tail
        if p[1] == n_ and q[0] == n_: pass
        elif q[1] == n_ and p[0] == n_: p, q, e = q, p, e[::-1]
        else: continue
        a, b, c = p[0], q[1], p[2] + q[2][1:]
    else:
        pc = p[2] if p[1] == n_ else p[2][::-1]; qc = q[2] if q[0] == n_ else q[2][::-1]
        a = p[0] if p[1] == n_ else p[1]; b = q[1] if q[0] == n_ else q[0]; c = pc + qc[1:]
    if a == b: continue
    if sum(hav(c[i], c[i + 1]) for i in range(len(c) - 1)) > 1500: continue
    E_[e[0]] = [a, b, c, p[3]]; del E_[e[1]]; adj[b].discard(e[1]); adj[a].discard(e[1]); adj[a].add(e[0]); adj[b].add(e[0]); del adj[n_]
ids = {n_: i for i, n_ in enumerate({x for e in E_.values() for x in e[:2]})}
ed = [(ids[a], ids[b], c, s) for a, b, c, s in E_.values()]
_, comp = connected_components(coo_matrix((np.ones(len(ed)), ([e[0] for e in ed], [e[1] for e in ed])), shape=(len(ids),) * 2), directed=False)
main = Counter(comp).most_common(1)[0][0]; ed = [e for e in ed if comp[e[0]] == main]
print("edges", len(ed), "nodes", len({x for e in ed for x in e[:2]}))

# ---------- what each road is like ----------
pl = [(x, wkb.loads(x["geometry"])) for x in rd("place", ["names", "basic_category", "confidence", "operating_status", "geometry"])]
busy = [to_m(g) for x, g in pl if (x["confidence"] or 0) > .75 and x["operating_status"] != "permanently_closed"]
bt = STRtree(busy)
lines = [to_m(LineString(e[2])) for e in ed]

print("roads traced")
infra = rd("infrastructure", ["class", "names", "geometry"])
sig = STRtree([to_m(wkb.loads(x["geometry"]).centroid) for x in infra if x["class"] == "traffic_signals"])
nid, nodes, out, names, nmi = {}, [], [], [""], {"": 0}
def node(i, p):
    if i not in nid:
        nid[i] = len(nodes); q = to_m(Point(p)); nodes.append([round(p[1], 5), round(p[0], 5), int(len(sig.query(q, "dwithin", 24)) > 0)])
    return nid[i]
class Tiles:
    """A huge outline cut into 1 km squares, so each road only meets the piece beside it."""
    def __init__(self, g, step=1000.):
        self.p = []; stack = [g]
        while stack:
            q = stack.pop(); x0, y0, x1, y1 = q.bounds if not q.is_empty else (0, 0, 0, 0)
            if q.is_empty: continue
            if max(x1 - x0, y1 - y0) <= step: self.p += [a for a in getattr(q, "geoms", [q]) if a.geom_type == "Polygon"]; continue
            if x1 - x0 > y1 - y0: m = (x0 + x1) / 2; halves = (x0, y0, m, y1), (m, y0, x1, y1)
            else: m = (y0 + y1) / 2; halves = (x0, y0, x1, m), (x0, m, x1, y1)
            stack += [shapely.clip_by_rect(q, *h) for h in halves]
        self.t = STRtree(self.p)
    def along(self, l): return sum(l.intersection(self.p[i]).length for i in self.t.query(l, "intersects"))
wbuf, tbuf, gbuf = (Tiles(g) for g in (big_water.buffer(130).simplify(15), tidal.buffer(160).simplify(15), green.buffer(22).simplify(6)))
share = lambda l, a: min(1., a.along(l) / l.length) if l.length else 0
for (a, b, c, s), l in zip(ed, lines):
    L = l.length; q = to_ll(l.simplify(3.))
    n_s = max(1, round(L / 90)); el = [elev(*to_ll(l.interpolate(t / n_s, normalized=True)).coords[0]) for t in range(n_s + 1)]
    d = round(el[0] * 10); de = [d] + [round(el[i + 1] * 10) - round(el[i] * 10) for i in range(n_s)]
    if s["n"] not in nmi: nmi[s["n"]] = len(names); names.append(s["n"])
    fl = (1 if s["k"] == 0 else 0) | (2 if s["unp"] else 0) | (4 if s["ow"] == 1 else 8 if s["ow"] == -1 else 0) | (16 if s["c"] == "service" else 0) | (32 if s["link"] else 0)
    b_ = min(9, round(len(bt.query(l, "dwithin", 45)) / max(L, 60) * 100 * 1.6))
    out.append([node(a, c[0]), node(b, c[-1]), round(L), s["k"], fl, s["sp"], nmi[s["n"]],
                round(max(share(l, tbuf), share(l, wbuf) * .5) * 9), round(share(l, gbuf) * 9), b_, enc_line(q.coords), enc(de)])

# ---------- places worth stopping at ----------
COFFEE = {"coffee_shop", "cafe"}; stops, seen = [], []
nt = STRtree([to_m(Point(n[1], n[0])) for n in nodes])
def add(kind, nm, g, conf):
    q = to_m(g); i = int(nt.nearest(q)); d = q.distance(nt.geometries[i])
    if d > 160 or any(k == kind and q.distance(p) < 45 for k, p in seen): return
    seen.append((kind, q)); stops.append([kind, nm, round(g.y, 5), round(g.x, 5), i])
for x, g in sorted(pl, key=lambda t: -(t[0]["confidence"] or 0)):
    if not name(x) or x["operating_status"] == "permanently_closed" or LI.contains(g): continue
    if x["basic_category"] in COFFEE and x["confidence"] > .93 and not re.search(r"internet|cyber|hookah|catering", name(x), re.I): add("c", name(x), g, 1)
for x in use + land:                            # named parks and beaches, by their nearest road
    g = wkb.loads(x["geometry"])
    if name(x) and g.area > 0 and not re.search(r"\bclub\b|yacht|school|property|playground|pool|tennis|athletic|civic", name(x), re.I) and not LI.contains(g.centroid):
        m = to_m(g).area
        if x["class"] == "beach" or (x["class"] in ("park", "nature_reserve", "state_park") and m > 25000):
            p = g.representative_point(); q = to_m(g); i = min(nt.query(q, "dwithin", 60), key=lambda i: nt.geometries[i].distance(q.centroid), default=None)
            if i is not None and not any(s[1] == name(x) for s in stops):
                stops.append(["b" if x["class"] == "beach" else "p", name(x), round(p.y, 5), round(p.x, 5), int(i)])
for x in infra:                                 # named viewpoints and lighthouses
    if x["class"] in ("viewpoint", "lighthouse") and name(x):
        g = wkb.loads(x["geometry"]).centroid
        if W < g.x < E and S < g.y < N and not LI.contains(g): add("v", name(x), g, 1)
for x, g in pl:
    if x["basic_category"] == "lighthouse" and name(x) and W < g.x < E and S < g.y < N and not LI.contains(g): add("v", name(x), g, 1)
print("stops", Counter(s[0] for s in stops), "names", len(names))

rec = lambda L: "[\n" + ",\n".join(json.dumps(x, separators=(",", ":"), ensure_ascii=False) for x in L) + "\n]"
with open(f"{OUT}/roads.json", "w") as f:
    f.write('{"nodes":' + json.dumps(nodes, separators=(",", ":")) + ',\n"names":' + json.dumps(names, ensure_ascii=False) + ',\n"edges":' + rec(out) + ',\n"stops":' + rec(stops) + "}")

# ---------- drawn layers ----------
def rings(g, tol, amin):
    o = []
    g = g.simplify(tol)
    for p in getattr(g, "geoms", [g]):
        if p.geom_type != "Polygon" or p.area < amin: continue
        p = to_ll(p); o.append([enc_line(r.coords) for r in [p.exterior, *[i for i in p.interiors if to_m(shapely.Polygon(i)).area > amin]]])
    return o
lab = []
for x in rd("division"):
    g = wkb.loads(x["geometry"])
    if x["subtype"] not in ("locality", "neighborhood", "macrohood") or not CLIP.contains(g): continue
    n_ = re.sub(r"^(Village of |Town/Village of |Town of )", "", name(x))
    if re.search("^The Bronx$|District|Community Board|Estates|Lambert|Plaza", n_): continue
    lab.append([{"city": 1, "town": 2, "village": 2, "hamlet": 3}.get(x["class"], 3 if x["subtype"] == "macrohood" else 4), n_, round(g.y, 5), round(g.x, 5)])
lab = [l for i, l in enumerate(sorted(lab)) if not any(m[1] == l[1] and hav(m[3:1:-1], l[3:1:-1]) < 5000 for m in sorted(lab)[:i])]
wl = []
for x in water:
    if name(x) and x["subtype"] in ("lake", "pond", "reservoir", "physical", "ocean", "water", "river"):
        g = wkb.loads(x["geometry"]).intersection(CLIP)
        if g.is_empty or x["class"] == "cape" : continue
        ar = to_m(g).area
        if ar > 60000 or (x["class"] in ("bay", "strait") and g.geom_type == "Point"):
            p = g.representative_point(); wl.append([name(x), round(p.y, 5), round(p.x, 5), round(math.sqrt(ar))])
gl = [[s[1], s[2], s[3]] for s in stops if s[0] == "p"]
hwl = [[enc_line(p.simplify(.00006).coords), n_] for h, n_ in hw for p in getattr(h, "geoms", [h]) if p.geom_type == "LineString"]
json.dump(dict(water=rings(all_water, 7, 2500), green=rings(green, 9, 9000), beach=rings(beach, 5, 800), highways=hwl, towns=lab, waters=wl, parks=gl),
          open(f"{OUT}/map.json", "w"), separators=(",", ":"), ensure_ascii=False)
