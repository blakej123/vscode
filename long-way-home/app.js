/* Long Way Home — interface. Views are plain functions that return HTML; clicks are routed by data-act. */
{
const $ = s => document.querySelector(s), MI = 1609.344, FT = 3.28084, VILLAGE = { lat: 40.9325, lon: -73.7570 };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const mi = (m, d = 1) => { const v = m / MI; return v >= 99.95 ? Math.round(v).toLocaleString() : v.toFixed(d); };
const ft = m => Math.round(m * FT / 10) * 10;
const dur = ms => { const t = Math.round(ms / 60000), h = Math.floor(t / 60); return h ? `${h} h ${String(t % 60).padStart(2, '0')}` : `${t} min`; };
const clockT = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0'); return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`; };
const hm = d => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = d => { const a = new Date(d), n = new Date(), k = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5); return k === 0 ? 'Today' : k === 1 ? 'Yesterday' : k > 0 && k < 7 ? a.toLocaleDateString([], { weekday: 'long' }) : a.toLocaleDateString([], { month: 'short', day: 'numeric', ...(a.getFullYear() !== n.getFullYear() && { year: 'numeric' }) }); };
const feet = m => { const f = m * FT; return f < 1000 ? `${Math.max(50, Math.round(f / 50) * 50)} ft` : `${(m / MI).toFixed(1)} mi`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const wide = matchMedia('(min-width:900px)'), dark = matchMedia('(prefers-color-scheme:dark)');

const MOODS = [['water', 'By the water'], ['quiet', 'Extra quiet'], ['green', 'Shady'], ['path', 'Car-free paths'], ['coffee', 'Coffee stop'], ['flat', 'Flat'], ['hills', 'Hilly'], ['fresh', 'New roads']];
const TRAIT = { quiet: 'Quiet streets', water: 'Water views', green: 'Parks and trees', path: 'Car-free paths', hills: 'Climbing', flow: 'Few turns and lights', fresh: 'New roads' };
const GOOD = ['Quiet', 'Water views', 'Shady & green', 'Car-free path', 'Good climbs', 'Nice flow', 'Somewhere new'];
const BAD = ['Too much traffic', 'Too hilly', 'Too flat', 'Stop and go', 'Rough road', 'Same old roads', 'Too long', 'Too short'];
const STARS = ['', 'Not again', 'Meh', 'Decent', 'Really good', 'One of the best'];
const TURN = { left: ['turn', 'flip', 'Turn left'], right: ['turn', '', 'Turn right'], 'slight left': ['slight', 'flip', 'Bear left'], 'slight right': ['slight', '', 'Bear right'], straight: ['straight', '', 'Continue'], uturn: ['uturn', '', 'Turn around'], start: ['straight', '', 'Head out'], finish: ['flag', '', 'Finish'] };

const ui = Store.ls.get('ui', {});
const S = { view: '', miles: ui.miles || 0, moods: new Set(ui.moods || []), start: null, via: null, areas: ui.areas || [], areasOn: !!ui.areasOn, areasOpen: false, places: [], need: null, seed: ui.seed || Math.floor(Math.random() * 900) + 1, routes: [], sel: 0, seen: [], busy: false, route: null, past: null, pending: Store.ls.get('pending', null), draw: [], drawn: null, taste: null, rec: null, live: null, ready: false, stops: false, heat: false, segs: [], ver: '' };
const keepUI = () => Store.ls.set('ui', { miles: S.miles, moods: [...S.moods], seed: S.seed, areas: S.areas, areasOn: S.areasOn });
const FAR = 100, NEAR = 3, picked = () => S.areasOn ? S.areas : [];
let map, roadsRaw, mapRaw, geo = null;

/* ---------- online copy ---------- */
const cloud = Cloud({ store: Store, ls: Store.ls, onchange: () => { const e = $('#cl'), u = $('#up'); if (e) e.innerHTML = cloudLine(); if (u && S.pending) u.textContent = savedLine(S.pending); } }), canCloud = () => !self.claude && Store.mode === 'local';
const cloudGo = () => { if (S.ready && canCloud()) cloud.sync(); }; addEventListener('online', cloudGo); document.addEventListener('visibilitychange', cloudGo);
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${day(t).toLowerCase() === 'today' ? 'today' : day(t)}, ${hm(t)}`; };
function cloudLine() { const n = cloud.waiting(), w = n ? `${plural(n, 'ride')} waiting. ` : ''; return { busy: 'Uploading…', offline: `${w}No connection. It uploads by itself when there is one.`, signin: `${w}<b>Sign in again to keep uploading.</b>`, error: `${w}<b>Upload isn't working.</b> ${esc(cloud.note)}`, part: `<b>${esc(cloud.note)}</b> Everything else is online.` }[cloud.state] || (cloud.at ? `Everything is uploaded. Last checked ${ago(cloud.at)}.` : 'Starting…'); }
const savedLine = p => !cloud.who() || !canCloud() ? 'Your ride is saved. Anything you add here saves by itself.' : cloud.has('rides/' + p.id) ? 'Your ride is saved and uploaded. Anything you add here saves by itself.' : "Your ride is saved, and uploads when there's signal. Anything you add here saves by itself.";

/* ---------- engine bridge ---------- */
const Work = (() => {
  let w, n = 0; const wait = new Map(); let local = null;
  const get = u => u.endsWith('roads.json') && roadsRaw ? roadsRaw : u.endsWith('map.json') && mapRaw ? mapRaw : fetch(u).then(r => r.json());
  const fall = () => { if (local) return; local = makeOps(Engine, async u => get(u)); w = null; const p = [...wait.values()]; wait.clear(); p.sort((a, b) => a.n - b.n).reduce((q, x) => q.then(async () => { try { x.ok(await local[x.op](x.arg)); } catch (e) { x.no(e); } }), Promise.resolve()); };
  try { w = new Worker('worker.js'); w.onmessage = e => { const p = wait.get(e.data.id); if (!p) return; wait.delete(e.data.id); e.data.err ? p.no(new Error(e.data.err)) : p.ok(e.data.ok); }; w.onerror = e => { e.preventDefault(); fall(); }; } catch { local = null; setTimeout(fall); }
  return (op, arg = {}) => new Promise((ok, no) => { if (local) return void (async () => { try { ok(await local[op](arg)); } catch (e) { no(e); } })(); const id = ++n; wait.set(id, { ok, no, op, arg, n: id }); if (w) w.postMessage({ id, op, arg }); });
})();

/* ---------- small helpers ---------- */
const cfg = () => ({ goal: 0, hills: 'some', paved: true, voice: true, over: true, reroute: true, ...(Store.get('settings', 'main') || {}) });
const rides = () => Store.list('rides').sort((a, b) => b.date - a.date);
const home = () => cfg().home || { ...VILLAGE, label: 'Larchmont village' };
const from = () => S.start || home();
const pace = () => Stats.pace(rides());
const minutes = (m, up) => pace().minutesFor(m, up || 0);
let toastT, toastAt = 0; const toastOff = () => { clearTimeout(toastT); $('#toast').className = ''; }; function toast(msg, act, fn) { const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${act ? `<button>${esc(act)}</button>` : ''}`; t.className = 'on'; toastAt = Date.now(); if (act) t.querySelector('button').onclick = () => { t.className = ''; fn(); }; clearTimeout(toastT); toastT = setTimeout(() => t.className = '', act ? 7000 : 4200); }
const go = h => { if (location.hash === '#' + h) show(); else location.hash = h; };
const fail = e => toast(e && e.message && !/^\w+_/.test(e.message) ? e.message : "That didn't save. Try again in a moment.");
const starRow = (n, act, id = '') => `<div class="stars" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map(i => `<button type="button" role="radio" aria-checked="${n === i}" aria-label="${plural(i, 'star')}, ${STARS[i]}" class="${i <= n ? 'on' : ''}" data-act="${act}" data-n="${i}" data-id="${esc(id)}">${ic('star')}</button>`).join('')}</div>`;
const mini = n => n ? `<span class="mini" aria-label="${plural(Number(n) || 0, 'star')}">${ic('star')}${Number(n) || ''}</span>` : '<span class="mini none">Not rated</span>';

/* elevation shape; the detailed one is scrubbable and moves a dot on the map */
function profPath(p, w, h, pad = 4) { if (!p || p.d.length < 2) return ''; const D = p.d[p.d.length - 1] || 1, lo = Math.min(...p.z), hi = Math.max(lo + 25, ...p.z); return p.d.map((d, i) => `${i ? 'L' : 'M'}${(d / D * w).toFixed(1)} ${(h - pad - (p.z[i] - lo) / (hi - lo) * (h - 2 * pad)).toFixed(1)}`).join(''); }
const profMini = p => { const d = profPath(p, 300, 40); return d ? `<svg class="pmini" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="${d}L300 40L0 40Z"/><path class="l" d="${d}"/></svg>` : ''; };
const profBig = p => p && p.d.length > 1 ? `<figure class="prof"><figcaption><span>Elevation</span><output></output></figcaption><div tabindex="0" role="slider" aria-label="Move along the route" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><svg></svg></div></figure>` : '';
function wireProf(root, p, line) {
  const f = root.querySelector('.prof'); if (!f || !p) return; const box = f.querySelector('div'), svg = f.querySelector('svg'), out = f.querySelector('output'), pts = Engine.decodeLine(line), cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Engine.dist(pts[i - 1], pts[i]));
  const D = p.d[p.d.length - 1], lo = Math.min(...p.z), hi = Math.max(...p.z); let at = 0;
  const draw = () => { const w = box.clientWidth, h = 96, d = profPath(p, w, h, 8); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); const st = D / MI > 24 ? 10 : D / MI > 11 ? 5 : D / MI > 5 ? 2 : 1; let g = ''; for (let m = st; m < D / MI - st * .3; m += st) g += `<path class="g" d="M${m * MI / D * w} 0V${h}"/><text x="${m * MI / D * w + 4}" y="${h - 5}">${m} mi</text>`; svg.innerHTML = `${g}<path class="a" d="${d}L${w} ${h}L0 ${h}Z"/><path class="l" d="${d}"/><path class="c" d=""/>`; };
  const move = t => { at = Math.max(0, Math.min(1, t)); const d = at * D; let i = p.d.findIndex(x => x >= d); if (i < 0) i = p.d.length - 1; const w = box.clientWidth; svg.querySelector('.c').setAttribute('d', `M${at * w} 0V96`); out.textContent = `Mile ${(d / MI).toFixed(1)}, ${Math.round(p.z[i] * FT)} ft`; box.setAttribute('aria-valuenow', Math.round(at * 100)); const L = at * cum[cum.length - 1]; let j = cum.findIndex(x => x >= L); if (j < 1) j = 1; const k = (L - cum[j - 1]) / (cum[j] - cum[j - 1] || 1); map.setCursor([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * k, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * k]); };
  const idle = () => { out.textContent = `${Math.round(lo * FT)} to ${Math.round(hi * FT)} ft`; map.setCursor(null); const c = svg.querySelector('.c'); if (c) c.setAttribute('d', ''); };
  const ro = new ResizeObserver(draw); ro.observe(box); draw(); idle();
  const pt = e => { const r = box.getBoundingClientRect(); move((e.clientX - r.left) / r.width); };
  box.onpointerdown = e => { box.setPointerCapture(e.pointerId); pt(e); }; box.onpointermove = pt; box.onpointerup = box.onpointercancel = e => { if (e.pointerType !== 'mouse') idle(); }; box.onpointerleave = idle; box.onblur = idle;
  box.onkeydown = e => { const k = { ArrowRight: .02, ArrowLeft: -.02 }[e.key]; if (k) { e.preventDefault(); move(at + k); } };
}
const terrain = r => { const f = r.up * FT / (r.meters / MI); return f < 28 ? 'Flat' : f < 52 ? 'Gently rolling' : f < 78 ? 'Rolling' : 'Hilly'; };
function facts(r) {                                // the two or three true things worth saying about a loop
  const f = r.feat, o = []; if (!f) return o; const T = S.taste;
  if (r.stop) o.push(`Coffee at ${r.stop.name}`);
  if (f.path * r.meters > 1200) o.push(`${mi(f.path * r.meters)} mi car-free`);
  if (f.water > .13) o.push(`${Math.round(f.water * 100)}% by the water`);
  if (f.green > .3) o.push(`${Math.round(f.green * 100)}% along parks and woods`);
  if (rides().length > 1 && f.fresh > .6) o.push(`${Math.round(f.fresh * 100)}% new to you`);
  if (!o.length && f.quiet > .72) o.push('Mostly back streets');
  o.push(terrain(r)); return o.slice(0, 3);
}
function why(r) {
  const T = S.taste; if (!T || T.count < 2 || !r.pred) return ''; const best = Object.entries(r.pred.parts).filter(([k, v]) => v > .08 && Math.abs(T.w[k] - T.prior[k]) > .04 && (k !== 'hills' || true)).sort((a, b) => b[1] - a[1])[0]; if (!best) return '';
  const k = best[0]; return k === 'hills' ? (T.w.hills > 0 ? 'You rate climbs well' : 'You prefer it flatter') : { quiet: 'You rate quiet rides higher', water: 'You rate water views higher', green: 'You like the leafy ones', path: 'You like car-free paths', flow: 'You like rides that flow', fresh: 'You like new ground' }[k];
}
function safe(r) { const s = r.safety; if (!s) return ''; const w = s.worst && s.worst[0]; return s.grade === 'A' || !w ? '<span class="safe a">Looks calm the whole way</span>' : `<span class="safe ${s.grade.toLowerCase()}">${mi(Math.max(w.meters, 161))} mi on busier ${esc(w.name || 'road')}</span>`; }

/* ---------- views ---------- */
const V = {};
V.ride = {
  size: 'half', html() {
    const n = Stats.nextStep(rides(), Date.now()), has = !cfg().home;
    return `<button class="free" data-act="free">${ic('play')}<b>Just ride</b><span>No route, just ${geo ? 'tracking' : 'a timer'}</span></button>
    ${has ? `<button class="notice" data-act="welcome">${ic('home')}<span><b>Set your starting point</b>Until then, loops start in Larchmont village.</span></button>` : ''}
    <h2 class="or">Or find me a loop</h2>
    <div class="dial"><h1><label for="miles"><output id="mi-n">${S.miles}</output> miles</label></h1><div class="nudge"><button data-act="nudge" data-n="-1" aria-label="One mile less">&minus;</button><button data-act="nudge" data-n="1" aria-label="One mile more">+</button></div><p id="mi-t"></p></div>
    <input type="range" id="miles" min="${NEAR}" max="${FAR}" step="1" value="${S.miles}" aria-label="Ride length in miles">
    ${Math.round(n.meters ? n.meters / MI : n.miles) !== S.miles ? `<button class="hint" data-act="usenext" data-n="${Math.round(n.miles || n.meters / MI)}">Try ${Math.round(n.miles || n.meters / MI)} miles. <span>${esc(n.reason)}</span></button>` : ''}
    <div class="chips scroll" id="moods">${MOODS.map(([k, l]) => `<button data-act="mood" data-k="${k}" aria-pressed="${S.moods.has(k)}">${l}</button>`).join('')}</div>
    <div id="areas">${areasHtml()}</div>
    <div class="rows spotrow"><button data-act="pick" data-k="via">${ic('pin')}<span>${S.via ? `Ride to<b>${esc(S.via.label)}</b>` : '<b>Ride to a spot</b>Drop a pin and it loops back from there'}</span><em>${S.via ? 'Change' : 'Drop pin'}</em></button>${S.via ? '<button class="rm" data-act="setvia" aria-label="Remove the pin">&times;</button>' : ''}</div>
    <p id="thin" class="sub" hidden></p>
    <div id="cards" class="cards"></div>
    <div class="rows">
      <button data-act="pick" data-k="start">${ic(S.start ? 'pin' : 'home')}<span>Start from<b>${esc(from().label || 'Home')}</b></span><em>Change</em></button>
    </div>
    <div class="duo"><button data-act="draw">${ic('pin')}Draw my own route</button></div>
    ${Store.list('saved').length ? `<h2>Saved loops</h2><div class="list">${Store.list('saved').sort((a, b) => b.at - a.at).map(r => `<button data-act="saved" data-id="${esc(r.id)}">${MapView.glyph(r.line, 46)}<span><b>${esc(r.name)}</b>${mi(r.meters)} mi, ${ft(r.up)} ft up</span></button>`).join('')}</div>` : ''}`;
  }, enter() { times(); cards(); loadPlaces(); if (!S.routes.length && !S.busy) find(); else paint(true); }
};
function times() { const t = $('#mi-t'); if (!t) return; const m = S.miles * MI, ms = minutes(m, m * .009) * 6e4, now = Date.now(), end = now + ms, sun = Stats.sun(home().lat, home().lon, new Date()); let s = `About ${dur(ms)}, home by ${hm(end)}`; const h = new Date().getHours(); if (now > sun.set || h < 5) s = `About ${dur(ms)}. It's dark out now`; else if (end > sun.set - 12e5) { const lv = sun.set - 12e5 - ms; s = lv > now ? `About ${dur(ms)}. Leave by ${hm(lv)} to beat sunset` : `About ${dur(ms)}. Sunset is ${hm(sun.set)}, so take lights`; } t.textContent = s; $('#mi-n').textContent = S.miles; $('#miles').style.setProperty('--f', (S.miles - NEAR) / (FAR - NEAR)); }
/* ---------- areas to ride through ---------- */
function areasHtml() {
  const n = S.areas.length, has = a => S.areas.some(b => b.name === a.name);
  return `<button class="tog" role="switch" aria-checked="${S.areasOn}" data-act="areason"><span><b>Ride through certain areas</b>${S.areasOn ? 'Every loop goes through all the ones you pick' : n ? esc(S.areas.map(a => a.name).join(', ')) + ', turned off' : 'Purchase, Rye, Greenwich and more'}</span><i></i></button>${S.areasOn ? `
    ${n ? `<div class="chips picked">${S.areas.map(a => `<button data-act="areaoff" data-k="${esc(a.name)}" aria-label="Remove ${esc(a.name)}">${esc(a.name)}<span aria-hidden="true">&times;</span></button>`).join('')}</div>` : ''}
    <button class="drop" data-act="areasopen" aria-expanded="${S.areasOpen}" aria-controls="alist">${n ? 'Add or change areas' : 'Choose areas'}</button>
    ${S.areasOpen ? `<div class="alist" id="alist"><input id="aq" type="search" placeholder="Find a town" aria-label="Find a town" autocomplete="off" value="${esc(S.aq || '')}"><div id="ahits">${areaRows(has)}</div><button class="go wide" data-act="areasopen">Done</button></div>` : ''}` : ''}`;
}
function areaRows(has = a => S.areas.some(b => b.name === a.name)) {
  const q = (S.aq || '').trim().toLowerCase(), L = S.places.filter(a => !q || a.name.toLowerCase().includes(q)); if (!L.length) return `<p class="sub">${S.places.length ? 'No town by that name on this map.' : 'Loading towns…'}</p>`;
  return [['Close by', 0, 5], ['5 to 10 miles away', 5, 10], ['10 to 20 miles away', 10, 20], ['Farther out', 20, 99]].map(([t, lo, hi]) => { const g = L.filter(a => a.miles >= lo && a.miles < hi); return g.length ? `<h4>${t}</h4>${g.map(a => `<button role="checkbox" aria-checked="${has(a)}" data-act="area" data-k="${esc(a.name)}"><i></i><span>${esc(a.name)}</span><em>${a.miles.toFixed(0)} mi</em></button>`).join('')}` : ''; }).join('');
}
async function loadPlaces() { const f = from(), k = f.lat + ',' + f.lon; if (S.placesAt === k) return; const l = await Work('areas', { lat: f.lat, lon: f.lon }).catch(() => null); if (!l) return; S.placesAt = k; S.places = l; const e = $('#ahits'); if (e) e.innerHTML = areaRows(); }
function drawAreas() { const b = $('#areas'); if (!b) return; const l = $('#ahits'), y = l ? l.scrollTop : 0, a = document.activeElement, f = a && b.contains(a) && a.dataset.act ? [a.dataset.act, a.dataset.k] : null; b.innerHTML = areasHtml(); const m = $('#ahits'); if (m) m.scrollTop = y; if (f) { const e = [...b.querySelectorAll('[data-act]')].find(x => x.dataset.act === f[0] && x.dataset.k === f[1]); if (e) e.focus({ preventScroll: true }); } }
function areasChanged() { keepUI(); drawAreas(); S.seen = []; find(); }
const listOf = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const ROLE = { best: 'Best match', alt: 'Also good', wild: 'Something different' };
const THIN = { water: ['waterfront', r => r.feat.water > .13], path: ['car-free path', r => r.feat.path * r.meters > 1200], green: ['park or woods', r => r.feat.green > .3] };
function thin() { if (S.busy || !S.routes.length) return ''; const w = Object.keys(THIN).filter(k => S.moods.has(k) && !S.routes.some(r => r.feat && THIN[k][1](r))).map(k => THIN[k][0]); return w.length ? `Not much ${w.join(' or ')} within reach at ${S.miles} miles. These come closest.` : ''; }
function noneHtml() {
  const a = picked().map(x => x.name).concat(S.via ? [S.via.label] : []);
  if (S.need) return `<div class="card none"><h3>That needs about ${S.need} miles</h3><p>${S.need <= FAR ? `${esc(listOf(a))} and back won't fit in ${S.miles}.` : `${esc(listOf(a))} in one ride is past the ${FAR}-mile limit. Take one off the list.`}</p>${S.need <= FAR ? `<button class="go" data-act="usenext" data-n="${Math.min(FAR, S.need + 1)}">Make it ${Math.min(FAR, S.need + 1)} miles</button>` : ''}</div>`;
  return `<div class="card none"><h3>No good loop fits that</h3><p>${a.length ? `The calmer roads through ${esc(listOf(a))} don't make a loop this long. Try a few more miles.` : 'Try a different length or fewer options.'}</p></div>`;
}
function cards() {
  const c = $('#cards'); if (!c) return; c.setAttribute('aria-busy', S.busy); { const t = thin(), e = $('#thin'); e.hidden = !t; e.textContent = t; }
  if (!S.routes.length) { c.innerHTML = S.busy || !S.ready ? [1, 2].map(() => '<div class="card ghost"><i></i><i></i><i></i></div>').join('') : noneHtml(); return; }
  c.innerHTML = S.routes.map((r, i) => `<article class="card ${i === S.sel ? 'sel' : ''}" data-act="card" data-i="${i}">
    <header><span>${r.role === 'best' && !(S.taste && S.taste.count > 1) ? 'Top pick' : ROLE[r.role] || ''}</span>${S.taste && S.taste.count > 1 ? `<span class="pred" title="Predicted from your ratings">${ic('star')}${r.pred.stars.toFixed(1)}<small> for you</small></span>` : ''}</header>
    <h3>${esc(r.name)}</h3>
    <p class="nums"><b>${mi(r.meters)}</b> mi <b>${dur(minutes(r.meters, r.up) * 6e4)}</b> <b>${ft(r.up)}</b> ft up</p>
    ${profMini(r.prof)}<p class="facts">${esc(facts(r).join(', '))}</p><p class="low">${safe(r)}${why(r) ? `<span>${esc(why(r))}</span>` : ''}</p>
    <footer><button class="go" data-act="start" data-i="${i}">${ic('play')}Start</button><button data-act="open" data-i="${i}">Look closer</button></footer></article>`).join('') + `<article class="card more"><button data-act="shuffle">${ic('dice')}<b>Three more</b><span>Same length, different roads</span></button></article>`;
  let t; c.onscroll = () => { clearTimeout(t); t = setTimeout(() => { if (wide.matches || S.view !== 'ride') return; const k = [...c.children], x = c.scrollLeft + c.clientWidth / 2, i = k.findIndex(e => e.offsetLeft - c.offsetLeft + e.offsetWidth > x); if (i >= 0 && i < S.routes.length && i !== S.sel) pickCard(i, false); }, 90); };
}
function pickCard(i, scroll) { S.sel = i; document.querySelectorAll('.card').forEach((e, j) => e.classList.toggle('sel', j === i)); if (scroll) { const e = document.querySelectorAll('.card')[i]; if (e && !wide.matches) $('#cards').scrollTo({ left: e.offsetLeft - $('#cards').offsetLeft - 16, behavior: 'smooth' }); } paint(true); }
function paint(fit) { if (S.view !== 'ride' || !map || S.rec) return; map.showRoutes(S.routes.map((r, i) => ({ id: i, line: r.line, cues: i === S.sel ? r.cues : null, selected: i === S.sel })), { fit }); const s = S.routes[S.sel]; if (s && s.stop && !S.stops) map.showStops([{ kind: 'c', ...s.stop }]); else drawStops(); }
let findT, findN = 0;
function find(o = {}) {
  clearTimeout(findT); if (!S.ready) return; if (S.rec) { if (location.hash !== '#riding') { history.pushState(null, '', '#riding'); toast('Still tracking. Tap Finish when you\'re done.'); } return; } const n = ++findN; S.busy = true; cards();
  findT = setTimeout(async () => {
    const f = from(); let r; try { r = await Work('loops', { lat: f.lat, lon: f.lon, miles: S.miles, moods: [...S.moods], seed: S.seed, via: S.via && { lat: S.via.lat, lon: S.via.lon }, areas: picked().map(a => ({ lat: a.lat, lon: a.lon })), avoidSig: o.more ? S.seen : [], start: S.start }); } catch (e) { console.error(e); r = { routes: [], error: e }; }
    if (n !== findN) return; if (S.fit && r.error === 'short' && r.need < FAR) { S.fit = false; S.miles = r.need + 1; $('#miles') && ($('#miles').value = S.miles); times(); keepUI(); return find({ now: true }); } S.fit = false; S.busy = false; S.need = r.error === 'short' ? r.need : null; if (r.error === 'far') toast("That start is outside the map. It covers Westchester and Putnam, Fairfield County out to Westport and Danbury, and the Bronx.");
    if (!o.more) S.seen = []; S.routes = r.routes || []; S.sel = 0; S.seen = [...S.seen, ...S.routes.map(q => q.edges)].slice(-12); cards(); const c = $('#cards'); if (c) c.scrollLeft = 0; paint(true);
  }, o.now ? 0 : 260);
}

V.route = {
  size: 'half', html() {
    const r = S.route; if (!r) return go('ride'), ''; const f = r.feat || {}, saved = r.id && Store.get('saved', r.id);
    const bars = [['path', 'Car-free path', f.path], ['water', 'By the water', f.water], ['green', 'Parks and woods', f.green], ['main', 'Main roads', f.main]];
    return `${back('ride')}<h1>${esc(r.name)}</h1><p class="nums big"><b>${mi(r.meters)}</b> mi <b>${dur(minutes(r.meters, r.up) * 6e4)}</b> <b>${ft(r.up)}</b> ft up</p>
    <button class="go wide" data-act="start">${ic('play')}Start this ride</button>
    <div class="acts"><button data-act="fly" aria-pressed="false">${ic('play')}Play the loop</button><button data-act="save" aria-pressed="${!!saved}">${ic('save')}${saved ? 'Saved' : 'Save'}</button>${r.arcs && r.ver === S.ver ? `<button data-act="flip">${ic('swap')}Reverse</button>` : ''}<button data-act="did">${ic('log')}I rode this</button></div>
    ${profBig(r.prof)}
    <section class="mix"><h2>What it's like</h2>${bars.map(([k, l, v]) => `<div class="mb ${k}"><span>${l}</span><i><b style="width:${Math.max(v > .005 ? 2 : 0, v * 100)}%"></b></i><em>${mi((v || 0) * r.meters)} mi</em></div>`).join('')}</section>
    ${r.safety ? `<section><h2>Traffic</h2><p>${safe(r)}</p>${r.safety.worst && r.safety.worst.length && r.safety.grade !== 'A' ? `<ul class="worst">${r.safety.worst.slice(0, 4).map(w => `<li><button data-act="see" data-lat="${w.lat}" data-lon="${w.lon}"><b>${esc(w.name || 'Unnamed road')}</b> ${w.meters < 161 ? feet(w.meters) : mi(w.meters) + ' mi'}${w.why ? ', ' + esc(w.why) : ''}</button></li>`).join('')}</ul>` : ''}<p class="fine">An estimate from road type, posted speed limits and how built-up it is. The map has no traffic counts or shoulder widths, so trust your eyes over the app.</p></section>` : ''}
    <section><h2>Turn by turn</h2>${r.cues.length < 3 ? '<p class="sub">This follows the exact line you rode, so there are no turns to call out.</p>' : `<p class="sub">${turnsLine(r)} Tap one to see it on the map.</p>`}<ol class="cues">${cueRows(r)}</ol></section>
    <section class="out"><a target="_blank" rel="noopener" href="${esc(gmaps(r))}">Open in Google Maps</a><button data-act="gpx">Get GPX for a bike computer</button><p class="fine">Google Maps follows the same shape but may swap a street or two.</p></section>`;
  }, enter() { const r = S.route; if (!r) return; map.showRoutes([{ id: 0, line: r.line, cues: r.cues, selected: true }], { fit: true }); drawStops(r.stop && [{ kind: 'c', ...r.stop }]); wireProf($('#view'), r.prof, r.line); }, leave() { flyStop(); stepOff(); }
};
const isTurn = c => !/start|finish|straight/.test(c.t);
const far = m => m < 161 ? feet(m) : mi(m) + ' mi';
function turnsLine(r) { const n = r.cues.filter(isTurn).length, runs = r.cues.slice(0, -1).map((c, i) => [r.cues[i + 1].d - c.d, c.name]).sort((a, b) => b[0] - a[0])[0]; return `${n} turn${n === 1 ? '' : 's'}, about one every ${mi(r.meters / Math.max(1, n))} miles.${runs && runs[1] ? ` The longest stretch is ${mi(runs[0])} miles on ${esc(runs[1])}.` : ''}`; }
function cueRows(r) {
  let n = 0; return r.cues.map((c, i) => { const t = TURN[c.t] || TURN.straight, nx = r.cues[i + 1], k = isTurn(c) ? ++n : '';
    return `<li><button data-act="turn" data-i="${i}"><i class="no">${k}</i>${ic(t[0]).replace('class="ic"', `class="ic ${t[1]}"`)}<span>${t[2]}${c.name ? (c.t === 'start' ? ' on ' : c.t === 'straight' ? ' onto ' : ' on ') + `<b>${esc(c.name)}</b>` : ''}${nx ? `<small>${c.t === 'start' ? 'Ride' : 'Stay on it'} ${far(nx.d - c.d)}</small>` : ''}</span><em>${(c.d / MI).toFixed(1)}</em></button></li>`; }).join('');
}
/* one turn at a time, over the map */
function stepTo(i) {
  const r = S.route; if (!r) return; flyStop(); i = Math.max(0, Math.min(r.cues.length - 1, i)); S.turn = i; const c = r.cues[i], t = TURN[c.t] || TURN.straight, e = $('#step');
  e.innerHTML = `<button data-act="turn" data-i="${i - 1}" aria-label="Previous turn" ${i ? '' : 'disabled'}>${ic('back')}</button><div>${ic(t[0]).replace('class="ic"', `class="ic ${t[1]}"`)}<p><b>${t[2]}</b>${c.name ? esc(c.name) + ', ' : ''}mile ${(c.d / MI).toFixed(1)}</p></div><button data-act="turn" data-i="${i + 1}" aria-label="Next turn" ${i < r.cues.length - 1 ? '' : 'disabled'}>${ic('back')}</button><button data-act="stepoff" aria-label="Close">&times;</button>`; e.hidden = false; document.body.classList.add('stepping');
  if (!wide.matches) sheetTo('peek'); const at = map.latlon(map.sel ? c.d / (r.cues[r.cues.length - 1].d || 1) * map.sel.L : 0) || c.at; map.pick(i); document.querySelectorAll('.cues li').forEach((l, j) => l.classList.toggle('on', j === i)); const li = document.querySelectorAll('.cues li')[i]; if (li) $('#sheet').scrollTop += li.getBoundingClientRect().top - $('#sheet').getBoundingClientRect().top - 40; map.center({ lat: at[0], lon: at[1] }, 16);
}
function stepOff(fit) { const e = $('#step'); if (e.hidden) return; e.hidden = true; document.body.classList.remove('stepping'); map.pick(undefined); document.querySelectorAll('.cues li.on').forEach(l => l.classList.remove('on')); if (fit && S.route) { sheetTo('half'); map.fit(S.route.line); } }
/* a dot rides the loop, so the direction is obvious */
let flyF = 0;
function flyStop() { if (!flyF) return; cancelAnimationFrame(flyF); flyF = 0; map.setCursor(null); const b = $('[data-act=fly]'); if (b) { b.setAttribute('aria-pressed', 'false'); b.innerHTML = ic('play') + 'Play the loop'; } }
function fly() {
  if (flyF) return flyStop(); const r = S.route, R = map.sel; if (!r || !R) return; stepOff(); sheetTo('half'); map.fit(r.line); const b = $('[data-act=fly]'); b.setAttribute('aria-pressed', 'true'); b.innerHTML = ic('pause') + 'Stop'; const T = Math.min(16000, 6000 + r.meters / 12); let t0 = 0;
  const go = t => { if (S.view !== 'route' || map.sel !== R) return flyStop(); t0 = t0 || t; const f = (t - t0) / T; if (f >= 1) return flyStop(); map.setCursor(map.latlon(f * R.L)); flyF = requestAnimationFrame(go); }; flyF = requestAnimationFrame(go);
}
const back = (h, l = 'Back') => `<a class="back" href="#${h}">${ic('back')}${l}</a>`;
function gmaps(r) { const p = Engine.decodeLine(r.line), f = q => q[0].toFixed(5) + ',' + q[1].toFixed(5), w = []; for (let i = 1; i <= 9; i++) w.push(f(p[Math.floor(p.length * i / 10)])); return `https://www.google.com/maps/dir/?api=1&travelmode=bicycling&origin=${f(p[0])}&destination=${f(p[p.length - 1])}&waypoints=${encodeURIComponent(w.join('|'))}`; }

/* ---------- log ---------- */
const BINNED = 'Ride deleted. You can put it back from the Log for 30 days.';
/* Deleting takes three presses: Delete on the ride, then two questions. The answers swap places, so tapping the same spot again keeps the ride. */
function askDel(id, step) {
  const r = Store.get('rides', id); if (!r) return; let d = $('#ask'); if (!d) { d = document.createElement('dialog'); d.id = 'ask'; d.setAttribute('aria-labelledby', 'ask-h'); document.body.append(d); }
  const keep = '<button class="go wide" data-act="delno">Keep it</button>', yes = (act, t) => `<button class="wide" data-act="${act}" data-id="${esc(id)}">${t}</button>`;
  d.innerHTML = step === 1 ? `<h2 id="ask-h">Delete this ride?</h2><p><b>${esc(r.name)}</b><br>${day(r.date)}, ${milesOf(r)}${r.movingMs ? ', ' + dur(r.movingMs) : ''}</p>${keep}${yes('del2', 'Delete')}` : `<h2 id="ask-h">Are you sure?</h2><p>It comes out of your log and your stats. You can put it back from the bottom of the Log for 30 days.</p>${yes('del3', 'Yes, delete it')}${keep}`;
  if (!d.open) d.showModal(); d.querySelector('.go').focus({ preventScroll: true });
}
const askOff = () => { const d = $('#ask'); if (d && d.open) d.close(); };
/* a ride that was being typed in and has no miles yet can't go in the log, so it goes back to the form to be finished */
async function putBack(id, rate) {
  const d = Store.binned('rides').find(x => x.id === id); if (!d) return; const { gone, ...r } = d, far = r.meters > 0 || r.elapsedMs > 0; if (far) try { await Store.restore('rides', id); } catch (e) { return fail(e); }
  S.routes = []; if (rate || !far) { pend(r, false, far); return go('rate'); } show(true); toast(`${r.name} is back in your log.`);
}
const milesOf = r => r.meters > 0 ? mi(r.meters) + ' mi' : 'no miles yet';
const binHtml = () => { const B = Store.binned('rides'); return B.length ? `<section class="bin"><h2>Recently deleted</h2><p class="sub">Kept for 30 days, then gone for good.</p><div class="marks">${B.map(r => `<div><b>${esc(r.name)}<small>${day(r.date)}, ${milesOf(r)}</small></b><button data-act="unbin" data-id="${esc(r.id)}" aria-label="Put back ${esc(r.name)}">Put back</button></div>`).join('')}</div></section>` : ''; };
V.log = {
  size: 'tall', html() {
    const R = rides(), now = Date.now(); if (!R.length) return `<div class="empty"><svg viewBox="0 0 240 120" aria-hidden="true"><path class="r" d="M30 88c-14-30 18-58 52-56s34 22 62 14 66-14 70 14-24 42-62 38-30-18-58-10-54 20-64 0z"/><circle cx="30" cy="88" r="7"/></svg><h1>Your rides will live here</h1><p>Track one with your phone, or add rides you've already done. Rate them and the suggestions get better.</p><button class="go wide" data-act="add">${ic('plus')}Add a past ride</button><a class="plain" href="#ride">Find a loop to ride</a></div>${binHtml()}`;
    const s = Stats.summary(R, now), c = cfg(), wk = Stats.weekly(R, now, 12), top = Math.max(c.goal || 0, ...wk.map(w => w.miles), 5);
    return `<div class="logtop"><h1><b>${s.week.miles.toFixed(1)}</b> miles this week</h1><button class="round" data-act="add" aria-label="Add a ride">${ic('plus')}</button></div>
    <p class="sub">${c.goal ? (s.week.miles >= c.goal ? `Goal of ${c.goal} met.` : `${(c.goal - s.week.miles).toFixed(1)} to go to your goal of ${c.goal}.`) + ' ' : ''}${s.streak && s.streak.current > 1 ? `${s.streak.current} weeks in a row.` : ''}</p>
    <figure class="weeks"><div style="${c.goal ? `--g:${c.goal / top}` : ''}" class="${c.goal ? 'goal' : ''}">${wk.map((w, i) => `<button data-act="wk" data-t="${esc(`Week of ${new Date(w.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}: ${w.miles.toFixed(1)} miles, ${plural(w.rides, 'ride')}`)}" aria-label="${esc(`Week of ${w.label}: ${w.miles.toFixed(1)} miles`)}" class="${i === wk.length - 1 ? 'now' : ''}"><i style="height:${w.miles / top * 100}%"></i></button>`).join('')}</div><div class="xs" aria-hidden="true">${wk.map((w, i) => `<span>${(wk.length - 1 - i) % 3 === 2 ? md(w.start) : ''}</span>`).join('')}</div><figcaption id="wkcap">Miles a week, last 12 weeks${c.goal ? `. Dashed line is your goal of ${c.goal}` : ''}</figcaption></figure>
    <dl class="tiles"><div><dt>This year</dt><dd>${Math.round(s.year.miles).toLocaleString()} mi</dd></div><div><dt>Rides</dt><dd>${s.year.rides}</dd></div><div><dt>Climbed</dt><dd>${(Math.round(s.year.climbFt / 10) * 10).toLocaleString()} ft</dd></div></dl>
    ${bests(R)}
    <h2>All rides</h2><div class="list" id="rl">${R.slice(0, S.more || 40).map(row).join('')}</div>${R.length > (S.more || 40) ? '<button class="wide" data-act="moreRides">Show older rides</button>' : ''}${binHtml()}`;
  }, enter() { map.clearRoutes(); const L = Store.list('rides').filter(r => r.line).map(r => r.line); map.showHeat(L); if (L.length) map.fit(L.reduce((a, b) => b.length > a.length ? b : a)); }, leave() { if (!S.heat) map.clearHeat(); }
};
const row = r => `<button data-act="past" data-id="${esc(r.id)}">${r.line ? MapView.glyph(r.line, 46) : `<i class="nog">${ic('bike')}</i>`}<span><b>${esc(r.name)}</b>${day(r.date)}, ${milesOf(r)}${r.movingMs ? ', ' + dur(r.movingMs) : ''}</span>${mini(r.rating)}</button>`;
function bests(R) {
  const b = Stats.records(R), o = []; const add = (l, v, id) => v && o.push(`<button ${id ? `data-act="past" data-id="${esc(id)}"` : 'disabled'}><span>${l}</span><b>${v}</b></button>`);
  if (R.length > 1) { if (b.longest) add('Longest', mi(b.longest.miles * MI) + ' mi', b.longest.id); if (b.climb) add('Most climbing', ft(b.climb.feet / FT).toLocaleString() + ' ft', b.climb.id); if (b.fastest) add('Fastest average', b.fastest.mph.toFixed(1) + ' mph', b.fastest.id); }
  const lb = S.segs.length ? Stats.leaderboard(R, S.segs).filter(x => x.best).sort((a, z) => z.count - a.count).slice(0, 5) : [];
  return (o.length ? `<h2>Bests</h2><div class="bests">${o.join('')}</div>` : '') + (lb.length ? `<h2>Local stretches</h2><div class="segs">${lb.map(x => { const g = S.segs.find(q => q.id === x.id) || {}; return `<button data-act="seg" data-id="${esc(x.id)}"><span><b>${esc(g.name)}</b>${mi(g.meters)} mi, ridden ${plural(x.count, 'time')}</span><em>${clockT((x.best.seconds ?? x.best) * 1000)}</em></button>`; }).join('')}</div>` : '');
}
/* ---------- one ride, mile by mile ---------- */
function splitsHtml(r, H) {
  const S0 = Stats.mileSplits(r, H); if (!S0.length || S0[0].ms == null && S0[0].up == null) return ''; const timed = S0[0].ms != null, whole = S0.filter(s => s.whole), quick = timed && whole.length > 1 ? whole.reduce((a, b) => b.mph > a.mph ? b : a) : null, hi = Math.max(...S0.map(s => s.mph || 0)), top = S0[0].top != null, hills = S0[0].up != null, f0 = v => Math.round(v);
  return `<h2>Splits</h2>${quick ? `<p class="sub">Mile ${quick.mile} was the quickest, at ${quick.mph.toFixed(1)} mph. Stops are shown but never count toward speed.</p>` : ''}<table class="sp"><thead><tr><th>Mile</th>${timed ? '<th>Time</th><th>Avg<small>mph</small></th>' : ''}${top ? '<th>Top<small>mph</small></th>' : ''}${hills ? '<th>Up<small>ft</small></th><th>Down<small>ft</small></th>' : ''}</tr></thead><tbody>${S0.map((s, i) => `<tr data-act="mile" data-n="${i}" class="${s === quick ? 'quick' : ''}"><th scope="row"><button aria-label="Show mile ${s.mile} on the map">${s.whole ? s.mile : (s.meters / MI).toFixed(1) + ' mi'}</button></th>${timed ? `<td>${clockT(s.ms)}${s.stoppedMs >= 15000 ? `<small>${clockT(s.stoppedMs)} stop</small>` : ''}</td><td class="v"><b>${s.mph.toFixed(1)}</b><i style="--w:${hi ? (s.mph / hi).toFixed(3) : 0}"></i></td>` : ''}${top ? `<td>${s.top.toFixed(1)}</td>` : ''}${hills ? `<td>${f0(s.up)}</td><td>${f0(s.down)}</td>` : ''}</tr>`).join('')}</tbody></table><p class="fine">Tap a mile to see it on the map. ${timed ? 'Time and average leave out stops. ' : ''}${hills ? 'Climbing comes from map elevation, not the phone.' : ''}</p>`;
}
V.past = {
  size: 'half', html() {
    const r = Store.get('rides', S.past); if (!r) return go('log'), ''; const C = Stats.clockOf(r), sp = Stats.mileSplits(r), down = sp.length && sp[0].down != null ? sp.reduce((t, s) => t + s.down, 0) : 0; const mph = r.movingMs ? r.meters / MI / (r.movingMs / 36e5) : 0, more = [C.stoppedMs != null && ['Stopped', clockT(C.stoppedMs)], C.stoppedMs != null && ['Total time', clockT(C.totalMs)], r.maxMph && ['Top speed', `${r.maxMph.toFixed(1)} mph`], r.up && ['Climbed', `${ft(r.up).toLocaleString()} ft`], down > 5 && ['Dropped', `${(Math.round(down / 10) * 10).toLocaleString()} ft`]].filter(Boolean), ef = r.t && S.segs.length ? Stats.segmentEfforts(r, S.segs) : [], lb = ef.length ? Stats.leaderboard(rides(), S.segs) : [];
    return `${back('log', 'Log')}<p class="sub">${esc(new Date(r.date).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</p><h1>${esc(r.name)}</h1><dl class="sum">${[['Miles', r.meters > 0 ? mi(r.meters) : '–'], ['Riding time', r.movingMs ? clockT(r.movingMs) : '–'], ['Average mph', mph > 0 ? mph.toFixed(1) : '–']].map(([l, v]) => `<div><dd>${v}</dd><dt>${l}</dt></div>`).join('')}</dl>${starRow(r.rating || 0, 'rerate', r.id)}
    ${(r.tags || []).length ? `<p class="tagline">${esc(r.tags.join(', '))}</p>` : ''}${r.note ? `<blockquote>${esc(r.note)}</blockquote>` : ''}
    ${more.length ? `<dl class="facts">${more.map(([l, v]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
    <section id="spl">${splitsHtml(r, S.fine && S.fine.id === r.id && S.fine.line === r.line ? S.fine.H : null)}</section>
    ${profBig(r.prof)}
    ${ef.length ? `<section><h2>Local stretches</h2><div class="segs">${ef.map(x => { const g = S.segs.find(q => q.id === x.id) || {}, l = lb.find(q => q.id === x.id), pr = l && l.best && (l.best.seconds ?? l.best) >= x.seconds - .5; return `<button data-act="seg" data-id="${esc(x.id)}"><span><b>${esc(g.name)}</b>${mi(g.meters)} mi${pr && l.count > 1 ? ', your best' : ''}</span><em>${clockT(x.seconds * 1000)}</em></button>`; }).join('')}</div></section>` : ''}
    <div class="acts">${r.line ? `<button data-act="again" data-id="${esc(r.id)}">${ic('play')}Ride it again</button>` : ''}<button data-act="edit" data-id="${esc(r.id)}">Edit</button>${r.line ? `<button data-act="favs">${heart()}Favorite a road</button>` : ''}</div>
    <section><h2>Take it with you</h2><div class="acts">${self.claude ? '' : `<button data-act="fit" data-id="${esc(r.id)}">Apple Health file</button>`}${r.line ? `<button data-act="gpxr" data-id="${esc(r.id)}">GPX file</button>` : ''}</div>${self.claude ? '' : '<p class="fine">Health can\'t open ride files by itself. Share the Apple Health file to an importer app from the App Store, such as Flow Sync or Ride Import, and it adds the ride to Health.</p>'}</section><button class="plain bye" data-act="del" data-id="${esc(r.id)}">Delete this ride</button>`;
  }, enter() { const r = Store.get('rides', S.past); if (!r) return; map.clearHeat(); map.clearRoutes(); if (r.line) { map.showRoutes([{ id: 0, line: r.line, selected: true }], { fit: true }); wireProf($('#view'), r.prof, r.line); if (!S.fine || S.fine.id !== r.id || S.fine.line !== r.line) Work('heights', { line: r.line }).then(H => { S.fine = { id: r.id, line: r.line, H }; const e = $('#spl'); if (S.view === 'past' && S.past === r.id && e) e.innerHTML = splitsHtml(r, H); }).catch(() => {}); } }, leave() { askOff(); map.highlight(null); }
};

/* ---------- stats ---------- */
const num = (v, d = 0) => (+v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }), miles1 = v => num(v, v >= 999.95 ? 0 : 1), hrs = h => dur(h * 36e5);
const METRIC = { miles: ['Miles', b => b.miles, v => `${miles1(v)} mi`], hours: ['Time', b => b.hours, v => hrs(v)], climbFt: ['Climbing', b => b.climbFt, v => `${num(v)} ft`], rides: ['Rides', b => b.rides, v => plural(v, 'ride')], mph: ['Speed', b => b.mph, v => `${v.toFixed(1)} mph`] };
const KIND = { week: 'Week', month: 'Month', year: 'Year', all: 'All time' };
const md = (d, o = { month: 'short', day: 'numeric' }) => new Date(d).toLocaleDateString('en-US', o), yr = d => new Date(d).getFullYear();
function spanName(kind, a, b) {
  if (kind === 'all') return 'Since the first ride'; if (kind === 'year') return String(yr(a)); if (kind === 'month') return md(a, { month: 'long', year: 'numeric' });
  const e = b - 432e5, y = yr(a) !== yr(Date.now()) ? `, ${yr(a)}` : ''; return `${md(a)} to ${new Date(a).getMonth() === new Date(e).getMonth() ? new Date(e).getDate() : md(e)}${y}`;
}
const bucketName = (unit, b) => unit === 'day' ? md(b.start, { weekday: 'long', month: 'short', day: 'numeric' }) : spanName(unit, b.start, b.end);
const niceTop = (v, whole) => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)), t = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find(x => x * p >= v * .999) * p; return whole ? Math.max(2, Math.ceil(t / 2) * 2) : t; };
const statState = () => S.st = S.st || { kind: 'month', at: Date.now(), metric: 'miles', hist: 'month' };
const barRow = (l, v, top, text) => `<div class="mb"><span>${l}</span><i><b style="width:${v > 0 ? Math.max(2, v / top * 100) : 0}%"></b></i><em>${text}</em></div>`;
const tile = (l, v, sub = '') => `<div><dt>${l}</dt><dd>${v}</dd>${sub ? `<dd class="s">${sub}</dd>` : ''}</div>`;
function columns(p, st) {                         // one bar per day, month or year; tap one to read it
  const M = METRIC[st.metric], vals = p.buckets.map(M[1]), hi = Math.max(...vals), top = st.metric === 'hours' && hi < 1 ? 1 : niceTop(hi, st.metric === 'rides'), n = p.buckets.length, tick = v => st.metric === 'hours' ? `${+v.toFixed(2)} h` : num(v, v < 10 && v % 1 ? 1 : 0);
  const lab = (b, i) => { const d = new Date(b.start); return p.kind === 'week' ? md(d, { weekday: 'short' }) : p.unit === 'day' ? ((d.getDate() - 1) % 7 ? '' : md(d)) : p.unit === 'year' ? (n > 7 && (n - 1 - i) % Math.ceil(n / 6) ? '' : yr(b.start)) : n > 13 && d.getMonth() % 3 ? '' : n > 13 && !d.getMonth() ? `Jan ${yr(d)}` : md(d, { month: 'short' }); };
  const best = hi > 0 ? vals.indexOf(hi) : -1, say = b => `${bucketName(p.unit, b)}: ${M[1](b) > 0 ? M[2](M[1](b)) : b.rides ? 'not recorded' : 'no rides'}${st.metric !== 'rides' && b.rides ? `, ${plural(b.rides, 'ride')}` : ''}`;
  return `<figure class="cols"><div class="plot"><hr style="bottom:100%"><hr style="bottom:50%"><small style="bottom:100%">${tick(top)}</small><small style="bottom:50%">${tick(top / 2)}</small>${p.buckets.map((b, i) => `<button data-act="stbar" data-i="${i}" data-t="${esc(say(b))}" ${p.unit !== 'day' ? `data-k="${p.unit}" data-n="${b.start}"` : ''} aria-label="${esc(say(b))}" class="${b.now ? 'now' : ''}"><i style="height:${vals[i] / top * 100}%"></i></button>`).join('')}</div><div class="xs ${n > 9 && n < 14 ? 'tight' : ''}" aria-hidden="true">${p.buckets.map((b, i) => `<span>${lab(b, i)}</span>`).join('')}</div>
    <figcaption id="stcap" aria-live="polite">${best < 0 ? 'Nothing here yet' : `${p.kind === 'all' || p.kind === 'year' || p.isNow && p.kind !== 'week' ? 'Best so far' : 'Best'}: ${esc(say(p.buckets[best]))}`}</figcaption></figure>`;
}
function runChart(p) {                            // running total, against the period before
  const a = p.run, b = p.prev && p.prev.miles > 0 ? p.prev.run : [], n = p.kind === 'all' ? a.length : Math.max(p.buckets.length && p.kind !== 'year' ? p.buckets.length : 365, b.length, a.length), top = niceTop(Math.max(a[a.length - 1] || 0, b[b.length - 1] || 0)), some = (a[a.length - 1] || 0) + (b[b.length - 1] || 0); if (!(some > 0) || a.length < 2 && !b.length) return '';
  const thin = r => r.length > 400 ? r.filter((_, i) => i % Math.ceil(r.length / 400) === 0 || i === r.length - 1).map((v, i, q) => [i / (q.length - 1) * (r.length - 1), v]) : r.map((v, i) => [i, v]), path = r => r.length ? thin(r).map(([i, v], k) => `${k ? 'L' : 'M'}${(i / Math.max(1, n - 1) * 300).toFixed(2)} ${(100 - v / top * 94).toFixed(2)}`).join('') : '', d = path(a), x = (a.length - 1) / Math.max(1, n - 1) * 100;
  const day0 = i => { const d = new Date(p.start); d.setDate(d.getDate() + i); return d; }, ticks = []; if (p.kind === 'week') for (let i = 0; i < 7; i++) ticks.push([i, md(day0(i), { weekday: 'short' })]); else if (p.kind === 'month') for (let i = 0; i < n; i += 7) ticks.push([i, md(day0(i))]); else {
    const mo = n / 30.4, st = [1, 2, 3, 6, 12, 24, 60].find(s => mo / s <= 6.5) || 120; if (mo < 2.5) for (let i = 0; i < n; i += Math.ceil(n / 5)) ticks.push([i, md(day0(i))]); else for (let i = 0; i < n; i++) { const d = day0(i); if (d.getDate() === 1 && (d.getFullYear() * 12 + d.getMonth()) % st === 0) ticks.push([i, st >= 12 ? yr(d) : p.kind === 'all' && !d.getMonth() ? `Jan ${yr(d)}` : md(d, { month: 'short' })]); } }
  for (let i = 1, end = ticks.length ? ticks[0][0] / n * 100 + String(ticks[0][1]).length * 2.3 : 0; i < ticks.length;) { const x = ticks[i][0] / n * 100, w = String(ticks[i][1]).length * 1.15; if (x - w < end + 1.5) ticks.splice(i, 1); else { end = x + w; i++; } }   // no two labels on top of each other
  const xs = ticks.map(([i, t]) => { const x = i / Math.max(1, n - 1) * 100; return `<span style="left:${x.toFixed(2)}%" class="${x < 5 ? 'l' : x > 93 ? 'r' : ''}">${t}</span>`; }).join(''), yt = v => `${num(v, v < 10 && v % 1 ? 1 : 0)} mi`;
  const was = p.prev && spanName(p.kind, p.prev.start, p.prev.end), is = p.kind === 'all' ? '' : spanName(p.kind, p.start, p.end);
  return `<section><h2>Running total</h2><figure class="run" data-x="${n}"><figcaption>${b.length ? `<span class="k a">${esc(is)}</span><span class="k b">${esc(was)}</span>` : '<span>Miles, adding up</span>'}<output>${miles1(a[a.length - 1] || 0)} mi</output></figcaption><div tabindex="0" role="slider" aria-label="Move through the days" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><hr style="top:6%"><hr style="top:53%"><svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">${b.length ? `<path class="old" d="${path(b)}"/>` : ''}${a.length > 1 ? `<path class="wash" d="${d}L${x * 3} 100L0 100Z"/><path class="new" d="${d}"/>` : ''}<path class="cur" d=""/></svg><i style="left:${x}%;top:${100 - (a[a.length - 1] || 0) / top * 94}%"></i><small style="top:6%">${yt(top)}</small><small style="top:53%">${yt(top / 2)}</small></div><p class="rx" aria-hidden="true">${xs}</p></figure></section>`;
}
function wireRun(p) {
  const f = $('.run'); if (!f) return; const box = f.querySelector('div'), out = f.querySelector('output'), was = out.textContent, cur = f.querySelector('.cur'), n = +f.dataset.x, b = p.prev && p.prev.miles > 0 ? p.prev.run : []; let at = 0;
  const go = t => { at = Math.max(0, Math.min(1, t)); const i = Math.round(at * (n - 1)), x = i / Math.max(1, n - 1) * 300, d = new Date(p.start); d.setDate(d.getDate() + i); cur.setAttribute('d', `M${x} 0V100`); out.textContent = `${p.kind === 'all' ? md(d, { month: 'short', day: 'numeric', year: 'numeric' }) : md(d, p.kind === 'week' ? { weekday: 'long' } : undefined)}: ${i < p.run.length ? miles1(p.run[i]) + ' mi' : 'to come'}${b.length ? `, was ${miles1(b[Math.min(i, b.length - 1)])}` : ''}`; box.setAttribute('aria-valuenow', Math.round(at * 100)); box.setAttribute('aria-valuetext', out.textContent); }, idle = () => { out.textContent = was; cur.setAttribute('d', ''); };
  const pt = e => { const r = box.getBoundingClientRect(); go((e.clientX - r.left) / r.width); }; box.onpointerdown = e => { box.setPointerCapture(e.pointerId); pt(e); }; box.onpointermove = pt; box.onpointerup = box.onpointercancel = e => { if (e.pointerType !== 'mouse') idle(); }; box.onpointerleave = idle; box.onblur = idle; box.onkeydown = e => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (k) { e.preventDefault(); go(at + k / Math.max(1, n - 1)); } };
}
function heatDays(byDay) {                        // a year of days, Monday at the top, newest on the right
  const today = Stats.dayNo(Date.now()), dow = (new Date().getDay() + 6) % 7, from = today - dow - 52 * 7, step = v => !v ? 0 : v < 5 ? 1 : v < 10 ? 2 : v < 20 ? 3 : 4; let r = '', m = '', last = -1, count = 0;
  for (let i = 0; i < 53 * 7 && from + i <= today; i++) { const v = byDay.get(from + i) || 0; if (v) count++; r += `<rect class="h${step(v)}" x="${Math.floor(i / 7) * 16}" y="${18 + i % 7 * 16}" width="13" height="13" rx="3"/>`; if (i % 7 === 0) { const d = new Date((from + i) * 864e5), k = d.getUTCMonth(); if (k !== last && d.getUTCDate() < 8) { m += `<text x="${i / 7 * 16}" y="11">${d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</text>`; last = k; } } }
  return `<section><h2>Every day you rode</h2><div class="heat" data-act="stday" data-n="${from}"><svg width="845" height="130" role="img" aria-label="${count} days with a ride in the last year">${m}${r}</svg></div><p class="hkey"><span id="heatcap">Last 12 months, ${plural(count, 'day')} out</span><span aria-hidden="true">Miles <i class="h1"></i>1 <i class="h2"></i>5 <i class="h3"></i>10 <i class="h4"></i>20+</span></p></section>`;
}
const PLACES = [['Hartford', 41.7658, -72.6734], ['Montauk Point', 41.0709, -71.8571], ['Boston', 42.3601, -71.0589], ['Washington', 38.9072, -77.0369], ['Montreal', 45.5019, -73.5674], ['Charleston', 32.7765, -79.9311], ['Chicago', 41.8781, -87.6298], ['Miami', 25.7617, -80.1918], ['New Orleans', 29.9511, -90.0715], ['Denver', 39.7392, -104.9903], ['Los Angeles', 34.0522, -118.2437], ['London', 51.5074, -.1278], ['Rome', 41.9028, 12.4964], ['Tokyo', 35.6762, 139.6503], ['Sydney', -33.8688, 151.2093]];
function farAs(total) {                           // straight-line, from home
  const H = home(), L = PLACES.map(([n, a, b]) => ({ n, d: Engine.dist([H.lat, H.lon], [a, b]) / MI })).sort((x, y) => x.d - y.d), got = L.filter(x => x.d <= total).pop(), next = L.find(x => x.d > total), laps = total / 24901;
  return laps >= .5 ? `That's ${laps.toFixed(2)} times around the world.` : `${got ? `Enough to reach ${got.n} in a straight line. ` : ''}${next ? `${got ? next.n : `${next.n}, in a straight line,`} is ${num(next.d - total)} miles more.` : ''}`;
}
V.stats = {
  size: 'full', html() {
    const R = rides(), now = Date.now(), st = statState(); if (!R.length) return `<div class="empty"><h1>Your numbers will live here</h1><p>Miles, hours, climbing, speed, streaks and records, by week, month and year. It starts with the first ride.</p><button class="go wide" data-act="add">${ic('plus')}Add a past ride</button><a class="plain" href="#ride">Find a loop to ride</a></div>`;
    const p = S.stp = Stats.period(R, st.kind, st.at, now), L = Stats.lifetime(R, now), B = Stats.recordBook(R, now), X = S.ex, all = st.kind === 'all', word = st.kind, H = Stats.history(R, st.hist, now), g = cfg().goal, wk = g ? Stats.history(R, 'week', now) : [];
    const cmp = !all && p.prev.rides ? (() => { const d = p.miles - (p.isNow ? p.prev.soFar : p.prev).miles, w = p.isNow ? `last ${word}${p.isNow ? ' at this point' : ''}` : spanName(word, p.prev.start, p.prev.end); return Math.abs(d) < .05 ? `Level with ${w}` : `${miles1(Math.abs(d))} ${d > 0 ? 'more' : 'fewer'} than ${w}`; })() : '';
    const fresh = X && p.rideIds.reduce((t, id) => t + (X.fresh[id] || 0), 0) / MI, rec = (l, v, x, k) => x ? `<button ${x.id ? `data-act="past" data-id="${esc(x.id)}"` : `data-act="stgo" data-k="${k}" data-n="${x.start}"`}><span>${l}<small>${x.id ? md(x.date, { month: 'short', day: 'numeric', year: 'numeric' }) : k === 'day' ? md(x.start, { month: 'short', day: 'numeric', year: 'numeric' }) : spanName(k, x.start, x.end || x.start + 6048e5)}</small></span><b>${v(x)}</b></button>` : '';
    const nextUp = [25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000, 50000].find(v => v > L.miles), hTop = k => Math.max(1, ...L[k].map(x => x.rides)), bars = (k, f = x => x.label) => L[k].map(x => barRow(f(x), x.rides, hTop(k), plural(x.rides, 'ride'))).join('');
    const lb = S.segs.length ? Stats.leaderboard(R, S.segs).filter(x => x.count).slice(0, 8) : [], rows = H.slice(0, S.histN || 12);
    return `<h1>Stats</h1><div class="seg stk" role="radiogroup" aria-label="Show">${Object.entries(KIND).map(([k, l]) => `<button role="radio" aria-checked="${st.kind === k}" data-act="stkind" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="when">${all ? '' : `<button data-act="stmove" data-n="-1" aria-label="Earlier" ${p.hasPrev ? '' : 'disabled'}>${ic('back')}</button>`}<h2>${esc(spanName(st.kind, p.start, p.end))}</h2>${all ? '' : `<button data-act="stmove" data-n="1" aria-label="Later" ${p.hasNext ? '' : 'disabled'}>${ic('back')}</button>`}</div>
    <p class="hero"><b>${miles1(p.miles)}</b> miles</p>${cmp || all ? `<p class="sub mid">${esc(all ? farAs(L.miles) : cmp)}</p>` : ''}${p.onPace ? `<p class="sub mid">On pace for ${num(p.onPace)} by the end of ${word === 'year' ? yr(p.start) : md(p.start, { month: 'long' })}</p>` : ''}
    <div class="chips scroll met">${Object.entries(METRIC).map(([k, m]) => `<button data-act="stmet" data-k="${k}" aria-pressed="${st.metric === k}">${m[0]}</button>`).join('')}</div>${columns(p, st)}
    <dl class="tiles many">${tile('Rides', num(p.rides), p.rides ? `on ${plural(p.days, 'day')}` : '')}${tile('Time riding', p.hours ? hrs(p.hours) : '0 min')}${p.stopped > .016 ? tile('Time stopped', hrs(p.stopped), 'left out of speeds') : ''}${tile('Climbed', `${num(Math.round(p.climbFt / 10) * 10)} ft`, p.climbFt > 2903 ? `${(p.climbFt / 29032).toFixed(1)} Everests` : '')}${tile('Average speed', p.mph ? `${p.mph.toFixed(1)} mph` : '–')}${tile('Average ride', p.rides ? `${miles1(p.perRide)} mi` : '–')}${tile('Longest ride', p.longest ? `${miles1(p.longest.miles)} mi` : '–')}${p.maxMph ? tile('Top speed', `${p.maxMph.toFixed(1)} mph`) : ''}${p.stars ? tile('Average rating', `${p.stars.toFixed(1)} of 5`) : ''}${X ? tile('New roads', `${miles1(fresh)} mi`, 'never ridden before') : ''}${tile('By the water', `${miles1(p.water)} mi`)}${tile('Parks and woods', `${miles1(p.green)} mi`)}${tile('Car-free path', `${miles1(p.path)} mi`)}</dl>
    ${runChart(p)}
    <section><h2>Line by line</h2><div class="seg" role="radiogroup" aria-label="Rows">${[['week', 'Weeks'], ['month', 'Months'], ['year', 'Years']].map(([k, l]) => `<button role="radio" aria-checked="${st.hist === k}" data-act="sthist" data-k="${k}">${l}</button>`).join('')}</div>
    <table class="hist"><thead><tr><th>${KIND[st.hist]}</th><th>Rides</th><th>Miles</th><th>Time</th><th>Climb</th><th>Total</th></tr></thead><tbody>${rows.map(h => `<tr class="${h.rides ? '' : 'zero'}" data-act="stgo" data-k="${st.hist}" data-n="${h.start}"><th scope="row"><button data-act="stgo" data-k="${st.hist}" data-n="${h.start}" aria-label="Open ${esc(spanName(st.hist, h.start, h.end))}">${st.hist === 'week' ? md(h.start) : st.hist === 'month' ? md(h.start, { month: 'short' }) : yr(h.start)}${st.hist !== 'year' && yr(h.start) !== yr(now) ? ` ’${String(yr(h.start)).slice(2)}` : ''}</button></th><td>${h.rides}</td><td>${miles1(h.miles)}</td><td>${h.hours ? `${Math.floor(Math.round(h.hours * 60) / 60)}:${String(Math.round(h.hours * 60) % 60).padStart(2, '0')}` : '–'}</td><td>${num(h.climbFt)}</td><td>${num(h.sum)}</td></tr>`).join('')}</tbody></table><p class="fine">Time is hours and minutes, climb is feet, and Total is every mile up to then. Weeks start on Monday.</p>${H.length > rows.length ? '<button class="wide" data-act="sthistmore">Show older</button>' : ''}</section>
    <section><h2>Since ${md(L.first, { month: 'long', day: 'numeric', year: 'numeric' })}</h2><dl class="tiles many">${tile('Total miles', num(L.miles), nextUp ? `${num(Math.ceil(nextUp - L.miles))} to go to ${num(nextUp)}` : '')}${tile('Total time', hrs(L.hours))}${tile('Total climb', `${num(L.climbFt)} ft`)}${tile('Days out', num(L.days), `of ${num(Math.max(1, Stats.dayNo(now) - Stats.dayNo(L.first) + 1))}`)}${tile('Miles a week', miles1(L.perWeek), 'on average')}${tile('Weeks in a row', L.streak.current, `best ${L.streak.best}`)}${tile('Days in a row', L.dayStreak, 'your best')}${g ? tile(`${g}-mile weeks`, wk.filter(w => w.miles >= g).length, `of ${wk.length}, your goal`) : ''}${tile('Eddington number', L.eddington.n, `${plural(L.eddington.more, 'more day')} of ${L.eddington.n + 1}+ mi for ${L.eddington.n + 1}`)}</dl><p class="fine">An Eddington number of ${L.eddington.n || 10} means ${L.eddington.n || 10} different days with ${L.eddington.n || 10} miles or more. It only goes up, and each step is harder than the last.</p></section>
    ${heatDays(L.byDay)}
    <section><h2>Records</h2><div class="bests recs">${rec('Longest ride', x => `${miles1(x.miles)} mi`, B.longest)}${rec('Longest time out', x => dur(x.v), B.time)}${rec('Most climbing', x => `${num(x.feet)} ft`, B.climb)}${rec('Fastest average', x => `${x.mph.toFixed(1)} mph`, B.fastest)}${rec('Top speed', x => `${x.v.toFixed(1)} mph`, B.top)}${[5, 10, 20].map(n => rec(`Fastest ${n} miles`, x => clockT(x.seconds * 1000), B.splits[n])).join('')}${rec('Biggest day', x => `${miles1(x.miles)} mi`, B.day, 'day')}${rec('Biggest week', x => `${miles1(x.miles)} mi`, B.week, 'week')}${rec('Biggest month', x => `${miles1(x.miles)} mi`, B.month, 'month')}${rec('Most climbing in a week', x => `${num(x.climbFt)} ft`, B.weekClimb, 'week')}${rec('Most rides in a week', x => x.rides, B.weekRides, 'week')}</div></section>
    <section><h2>Roads you've covered</h2>${X ? `<dl class="tiles many">${tile('Different roads', `${miles1(X.unique / MI)} mi`)}${tile('Within 3 miles of home', `${X.near / X.all * 100 < 10 ? (X.near / X.all * 100).toFixed(1) : Math.round(X.near / X.all * 100)}%`, `of ${num(X.all / MI)} mi of road and path`)}</dl>${X.roads.length ? `<h3 class="sm">Ridden most</h3><div class="mix">${X.roads.map(q => barRow(esc(q.name), q.rides, X.roads[0].rides, plural(q.rides, 'ride'))).join('')}</div>` : ''}` : '<p class="sub">Adding up your roads…</p>'}</section>
    ${lb.length ? `<section><h2>Local stretches</h2><div class="segs">${lb.map(x => `<button data-act="seg" data-id="${esc(x.id)}"><span><b>${esc(x.name)}</b>${mi(x.meters)} mi, ridden ${plural(x.count, 'time')}</span><em>${x.best ? clockT(x.best.seconds * 1000) : ''}</em></button>`).join('')}</div></section>` : ''}
    <section><h2>When you ride</h2><div class="mix">${bars('weekday')}</div><div class="mix gap">${bars('clock')}</div></section>
    <section><h2>How far you go</h2><div class="mix">${bars('lengths')}</div></section>
    ${L.stars ? `<section><h2>How you rate them</h2><div class="mix">${[...L.ratings].reverse().map(x => barRow(x.label, x.rides, hTop('ratings'), plural(x.rides, 'ride'))).join('')}</div></section>` : ''}
    <p class="fine">Speed leaves out rides with no time or an impossible one. Rides you typed in have no route, so they add no climbing or roads.</p>`;
  }, enter() { statPaint(true); explore(); }, leave() { if (!S.heat) map.clearHeat(); }
};
/* the map behind shows the rides in the period; the charts need wiring after every redraw */
function statPaint(fit) {
  if (S.view !== 'stats' || !S.stp || !rides().length) return; const p = S.stp, ids = new Set(p.rideIds), L = Store.list('rides').filter(r => r.line && ids.has(r.id)).map(r => r.line); map.clearRoutes(); map.clearHeat(); if (L.length) { map.showHeat(L); if (fit) map.fit(L.reduce((a, b) => b.length > a.length ? b : a)); }
  wireRun(p); const h = $('.heat'); if (h) h.scrollLeft = 1e4; const c = $('.met [aria-pressed=true]'); if (c) c.parentNode.scrollLeft = Math.max(0, c.offsetLeft - c.parentNode.offsetLeft - 60);
}
let exN = 0;
async function explore() { if (S.ex || !rides().length) return; const n = ++exN, x = await Work('explore', { rides: Store.list('rides').map(({ id, date, line }) => ({ id, date, line })), home: home() }).catch(e => (console.error(e), null)); if (n !== exN || !x) return; S.ex = x; if (S.view === 'stats') show(true); }

/* ---------- add, draw, rate ---------- */
V.add = {
  size: 'half', html: () => `${back('log', 'Log')}<h1>Add a ride</h1><div class="rows"><button data-act="import">${ic('log')}<span>From a file<b>GPX, TCX or FIT from Strava, Garmin or Apple Watch apps. Pick several at once.</b></span></button><button data-act="draw">${ic('pin')}<span>Draw it on the map<b>Tap along the way and it snaps to the roads.</b></span></button><button data-act="typed">${ic('plus')}<span>Just type it in<b>Date, miles and time.</b></span></button></div>`,
  enter() { map.clearRoutes(); }
};
V.draw = {
  size: 'half', html: () => `<div class="drawbar"><div><h1 id="dw-n"></h1><p id="dw-h" class="sub"></p></div><div class="acts"><button data-act="undo">Undo</button><button data-act="loopit">Close the loop</button></div><div class="acts"><button class="go" data-act="drawlog">Log it as a ride</button><button data-act="drawride">Use as a route</button><button data-act="drawx">Cancel</button></div></div>`,
  enter() { map.clearRoutes(); drawing(); }, leave() { map.showDraft([], null); }
};
async function drawing() { const n = S.draw.length; let d = null; if (n > 1) d = await Work('trace', { points: S.draw }).catch(() => null); if (S.view !== 'draw' || n !== S.draw.length) return; S.drawn = d; map.showDraft(S.draw, d && d.line); $('#dw-n').textContent = d ? `${mi(d.meters)} miles` : 'Tap where it starts'; $('#dw-h').textContent = d ? `${ft(d.up)} ft up. Keep tapping to go on.` : n ? 'Now tap somewhere further along.' : 'Then tap points along the way.'; layout(); }
const toRide = (r, x = {}) => ({ id: Store.id(), name: r.name || 'Ride', date: Date.now(), meters: r.meters, movingMs: null, elapsedMs: null, up: r.up || 0, rating: 0, tags: [], note: '', line: r.line || null, t: null, feat: r.feat || null, prof: r.prof || null, source: 'plan', ...x });
/* stored: the ride was ridden or is already in the log, so the form has no button to drop it. Only the log can delete it. */
const pend = (r, editing, stored) => { S.pending = { ...JSON.parse(JSON.stringify(r)), editing: !!editing, stored: !!stored }; S.pending.tags = S.pending.tags || []; if (!Store.ls.set('pending', S.pending)) toast('This phone is low on space. Save this ride before you close the app.'); };
V.rate = {
  size: 'full', html() {
    const p = S.pending; if (!p) return go('log'), ''; const d = new Date(p.date), loc = new Date(p.date - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16), ms = p.editing || !(p.meters > 0) ? [] : Stats.milestones(rides().filter(r => r.id !== p.id), p, S.segs), typed = !p.line, mt = p.movingMs ? Math.round(p.movingMs / 6e4) : 0;
    const when = `<label class="w">When<input id="f-date" type="datetime-local" value="${loc}"></label>`, far = `${typed ? `<label>Miles<input id="f-mi" type="number" inputmode="decimal" min="0.1" max="200" step="0.1" value="${p.meters ? mi(p.meters) : ''}"></label>` : ''}${p.source !== 'gps' ? `<label>Hours<input id="f-h" type="number" inputmode="numeric" min="0" max="23" value="${mt ? Math.floor(mt / 60) : ''}"></label><label>Minutes<input id="f-m" type="number" inputmode="numeric" min="0" max="59" value="${mt ? mt % 60 : ''}"></label>` : ''}`;
    return `<h1>${p.editing ? 'Edit ride' : typed ? 'How far did you go?' : 'How was it?'}</h1>${auto(p) ? `<p class="sub">${Store.get('rides', p.id) ? `<span id="up">${savedLine(p)}</span>` : "This ride isn't in your log yet. Tap Done to try again."}</p>` : ''}${typed ? `<div class="form first">${far}${when}</div>` : ''}<div class="bigstars">${starRow(p.rating, 'stars')}<p id="starw">${STARS[p.rating] || 'Tap a star'}</p></div>
    ${p.line ? `<div class="recap">${MapView.glyph(p.line, 74)}<p class="nums big"><b>${mi(p.meters)}</b> mi ${p.movingMs > 6e4 ? `<b>${dur(p.movingMs)}</b> ` : ''}<b>${ft(p.up)}</b> ft up</p></div>` : ''}
    ${ms.length ? `<ul class="miles">${ms.map(m => `<li>${ic('flag')}${esc(m.text || m)}</li>`).join('')}</ul>` : ''}
    <fieldset><legend>What did you like?</legend><div class="chips">${GOOD.map(tag).join('')}</div></fieldset><fieldset><legend>Anything bug you?</legend><div class="chips">${BAD.map(tag).join('')}</div></fieldset>
    <div class="form"><label class="w">Name<input id="f-name" value="${esc(p.name)}" maxlength="80" autocomplete="off"></label><label class="w">Notes<textarea id="f-note" rows="2" maxlength="1000" placeholder="Wind, potholes, a good bakery">${esc(p.note)}</textarea></label>${typed ? '' : when + far}</div>
    ${p.editing || p.stored ? '' : '<button class="plain bye" data-act="toss">Don\'t add this ride</button>'}
    <div class="stick"><button class="go wide" data-act="keep">${auto(p) ? 'Done' : 'Save ride'}</button>${p.editing ? '<button class="plain" data-act="unedit">Cancel</button>' : ''}</div>`;
  }, enter() { map.clearHeat(); if (S.pending && S.pending.line) map.showRoutes([{ id: 0, line: S.pending.line, selected: true }], { fit: true }); else map.clearRoutes(); }, leave() { rateDone(); }
};
const tag = t => `<button type="button" data-act="tag" data-k="${esc(t)}" aria-pressed="${S.pending.tags.includes(t)}">${esc(t)}</button>`;
/* after a ride the form saves itself: shortly after each change, on leaving the screen, and when the app goes to the background */
let autoT; const auto = p => p && p.stored && !p.editing, tooFast = r => r.movingMs && r.meters / MI / (r.movingMs / 36e5) > 40, later = r => r.date > Date.now() + 9e5;
async function autosave() { clearTimeout(autoT); const p = S.pending; if (!auto(p)) return true; const { editing, stored, ...r } = p; if (later(r) || (r.source !== 'gps' && tooFast(r))) return true; r.name = r.name || 'Ride'; try { await Store.put('rides', r); return true; } catch (e) { fail(e); return false; } }
async function rateDone() { const p = S.pending; if (auto(p) && await autosave() && S.pending === p) { S.pending = null; Store.ls.set('pending', null); } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && S.view === 'rate') autosave(); });
function pull() { const p = S.pending; if (!p || S.view !== 'rate') return; const g = i => $('#' + i); p.name = g('f-name').value.trim(); p.note = g('f-note').value; const d = Date.parse(g('f-date').value); if (d) p.date = d; if (g('f-mi')) p.meters = (parseFloat(g('f-mi').value) || 0) * MI; if (g('f-h')) { const m = (+g('f-h').value || 0) * 60 + (+g('f-m').value || 0); p.movingMs = m ? m * 6e4 : null; } Store.ls.set('pending', p); clearTimeout(autoT); if (auto(p)) autoT = setTimeout(autosave, 400); }

/* ---------- you ---------- */
V.you = {
  size: 'tall', html() {
    const T = S.taste, c = cfg(), n = T ? T.count : 0;
    const say = k => { const w = T.w[k]; return k === 'hills' ? (w > .12 ? 'You go looking for it' : w > -.06 ? "Doesn't bother you" : w > -.25 ? 'A little is fine' : 'You steer clear') : w > .4 ? 'Makes the ride' : w > .2 ? 'You like it' : w > .06 ? 'Nice to have' : w > -.06 ? "Doesn't matter much" : 'Not for you'; };
    return `<div class="seg look" role="radiogroup" aria-label="Light or dark">${[['light', 'Light'], ['dark', 'Dark'], ['auto', 'Match phone']].map(([k, l]) => `<button role="radio" aria-checked="${look() === k}" data-act="look" data-v="${k}">${l}</button>`).join('')}</div><h1>What you like</h1><p class="sub">${n ? `Learned from ${plural(n, 'rated ride')}. ${n < 5 ? 'It sharpens up after about five.' : ''}` : 'These are starting guesses. Rate a few rides and they become yours.'}</p>
    ${T ? `<div class="taste">${Engine.FEATS.map(k => { const w = Math.max(-1, Math.min(1, T.w[k] / .7)), sure = 1 - Math.min(1, T.sd[k] / .3); return `<div><span>${TRAIT[k]}</span><i><b class="${w < 0 ? 'neg' : ''} ${sure < .12 ? 'guess' : ''}" style="${w < 0 ? 'right' : 'left'}:50%;width:${Math.abs(w) * 50}%"></b></i><em>${say(k)}</em></div>`; }).join('')}</div>` : ''}
    <h2>Favorite roads</h2><p class="sub">New loops go out of their way for favorites and stay off roads you avoid.</p>${marksHtml()}<button class="wide addfav" data-act="favs">${heart()}Add a favorite road</button>
    <h2>Riding</h2><div class="rows"><button data-act="welcome">${ic('home')}<span>Home<b>${esc(c.home ? c.home.label : 'Not set')}</b></span><em>Change</em></button></div>
    <div class="set"><label for="s-hills">Hills</label><div class="seg" id="s-hills" role="radiogroup" aria-label="Hills">${[['flat', 'Keep it flat'], ['some', 'Some is fine'], ['climb', 'Bring them on']].map(([k, l]) => `<button role="radio" aria-checked="${c.hills === k}" data-act="set" data-k="hills" data-v="${k}">${l}</button>`).join('')}</div>
    <label for="s-goal">Miles a week I'm aiming for</label><div class="step"><button data-act="goal" data-n="-5" aria-label="Less">−</button><output id="s-goal">${c.goal || 'No goal'}</output><button data-act="goal" data-n="5" aria-label="More">+</button></div>
    ${[['paved', 'Paved roads only', 'Skips dirt and gravel paths'], ['voice', 'Spoken directions', 'Says each turn out loud, in your earphone too'], ...(voice.can && voice.mixes ? [['over', 'Talk over music and audiobooks', 'They keep playing while a turn is called. Off uses the iPhone voice instead, which stops them.']] : []), ['reroute', 'Reroute when I miss a turn', 'Finds a new way back to the loop by itself']].map(([k, l, d]) => `<button class="tog" role="switch" aria-checked="${!!c[k]}" data-act="flipset" data-k="${k}"><span><b>${l}</b>${d}</span><i></i></button>`).join('')}<button class="wide" data-act="hear">${ic('sound')}Hear a sample turn</button><p class="fine">Directions need the phone's sound on. Locking the phone stops the voice and the GPS, so for a pocket or bag tap Pocket mode during a ride. The screen goes black and ignores touches while everything keeps running.</p></div>
    <h2>Your data</h2><p class="sub">${Store.mode === 'cloud' ? 'Rides are saved with this page, on any device you open it from. Anyone you share the page with can see them, including where home is.' : Store.mode === 'broken' ? "This phone couldn't open your saved rides. They're probably still there. Close the app fully and open it again before adding more." : Store.mode === 'lost' ? 'The connection to saved rides dropped. Reload to try again.' : cloud.who() ? 'Rides are kept on this phone and in your private online copy.' : 'Rides are only on this phone. If it\'s lost, so are they. Turn on uploading, or save a backup now and then.'}</p>${canCloud() ? cloud.who() ? `<div class="found"><h3>Uploads by itself</h3><p id="cl">${cloudLine()}</p><div class="acts"><button data-act="${cloud.state === 'signin' ? 'cloudset' : 'cloudnow'}">${cloud.state === 'signin' ? 'Sign in' : 'Check now'}</button><button data-act="cloudoff">Turn off</button></div></div>` : '<button class="wide" data-act="cloudset">Turn on uploading</button>' : ''}<div class="acts"><button data-act="backup">Save a backup</button><button data-act="import">Import rides or a backup</button></div>
    <h2>Apple Health</h2><p class="sub"><b>Bring rides in.</b> In the Health app tap your picture, then Export All Health Data, and save the file. Then import export.zip here. Every bike ride with a route comes across.</p><div class="acts"><button data-act="import">Import from Apple Health</button></div>${self.claude ? '' : `<p class="sub"><b>Send rides out.</b> Open a ride in the Log and tap Apple Health file. Health can't open ride files by itself, so share it to an importer app from the App Store, such as Flow Sync or Ride Import.</p>`}
    <claude-share></claude-share>${!self.claude && !matchMedia('(display-mode:standalone)').matches ? `<h2>Put it on your phone</h2><p class="sub">${/iP(hone|ad)/.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen.' : 'In the browser menu, choose Install or Add to Home screen.'} It then opens like any app and works with no signal.</p>${S.install ? '<button class="go wide" data-act="install">Install</button>' : ''}` : ''}
    <p class="fine">Roads, paths and places from OpenStreetMap contributors and Overture Maps, December 2026. Elevation from USGS and Mapzen terrain tiles. Conditions change, so ride what you see.</p>`;
  }, enter() { map.clearRoutes(); showMarks(); }
};
V.cloud = {
  size: 'tall', html: () => `${back('you')}<h1>Upload rides by themselves</h1><p class="sub">Every ride is copied to a private database. Only this sign-in, and whoever set up the database, can open it. You do this once.</p>
    <div class="form"><label class="w">Setup code<textarea id="c-code" rows="3" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the whole block from Firebase">${esc(Store.ls.get('cloudCode', ''))}</textarea></label><label class="w">Email<input id="c-mail" type="email" autocomplete="username" autocapitalize="off" value="${esc(cloud.who() || '')}"></label><label class="w">Password<input id="c-pass" type="password" autocomplete="current-password"></label></div>
    <p class="fine">This includes where you ride and where home is, so use a password you don't use anywhere else. Rides already online come back to this phone.</p><div class="stick"><button class="go wide" data-act="cloudon">Turn on</button></div>`, enter() { map.clearRoutes(); }
};
V.welcome = {
  size: 'half', html: () => `${cfg().home ? back('you') : ''}<h1>${cfg().home ? 'Move home' : 'Where do you ride from?'}</h1><p class="sub">Search for your street, then tap your spot on the map. It's stored only with your rides.</p><div id="spot"></div>${geo ? `<div class="acts"><button data-act="fromhere">${ic('locate')}Where I am</button></div>` : ''}${search('home')}`, enter() { S.spot = null; map.clearRoutes(); wireSearch(); map.center(home(), 14); }, leave() { map.setHome(cfg().home || null); }
};
const heart = on => `<svg class="ic" aria-hidden="true"><use href="#i-heart${on ? 'on' : ''}"/></svg>`;
function marksHtml() { const M = Store.list('marks').sort((a, b) => b.at - a.at); return M.length ? `<div class="marks">${M.map(m => `<div><span class="${m.kind === 'love' ? 'love' : 'avoid'}">${m.kind === 'love' ? 'Favorite' : 'Avoid'}</span><b>${esc(m.name)}</b><button data-act="see" data-lat="${Number(m.lat)}" data-lon="${Number(m.lon)}">Show</button><button data-act="unmark" data-id="${esc(m.id)}">Remove</button></div>`).join('')}</div>` : ''; }
V.pick = {
  size: 'half', html: () => S.picking === 'fav' ? `${back(S.favBack || 'you')}<h1>Favorite a road</h1><p class="sub">Tap any road on the map, or search for it. New loops go out of their way for your favorites.</p><div id="spot"></div>${search('fav')}${marksHtml() ? `<h2>Roads you've marked</h2>${marksHtml()}` : ''}` : `${back('ride')}<h1>${S.picking === 'via' ? 'Where to?' : 'Start from'}</h1>${S.picking === 'via' ? `<p class="sub">Tap the map to drop a pin, or search. The loop goes there and comes home a different way.</p>${S.via ? '<div class="acts"><button data-act="setvia">Remove the pin</button></div>' : ''}` : `<div class="acts"><button data-act="fromhome">${ic('home')}Home</button>${geo ? `<button data-act="fromhere">${ic('locate')}Where I am</button>` : ''}</div>`}${search(S.picking)}`, enter() { if (S.picking === 'fav') { if (S.favBack !== 'past') { map.clearRoutes(); map.center(from(), 14); } showMarks(); } else map.clearRoutes(); if (S.picking === 'via') { S.stops = true; drawStops(); } wireSearch(); }, leave() { map.highlight(null); S.stops = $('#t-stops').getAttribute('aria-pressed') === 'true'; }
};
const search = k => `<div class="search"><input id="q" type="search" placeholder="Street, park, coffee shop or town" autocomplete="off" aria-label="Search places"><div class="list" id="hits"></div></div>`;
let index;
function buildIndex() {
  const T = mapRaw.towns, near = p => { let b = '', d = 1e9; for (const t of T) { if (t[0] > 3) continue; const x = Engine.dist(p, [t[2], t[3]]) * (t[0] === 1 ? 1 : .9); if (x < d) { d = x; b = t[1]; } } return b; };
  index = [...T.filter(t => t[0] < 5).map(t => ({ n: t[1], s: 'Town', lat: t[2], lon: t[3], w: 5 - t[0] })), ...roadsRaw.stops.map(s => ({ n: s[1], s: ({ c: 'Coffee', p: 'Park', b: 'Beach', v: 'Viewpoint' }[s[0]] || 'Place') + ', ' + near([s[2], s[3]]), lat: s[2], lon: s[3], w: 2 }))];
  const seen = new Map(); for (const e of roadsRaw.edges) { if (!e[6]) continue; const p = roadsRaw.nodes[e[0]], k = e[6]; let a = seen.get(k); if (!a) seen.set(k, a = []); if (a.some(q => Engine.dist(q, p) < 2500)) continue; a.push(p); index.push({ n: roadsRaw.names[k], s: null, p, lat: p[0], lon: p[1], w: 0, near }); }
}
const SHORT = { ave: 'avenue', av: 'avenue', rd: 'road', st: 'street', dr: 'drive', ln: 'lane', pl: 'place', blvd: 'boulevard', pkwy: 'parkway', ct: 'court', ter: 'terrace', terr: 'terrace', cir: 'circle', sq: 'square', hwy: 'highway', n: 'north', s: 'south', e: 'east', w: 'west', mt: 'mount' };
const town = x => x.town ?? (x.town = x.near ? x.near([x.lat, x.lon]) : x.s);
/* every word has to start a word of the name or of the town it's in, and at least one has to be the name's */
function lookup(said, H) {
  const out = [], has = (words, w) => words.some(q => q.startsWith(w) || (SHORT[w] && q === SHORT[w]));
  for (const x of index) {
    const words = x.words || (x.words = x.n.toLowerCase().replace(/['’.]/g, '').split(/[^a-z0-9]+/)), miss = said.filter(w => !has(words, w)); if (miss.length === said.length) continue;
    if (miss.length) { if (said.length - miss.length === 1 && Object.values(SHORT).includes(SHORT[said.find(w => !miss.includes(w))])) continue; const t = town(x).toLowerCase().split(/[^a-z]+/); if (!miss.every(w => has(t, w))) continue; }
    out.push([(has(words.slice(0, 1), said[0]) ? 0 : 4) + (words.length - said.length + miss.length) * .5 + Engine.dist([H.lat, H.lon], [x.lat, x.lon]) / 1500 - x.w, x]);
  }
  return out;
}
function wireSearch() {
  const q = $('#q'), box = $('#hits'); if (!index) buildIndex(); const H = home();
  const ask = () => {
    const said = q.value.toLowerCase().replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(w => w && w !== 'ny' && !/^\d{5}$/.test(w)); if (said.length > 1 && /^\d+$/.test(said[0])) said.shift();
    if (said.join('').length < 2) { S.hits = []; box.innerHTML = ''; return; }
    let m = []; for (let k = said.length; k && !m.length; k--) m = lookup(said.slice(0, k), H);
    S.hits = m.sort((a, b) => a[0] - b[0]).slice(0, 7).map(a => a[1]); box.innerHTML = S.hits.map((x, i) => `<button data-act="hit" data-i="${i}">${ic('pin')}<span><b>${esc(x.n)}</b>${esc(x.s || town(x))}</span></button>`).join('') || '<p class="sub">Nothing by that name on this map.</p>';
  };
  q.oninput = ask; q.onkeydown = e => { if (e.key === 'Enter' && S.hits && S.hits.length) { e.preventDefault(); q.blur(); A.hit({ dataset: { i: 0 } }); } };
}
async function chose(p) {                          // a place was picked by search or by tapping
  if (S.view === 'welcome') {
    const r = await Work('road', p).catch(() => null), at = { lat: p.lat, lon: p.lon, label: p.tap || p.here ? (r ? r.name : 'Home') : p.label || (r && r.name) || 'Home' }; if (S.view !== 'welcome') return; S.spot = at; map.setHome(at);
    $('#spot').innerHTML = `<button class="go wide" data-act="sethome">${ic('home')}Use this spot</button><p class="sub">${esc(at.label)}. Tap the map to move it.</p>`; $('#q').value = ''; $('#hits').innerHTML = ''; $('#sheet').scrollTop = 0; if (!p.tap) map.center(at, 16); return;
  }
  if (S.picking === 'fav') { const r = await Work('road', p.tap ? p : { lat: p.lat, lon: p.lon, name: p.label }).catch(() => null); if (S.view !== 'pick') return; if (!r) return toast('No road there. Zoom in and tap right on it.'); S.road = r; map.highlight(r.lines); if (!p.tap) map.center(r, 15); const m = markOf(r); $('#spot').innerHTML = `<div class="found"><h2>${esc(r.name)}</h2><p>${roadKind(r)}</p><div class="acts">${markBtns(m && m.kind)}</div></div>`; $('#hits').innerHTML = ''; $('#q').value = ''; $('#sheet').scrollTop = 0; return; }
  if (S.picking === 'via') return goTo(p); S.start = { lat: p.lat, lon: p.lon, label: p.label || 'Spot on the map' };
  map.setStart(S.start); S.routes = []; go('ride');
}
const roadKind = r => r.cls === 0 ? 'Car-free path' : r.stress > .65 ? 'Busy road' : r.stress > .38 ? 'Some traffic' : 'Quiet street';
const markOf = r => Store.list('marks').find(m => m.name === r.name && Engine.dist([m.lat, m.lon], [r.lat, r.lon]) < 1600);
const markBtns = k => `<button data-act="mark" data-k="${k === 'love' ? 'none' : 'love'}" aria-pressed="${k === 'love'}" class="fav">${heart(k === 'love')}${k === 'love' ? 'Favorite' : 'Make it a favorite'}</button><button data-act="mark" data-k="${k === 'avoid' ? 'none' : 'avoid'}" aria-pressed="${k === 'avoid'}">Avoid it</button>`;
/* a pin somewhere he'd like to go: the ride is as long as getting there and back a different way takes */
async function goTo(p) {
  let label = p.label; if (!label) { const r = await Work('road', p).catch(() => null); label = r && !/^(This road|Bike path)$/.test(r.name) ? `Your pin on ${r.name}` : 'Your pin'; }
  const v = { lat: p.lat, lon: p.lon, label }, q = await Work('reach', { from: from(), to: v }).catch(() => null); if (!q) return toast("There's no way to ride there on this map."); const n = Math.ceil(q.meters * 2.08 / MI); if (n > FAR) return toast(`That's about ${n} miles there and back, past the ${FAR}-mile limit.`);
  S.via = v; map.setPin(v); S.miles = Math.max(NEAR, n); S.fit = true; keepUI(); S.routes = []; S.seen = []; go('ride'); toast('Pin dropped. Slide the miles up for a longer way round.');
}
const setCfg = x => Store.put('settings', { ...cfg(), ...x, id: 'main' }).catch(fail);

/* ---------- live tracking ---------- */
const gpsOn = () => !!geo && !S.timer;   // S.timer: he chose to ride with only a clock
const recOpts = r => ({ route: r ? { line: r.line, cues: r.cues, meters: r.meters } : null, geo: gpsOn() ? geo : null, storage: safeLS, clock: () => Date.now(), speak: say, reroutes: gpsOn() && cfg().reroute !== false, onUpdate: live, onEvent: ev });
const safeLS = { getItem: k => { try { return localStorage.getItem(k); } catch { return null; } }, setItem: (k, v) => localStorage.setItem(k, v), removeItem: k => { try { localStorage.removeItem(k); } catch {} } };
/* two voices. On an iPhone the app's own, which plays over music and audiobooks; anywhere else, or if that one can't start, the phone's. */
const voice = Voice.player({ load: (f, v) => Voice.fetchPack('voice/', f, v), system: (t, wait) => sysSay(t, wait) });
/* Road names are fetched ahead of the ride: the ones on the route, and the ones around it in case of a wrong turn or a detour */
function namesNear(pts, reach = 1) { const C = .006, near = new Set(), out = new Set(); for (const [y, x] of pts) for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) near.add(`${Math.round(y / C) + i},${Math.round(x / C) + j}`); for (const e of roadsRaw.edges) { const p = roadsRaw.nodes[e[0]]; if (e[6] && near.has(`${Math.round(p[0] / C)},${Math.round(p[1] / C)}`)) out.add(roadsRaw.names[e[6]]); } return [...out]; }
const learn = (r, h) => { if (own() && cfg().voice !== false && (r || h)) voice.want(r ? [...r.cues.map(c => c.name).filter(Boolean), ...namesNear(Engine.decodeLine(r.line))] : namesNear([[h.lat, h.lon]], 5)).catch(() => {}); };
const own = () => voice.can && (!voice.mixes || cfg().over !== false); function say(t) { const wait = /^Mile /.test(t); own() ? voice.say(t, wait) : sysSay(t, wait); }
document.addEventListener('click', () => { if (S.rec && own()) voice.wake(); }, true);   // iOS only lets sound start from a tap, and a ride picked up after a restart hasn't had one
let uttered; function sysSay(t, wait) { try { const u = uttered = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 1; u.volume = 1; if (!wait && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel(); speechSynthesis.resume(); speechSynthesis.speak(u); } catch {} }   // kept in `uttered` or Safari may drop it half way
function begin(r, timer) { if (S.rec) return; gateOff(); S.timer = !!timer; Store.ls.set('timer', S.timer); if (geo) if (own()) voice.wake(); else try { speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch {}   // not both: even an empty one stops his music
  S.liveRoute = S.planned = r; S.planAt = 0; S.rr = null; S.pickN = 0; Store.ls.set('liveRoute', r && { ...r, edges: null }); S.rec = new Recorder(recOpts(r)); S.rec.setVoice(cfg().voice !== false); S.rec.start(); hudOpen(); if (gpsOn() && !('wakeLock' in navigator)) { S.warned = true; toast(AWAKE); } }
function hudOpen() {
  voice.hold = true; learn(S.liveRoute); document.body.classList.add('riding'); if (location.hash !== '#riding') history.pushState(null, '', '#riding'); $('#hud').hidden = false; $('#pop').hidden = true; const r = S.liveRoute;
  $('#hud').innerHTML = `<div class="cue" id="h-cue"></div><div class="dash"><p id="h-gps"></p><div class="gauges"><div><b id="h-mi">–</b><span>miles</span></div><div><b id="h-t">0:00</b><span>moving</span></div><div><b id="h-s">–</b><span id="h-sl">mph</span></div></div><dl class="tot"><div><dt>Total time</dt><dd id="h-tt">0:00</dd></div><div><dt>Stopped</dt><dd id="h-st">0:00</dd></div><div><dt>Average</dt><dd id="h-av">–</dd></div></dl><div class="ctl"><button data-act="mute" aria-label="Spoken directions" id="h-v">${ic(cfg().voice ? 'sound' : 'mute')}</button><button class="go" data-act="pause" id="h-p">${ic('pause')}Pause</button><button data-act="finish">Finish</button><button data-act="recenter" aria-label="Follow me">${ic('locate')}</button></div>${gpsOn() ? `<div class="two"><button class="plain" data-act="course">Change course</button><button class="plain" data-act="pocket">${ic('lock')}Pocket mode</button></div>` : ''}</div><div class="menu" id="h-menu" hidden></div>`;
  S.lastP = null; S.zoomed = false; toastOff(); map.clearHeat(); map.showStops([]); map.showTrack([]); live(S.live || { status: 'waiting', gps: gpsOn() ? 'waiting' : 'none', meters: 0, movingMs: 0, mph: 0 }); layout(); setTimeout(() => { if (S.rec && S.zoomed) map.follow(true); }, 500);
  if (r) map.showRoutes([{ id: 0, line: r.line, cues: r.cues, selected: true }], { fit: true }); else map.clearRoutes(); map.follow(gpsOn());
}
function live(s) {
  const was = S.live; S.live = s; if ($('#hud').hidden) return; pocketShow(); const r = S.liveRoute, T = (id, v) => { const e = $('#' + id); if (e && e.textContent !== v) e.textContent = v; };
  const on = gpsOn() && s.gps !== 'none', out = on && (s.gps === 'denied' || !s.seen || s.blind >= 12); if (S.gate && S.gate.riding && on && s.seen && !s.blind && s.gps !== 'denied') { gateOff(); toast('Tracking again.'); }   // `out`: nothing is being measured right now, so show dashes, never a zero that looks real
  T('h-mi', s.seen ? mi(s.meters) : '–'); T('h-t', clockT(s.movingMs)); T('h-tt', clockT(s.elapsedMs || 0)); T('h-st', clockT(s.stoppedMs || 0)); T('h-av', s.seen ? (s.avgMph || 0).toFixed(1) : '–'); const paused = s.status === 'paused';
  if (on) { T('h-s', out ? '–' : (s.mph || 0).toFixed(1)); T('h-sl', 'mph'); } else if (r) { T('h-s', mi(r.meters)); T('h-sl', 'route miles'); } else T('h-s', '–');
  if (!was || was.status !== s.status) $('#h-p').innerHTML = paused ? `${ic('play')}Resume` : `${ic('pause')}Pause`;
  const bad = !on || paused ? '' : s.gps === 'denied' ? 'Not tracking. Location is off.' : s.rough && s.blind >= 10 ? 'Not tracking. Your phone is only sharing a rough location.' : s.blind >= (!s.seen ? 20 : s.status === 'autopaused' ? 60 : 30) ? (s.seen ? 'GPS signal lost. Still timing.' : 'Not tracking yet. No GPS signal.') : '';
  const hg = $('#h-gps'), key = bad || (on && !s.seen && !paused ? 'find' : ''); if (hg.dataset.k !== key) { hg.dataset.k = key; hg.className = bad ? 'bad' : key; hg.innerHTML = bad ? `<b>${bad}</b><button data-act="gpsfix">Fix it</button>` : ''; layout(); }
  if (!bad) T('h-gps', (key && 'Finding you. If your phone asks, tap Allow.') || { none: S.timer ? 'Timer only. Speed and distance are off.' : 'No GPS in this view, so this is a timer with the turn list. The phone version tracks you live.', weak: 'Weak GPS signal', lost: 'GPS signal lost. Still timing.' }[paused ? '' : s.gps] || (s.status === 'autopaused' ? `Stopped ${clockT(s.stopMs || 0)}. Not counted in your average.` : paused ? `Paused ${clockT(s.stopMs || 0)}. Not counted in your average.` : s.remainingMeters != null && r ? `${mi(s.remainingMeters)} mi to go${s.etaMs ? ', back about ' + hm(Date.now() + s.etaMs) : ''}` : 'Tracking'));
  if (s.pos) { map.setPosition(s.pos); if (!S.zoomed) { S.zoomed = true; map.follow(true); } if (!S.lastP || Engine.dist(S.lastP, [s.pos.lat, s.pos.lon]) > 6) { S.lastP = [s.pos.lat, s.pos.lon]; if (s.status === 'riding') map.addTrack(S.lastP); } }
  const c = $('#h-cue'); let h = '';
  if (S.pinning) h = '<div class="stay pin"><p><b>Tap the map</b><span>Drop a pin where you want to go</span></p><button data-act="nopin">Cancel</button></div>';
  else if (s.offRoute) h = S.rerouting ? '<div class="off"><b>Rerouting</b><span>Finding the best way back on.</span></div>' : `<div class="off"><b>Off the route</b><span>${feet(s.offBy || 0)} away. Head back, or carry on and it will catch up.</span></div>`;
  else if (r) h = cueHtml(r, s);
  if (S.rr && Date.now() > S.rr.until) S.rr = null; if (S.rr && !S.pinning) h += `<div class="rr"><span>${esc(S.rr.text)}</span>${S.rr.act ? `<button data-act="${S.rr.act}">${S.rr.label}</button>` : ''}<button class="x" data-act="rrx" aria-label="Close">&times;</button></div>`;
  if (r && map.sel) { const L = r.cues[r.cues.length - 1].d || 1, q = s.next && s.next.cue; map.progress(Math.max(r === S.planned ? 0 : .5, (s.alongMeters || 0) / L * map.sel.L), q ? r.cues.findIndex(k => k.d === q.d && k.t === q.t) : S.step); }
  if (c.innerHTML !== h) { if (c.dataset.h !== h) { c.innerHTML = h; c.dataset.h = h; } }
}
/* the big sign: what to do next, how far, and what comes after that */
const arrow = t => ic(t[0]).replace('class="ic"', `class="ic ${t[1]}"`), signFor = c => TURN[c.t] || TURN.straight;
function cueHtml(r, s) {
  const total = r.cues[r.cues.length - 1].d || 1, bar = `<i class="along" style="--p:${Math.min(1, (s.alongMeters || 0) / total)}"></i>`;
  if (!s.next && (!gpsOn() || s.gps === 'none')) {
    S.step = S.step || 0; const c = r.cues[Math.min(S.step, r.cues.length - 1)], t = signFor(c);
    return `<div>${arrow(t)}<p><b>${t[2]}</b><span>${c.name ? esc(c.name) + ', ' : ''}mile ${(c.d / MI).toFixed(1)}</span></p></div><nav><button data-act="step" data-n="-1">Back</button><button data-act="step" data-n="1">Next turn</button></nav>`;
  }
  if (!s.next) return ''; const c = s.next.cue, t = signFor(c), m = s.next.inMeters, at = c.d - m, on = [...r.cues].reverse().find(k => k.d <= at + 15 && k.t !== 'finish'), road = c.name ? esc(c.name) : '';
  if (m > 500) return `<div class="stay">${arrow(TURN.straight)}<p><b>${far(m)}</b><span>${on && on.name ? 'Stay on ' + esc(on.name) : 'Keep going'}</span></p></div><div class="then">${arrow(t)}<span>Then ${t[2].toLowerCase()}${road ? ' on ' + road : ''}</span></div>${bar}`;
  const a = s.after, soon = a && !/finish|straight/.test(a.t) && a.d - c.d < 250 && a.d > c.d;
  return `<div class="${m < 60 ? 'now' : 'near'}">${arrow(t)}<p><b>${m < 25 ? 'Now' : feet(m)}</b><span>${t[2]}</span>${road ? `<strong>${road}</strong>` : ''}</p></div>${soon ? `<div class="then">${arrow(signFor(a))}<span>Then quickly ${signFor(a)[2].toLowerCase()}</span></div>` : ''}${bar}`;
}
/* ---- a new plan, mid-ride ---- */
const facing = () => { const p = S.live && S.live.pos; return p && { p: [p.lat, p.lon], hd: p.heading }; };
const finishAt = () => { const L = S.planned && S.planned.line ? Engine.decodeLine(S.planned.line) : null, q = L ? L[L.length - 1] : S.rec && S.rec.pts[0]; return q ? { lat: q[0], lon: q[1] } : home(); };
function replan(d, lead, note, name = '') {
  if (!d || !S.rec) return false; S.liveRoute = { ...d, name }; Store.ls.set('liveRoute', { ...S.liveRoute, edges: null }); S.rec.setRoute({ line: d.line, cues: d.cues, meters: d.meters, round: d.round }, lead); S.rr = note && { until: Date.now() + 75000, ...note };
  learn(d); map.showRoutes([{ id: 0, line: d.line, cues: d.cues, selected: true }], { fit: false }); map.follow(true); live(S.live); layout(); return true;
}
async function reroute(e) {
  const r = S.liveRoute, at = facing(); if (!r || !at || S.rerouting) return; if (r === S.planned) S.planAt = e.along || 0; S.rerouting = true; live(S.live); let d = null; const flip = e.reverse && r === S.planned && (e.along || 0) < 2500;
  try { d = await Work('reroute', { ...at, arcs: r.ver === S.ver ? r.arcs : null, line: r.line, along: e.along || 0, flip }); } catch (x) { console.error(x); }
  S.rerouting = false; if (!S.rec || S.liveRoute !== r) return; if (!S.live.offRoute) return live(S.live);
  if (!replan(d, flip ? 'Going the other way round.' : 'Rerouting.', { text: flip ? 'Same loop, other way round.' : 'Rerouted back to your loop.', act: 'myway', label: 'Go my own way' }, r.name)) { say('You’re off the route.'); live(S.live); }
}
const doing = async f => { if (S.planning) return; S.planning = true; try { await f(); } finally { S.planning = false; } };
function ev(e) { if (e.type === 'gps' && e.gps === 'denied') setTimeout(refused, 0); if (e.type === 'offroute' && geo && cfg().reroute !== false) reroute(e); if ((e.type === 'gap' || e.type === 'storage') && e.text) toast(e.text); if (geo && e.type === 'wakelock' && !e.on && !S.warned && document.visibilityState === 'visible') { S.warned = true; toast(AWAKE); } if ((e.type === 'offroute' || (e.type === 'cue' && e.stage === 'near')) && navigator.vibrate) navigator.vibrate(e.type === 'cue' ? 60 : [120, 80, 120]); }
const slow = (p, ms) => Promise.race([p, new Promise(ok => setTimeout(() => ok(null), ms))]);
async function finish() {
  const r = S.liveRoute, d = S.rec.finish(); gateOff(); await land(d, r, !gpsOn());
}
/* the ride is stored the moment it ends, with no button to press; naming, climbing and rating are added to it afterwards */
async function land(d, r, timerOnly) {
  const st = d.startedAt || Date.now() - (d.elapsedMs || 0); let ride, line;
  if (d.points && d.points.length > 8 && d.meters > 300) {
    const P = [d.points[0]], t = [d.t[0]]; for (let i = 1; i < d.points.length; i++) if (Engine.dist(d.points[i], P[P.length - 1]) > 8.2) { P.push(d.points[i]); t.push(d.t[i]); }
    line = Engine.encodeLine(P); ride = toRide({ name: (r && d.completed > .7 && r.name) || 'Ride', meters: d.meters, line }, { source: 'gps', t: Stats.encodeTimes(t), splits: d.splits || [], maxMph: d.maxMph || null });
  } else if (Math.max(d.elapsedMs || 0, d.movingMs || 0) > 12e4) ride = r && timerOnly ? toRide(r) : toRide({ name: 'Ride', meters: timerOnly ? 0 : d.meters || 0 }, { source: 'manual' });   // little or no GPS: keep the time, and he can add the miles
  if (ride) { ride.date = st; ride.movingMs = d.movingMs || null; ride.elapsedMs = d.elapsedMs || null; pend(ride, false, true); }
  if (S.rec) closeHud();
  if (!ride) { toast("Under two minutes and hardly any distance, so that one wasn't saved."); return go('ride'); }
  await Store.put('rides', ride).catch(fail); cloudGo();
  if (line) {
    const m = await slow(Work('track', { line }).catch(() => null), 8000);
    if (m) { if (ride.name === 'Ride' && m.name) ride.name = m.name; ride.up = m.up; ride.feat = m.feat; ride.prof = m.prof; if (S.pending && S.pending.id === ride.id) pend(ride, false, true); await Store.put('rides', ride).catch(fail); }
  }
  go('rate');
}
/* ---- location refused, or no GPS ----
   A ride must never look as if it's being tracked when it isn't. If location is refused at the start, the ride doesn't start: this page says so and how to fix it.
   Safari remembers a No for as long as the page is open, so asking again means loading the app again. After two it says No by itself, for a day from the last try. */
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STEPS = () => iPhone ? `<ol><li>Open <b>Settings</b>, then <b>Privacy &amp; Security</b>, then <b>Location Services</b>. Turn it on.</li><li>On that page tap <b>Safari Websites</b>. Choose <b>While Using the App</b> and turn on <b>Precise Location</b>.</li><li>Back in Settings, tap <b>Apps</b>, then <b>Safari</b>, then <b>Location</b>. Choose <b>Allow</b>.</li><li>Come back here and tap <b>Try again</b>.</li></ol><h2>Still off?</h2><p>After two No's an iPhone stops asking for a day. To clear that now: <b>Settings</b>, <b>General</b>, <b>Transfer or Reset iPhone</b>, <b>Reset</b>, <b>Reset Location &amp; Privacy</b>. Your other apps will ask for location again too.</p><p class="keep">Don't delete this app from your Home Screen. Rides that aren't uploaded would go with it.</p>` : `<ol><li>Turn on location in your phone or computer's settings.</li><li>In your browser, open this site's permissions and allow <b>Location</b>.</li><li>Come back here and tap <b>Try again</b>.</li></ol>`;
const GATE = {
  first: ["Your ride hasn't started", "Location was turned down, and without it there's no speed, distance or turn calls.", 'Ask me again', 'Then tap Start, and choose <b>Allow</b> when your phone asks.'],
  again: ["Your ride hasn't started", 'Your phone is still saying no to location. This fixes it:', 'Try again', ''],
  ready: ['Tap Start, then Allow', 'Your phone will ask to use your location. Choose <b>Allow</b>.', 'Start', ''],
  mid: ["This ride isn't being tracked", "Location was turned down. What you've ridden so far is safe.", 'Ask me again', 'Choose <b>Allow</b> when your phone asks. The ride picks up where it was.'],
  midagain: ["This ride isn't being tracked", "Your phone is still saying no to location. What you've ridden so far is safe.", 'Try again', ''],
  quiet: ['No GPS signal', "If your phone is asking about location, tap <b>Allow</b>. Otherwise stand in the open, away from buildings and trees, and give it half a minute.", 'Restart GPS', 'Your ride is kept, and picks up where it was.'],
  rough: ['Your phone is hiding exactly where you are', 'It only shares a rough area, which is no good for tracking a ride. Turn on <b>Precise Location</b>:', 'Try again', 'Your ride is kept, and picks up where it was.'],
  here: ['Location is off', "The app can't see where you are.", 'Ask me again', 'Choose <b>Allow</b> when your phone asks.'],
};
function gate(k, r = null) {
  const [h, p, b, n] = GATE[k], start = /first|again|ready/.test(k) && !/^mid/.test(k), open = /again|rough/.test(k); unpocket(); S.gate = { k, r, riding: /mid|quiet|rough/.test(k) }; const e = $('#gate');
  e.innerHTML = `<div><span class="big">${ic('locate')}</span><h1 tabindex="-1">${h}</h1><p>${p}</p>${open ? STEPS() : ''}<button class="go wide" data-act="${k === 'ready' ? 'gatego' : 'gateask'}">${b}</button>${n ? `<p class="fine">${n}</p>` : ''}${open || k === 'ready' ? '' : `<details><summary>It doesn't ask, or it's still off</summary>${STEPS()}</details>`}<button class="plain" data-act="gatex">${S.gate.riding ? 'Back to the ride' : 'Not now'}</button>${start ? '<button class="plain" data-act="gatetimer">Use only a timer, with no speed or distance</button>' : ''}</div>`;
  e.hidden = false; e.scrollTop = 0; toastOff(); e.querySelector('h1').focus({ preventScroll: true });
}
function gateOff() { S.gate = null; $('#gate').hidden = true; }
/* the phone said no. Nothing measured yet: call the start off. Otherwise keep the ride and say it's not being tracked. */
function refused() {
  if (!S.rec || !S.live || S.live.gps !== 'denied') return; const r = S.liveRoute, again = Date.now() - (S.asked || 0) < 6e5;
  if (!S.live.seen && !S.rec.pts.length && S.live.elapsedMs < 12e4) { S.rec.discard(); closeHud(); history.replaceState(null, '', '#' + (S.view || 'ride')); show(); return gate(again ? 'again' : 'first', r); }
  gate(again ? 'midagain' : 'mid', r);
}
function askAgain() { const g = S.gate || {}; if (S.rec) S.rec._save(true); Store.ls.set('retry', { at: Date.now(), k: g.k, r: g.r && { ...g.r, edges: null } }); location.reload(); }
/* A locked phone suspends every web app, GPS and voice with it. So instead of locking: a black screen that ignores touches while everything keeps running. */
const AWAKE = 'This phone may lock itself, and that stops GPS. Set Auto-Lock to Never for the ride.';
function pocket() {
  if (!S.rec || $('#pocket')) return; const e = document.createElement('div'); e.id = 'pocket'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-label', 'Pocket mode'); $('#h-menu').hidden = true;
  e.innerHTML = `<p id="k-n"></p><p id="k-s"></p><button id="k-u"><i></i><span>${ic('lock')}Hold to unlock</span></button><p class="tip">Still tracking${cfg().voice !== false ? ' and calling turns' : ''}. Don't press the side button.</p>`; document.body.append(e); document.body.classList.add('pocketed');
  const u = $('#k-u'); let t = 0, dim; const wake = () => { e.classList.add('lit'); clearTimeout(dim); dim = setTimeout(() => e.classList.remove('lit'), 6000); }, stop = () => { clearTimeout(t); u.classList.remove('on'); };
  e.onpointerdown = wake; e.oncontextmenu = x => x.preventDefault(); e.addEventListener('touchmove', x => x.preventDefault(), { passive: false });
  u.onpointerdown = x => { x.preventDefault(); wake(); u.classList.add('on'); clearTimeout(t); t = setTimeout(unpocket, 1100); }; u.onpointerup = u.onpointercancel = u.onpointerleave = stop; u.onclick = x => { if (!x.detail) unpocket(); };   // no detail: a keyboard or VoiceOver press
  wake(); pocketShow(); u.focus({ preventScroll: true });
}
function unpocket() { const e = $('#pocket'); if (e) e.remove(); document.body.classList.remove('pocketed'); }
function pocketShow() { if (!$('#pocket')) return; const s = S.live || {}, st = s.status; $('#k-n').textContent = `${mi(s.meters || 0)} mi`; $('#k-s').textContent = gpsOn() && (s.gps === 'lost' || s.gps === 'denied' || !s.seen || s.blind >= 30) ? 'Not tracking. No GPS' : st === 'autopaused' ? 'Stopped' : st === 'paused' ? 'Paused' : clockT(s.movingMs || 0); }
function closeHud() { unpocket(); voice.rest(); S.rec = null; S.rr = null; S.pinning = false; S.planned = null; map.setPin(S.via); S.live = null; S.step = 0; S.lastP = null; Store.ls.set('liveRoute', null); $('#hud').hidden = true; document.body.classList.remove('riding'); map.follow(false); map.setPosition(null); map.showTrack([]); setTimeout(layout, 30); }

/* ---------- files ---------- */
async function give(name, text) {
  if (self.claude) { const ext = name.split('.').pop(), d = ext === 'json' && await claude.use('downloads'); if (d) try { await d.save({ filename: name, data: text }); return toast('Saved.'); } catch (e) { if (e.code === 'declined') return; }
    try { await navigator.clipboard.writeText(text); return toast(`Copied. Paste it into a file called ${name}.`); } catch { return toast('Copying was blocked here.'); } }
  const f = new File([text], name, { type: 'application/octet-stream' }); if (navigator.canShare && navigator.canShare({ files: [f] }) && /Mobi|Android|iP/.test(navigator.userAgent)) try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const slug = s => (s || 'ride').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ride';
$('#file').onchange = async e => {
  const F = [...e.target.files]; e.target.value = ''; const got = [], miss = []; let bad = '', dup = 0; const R = rides();
  const src = []; for (const f of F) try {
    const h = new Uint8Array(await f.slice(0, 4).arrayBuffer()); if (h[0] !== 0x50 || h[1] !== 0x4b) { src.push(f); continue; }
    let last = 0; toast('Opening that zip…'); const z = await Stats.openZip(f, x => { const n = Math.round(x * 100); if (n >= last + 5) { last = n; toast(`Looking for bike rides, ${n}%`); } }); z.files.forEach((q, i) => src.push({ name: q.name, health: z.health, at: z.files.length > 3 ? `Adding ride ${i + 1} of ${z.files.length}` : '', arrayBuffer: q.open }));
  } catch (x) { bad = x.message || `Couldn't read ${f.name}.`; miss.push(f.name); }
  for (const f of src) try { if (f.at) toast(f.at);
    if (/\.json$/i.test(f.name)) { let b; try { b = JSON.parse(await f.text()); } catch { throw new Error('That backup is damaged or cut short. Try saving it again.'); } if (!b || b.app !== 'long-way-home') throw new Error("That file isn't a Long Way Home backup."); let n = 0; for (const c of ['rides', 'saved', 'marks', 'settings']) for (const d of b[c] || []) if (d && d.id) { await Store.put(c, d); n += c === 'rides'; } toast(`Restored ${plural(n, 'ride')}.`); S.routes = []; show(); continue; }
    for (const t of await Stats.parseFile(f.name, await f.arrayBuffer())) {
      const P = [], tt = []; t.points.forEach((p, i) => { if (!P.length || Engine.dist(p, P[P.length - 1]) > 8.2) { P.push(p); if (t.times) tt.push(t.times[i]); } }); if (P.length < 3) { bad = 'That ride is too short to add.'; miss.push(f.name); continue; }
      const d = await Work('track', { line: Engine.encodeLine(P) }), date = t.date ? +new Date(t.date) : Date.now(); if (R.concat(got).some(r => Math.abs(r.date - date) < (f.health ? 9e5 : 6e4) && Math.abs(r.meters - d.meters) < (f.health ? Math.max(300, d.meters * .06) : 300))) { dup++; continue; }
      const s0 = tt[0], el = tt.length ? (tt[tt.length - 1] - s0) * 1000 : null; let mv = 0; for (let i = 1; i < tt.length; i++) { const dt = tt[i] - tt[i - 1], v = Engine.dist(P[i - 1], P[i]) / (dt || 1); if (dt < 60 && v > .7 || v > 1.2) mv += dt; }
      const sm = d.line && Engine.decodeLine(d.line).length === P.length; got.push(toRide({ name: (f.health ? d.name || 'Ride' : t.name) || d.name || f.name.replace(/\.\w+(\.gz)?$/, ''), meters: d.meters, up: d.up, line: sm ? d.line : Engine.encodeLine(P), feat: d.cover > .4 ? d.feat : null, prof: d.prof }, { source: 'import', date, elapsedMs: el, movingMs: mv ? mv * 1000 : null, maxMph: t.times ? Stats.timing(t.points, t.times).maxMph : null, t: tt.length === P.length ? Stats.encodeTimes(tt.map(x => x - s0)) : null }));
    }
  } catch (x) { bad = x.message || `Couldn't read ${f.name}.`; miss.push(f.name); }
  const but = miss.length ? miss.length === 1 ? ` Couldn't use ${miss[0]}.` : ` Couldn't use ${miss.length} of the files.` : dup ? ` ${dup === 1 ? 'One was' : dup + ' were'} already here.` : '';
  if (got.length === 1) { pend(got[0]); go('rate'); if (but) toast(but.trim()); return; }
  let n = 0; for (const r of got) try { await Store.put('rides', r); n++; } catch (e) { fail(e); }
  if (got.length) { S.routes = []; go('log'); if (n === got.length) toast(`Added ${n} rides. Tap one to rate it.${but}`); } else if (bad) toast(bad); else if (dup) toast(dup === 1 ? 'You already have that ride.' : 'You already have those rides.');
};

/* ---------- actions ---------- */
const cur = i => i != null ? S.routes[i] : S.route;
const A = {
  mood(b) { const k = b.dataset.k; S.moods.has(k) ? S.moods.delete(k) : S.moods.add(k); if (S.moods.has(k)) { if (k === 'flat') S.moods.delete('hills'); if (k === 'hills') S.moods.delete('flat'); } document.querySelectorAll('#moods button').forEach(x => x.setAttribute('aria-pressed', S.moods.has(x.dataset.k))); keepUI(); find(); },
  nudge(b) { S.miles = Math.max(NEAR, Math.min(FAR, S.miles + +b.dataset.n)); $('#miles').value = S.miles; times(); keepUI(); S.seen = []; find(); },
  areason() { S.areasOn = !S.areasOn; S.areasOpen = S.areasOn && !S.areas.length; keepUI(); drawAreas(); if (S.areas.length) { S.seen = []; find(); } }, areasopen() { S.areasOpen = !S.areasOpen; S.aq = ''; drawAreas(); },
  area(b) { const k = b.dataset.k, i = S.areas.findIndex(a => a.name === k); if (i >= 0) S.areas.splice(i, 1); else { if (S.areas.length >= 8) return toast('Eight areas is the most for one ride.'); const a = S.places.find(a => a.name === k); if (!a) return; S.areas.push({ name: a.name, lat: a.lat, lon: a.lon }); } areasChanged(); }, areaoff(b) { S.areas = S.areas.filter(a => a.name !== b.dataset.k); areasChanged(); },
  turn(b) { stepTo(+b.dataset.i); }, stepoff() { stepOff(true); }, fly() { fly(); },
  usenext(b) { S.miles = +b.dataset.n; keepUI(); S.routes = []; show(); },
  shuffle() { S.seed = S.seed % 9000 + 7; keepUI(); find({ more: true, now: true }); },
  card(b, e) { if (!e.target.closest('button')) { const i = +b.dataset.i; if (i === S.sel) A.open(b); else pickCard(i, true); } },
  open(b) { S.sel = +b.dataset.i; S.route = S.routes[S.sel]; go('route'); },
  start(b) { begin(cur(b.dataset.i)); }, free() { begin(null); },
  gateask() { askAgain(); }, gatego() { begin(S.gate.r); }, gatex() { gateOff(); }, gatetimer() { begin(S.gate.r, true); },
  gpsfix() { const s = S.live || {}; gate(s.gps === 'denied' ? (Date.now() - (S.asked || 0) < 6e5 ? 'midagain' : 'mid') : s.rough ? 'rough' : 'quiet', S.liveRoute); },
  saved(b) { S.route = Store.get('saved', b.dataset.id); go('route'); },
  async save() { const r = S.route; if (r.id && Store.get('saved', r.id)) { const o = Store.get('saved', r.id); await Store.del('saved', r.id); r.id = null; toast('Removed from saved loops.', 'Undo', () => { r.id = o.id; Store.put('saved', o); show(); }); } else { r.id = Store.id(); const { edges, set, ...k } = r; Store.put('saved', { ...k, at: Date.now() }).catch(fail); toast('Saved. Find it at the bottom of the Ride tab.'); } show(); },
  async flip() { const r = S.route, d = await Work('reverse', { arcs: r.arcs }); if (!d) return toast("One-way streets mean it can't be reversed."); S.route = { ...d, name: r.name, stop: r.stop, role: r.role }; if (S.routes[S.sel] === r) S.routes[S.sel] = S.route; show(); toast('Now going the other way round.'); },
  did() { pend(toRide(S.route)); go('rate'); },
  gpx() { give(slug(S.route.name) + '.gpx', Stats.toGPX(S.route)); }, gpxr(b) { const r = Store.get('rides', b.dataset.id); give(slug(r.name) + '.gpx', Stats.toGPX(r)); },
  see(b) { sheetTo(wide.matches ? 'half' : 'peek'); map.center({ lat: +b.dataset.lat, lon: +b.dataset.lon }, 15); map.setCursor([+b.dataset.lat, +b.dataset.lon]); },
  pick(b) { S.picking = b.dataset.k; go('pick'); }, welcome() { go('welcome'); }, setvia() { S.via = null; map.setPin(null); S.routes = []; go('ride'); }, fromhome() { S.start = null; map.setStart(null); S.routes = []; go('ride'); },
  async fromhere() { const p = await whereami(); if (p) chose({ ...p, label: 'Where I am', here: true }); },
  async sethome() { const at = S.spot; if (!at) return; await setCfg({ home: at }); S.start = null; map.setStart(null); S.routes = []; go('ride'); toast('Home is set.'); },
  hit(b) { const x = S.hits[+b.dataset.i]; chose({ lat: x.lat, lon: x.lon, label: x.n }); },
  add() { go('add'); }, import() { $('#file').click(); }, typed() { pend(toRide({ name: 'Ride', meters: 0 }, { source: 'manual' })); go('rate'); },
  draw() { S.draw = []; S.drawn = null; go('draw'); }, undo() { S.draw.pop(); drawing(); }, loopit() { if (S.draw.length > 1) { S.draw.push(S.draw[0]); drawing(); } }, drawx() { S.draw = []; history.length > 1 ? history.back() : go('ride'); },
  drawlog() { if (!S.drawn) return toast('Tap at least two points first.'); pend(toRide(S.drawn, { source: 'draw' })); go('rate'); }, drawride() { if (!S.drawn) return toast('Tap at least two points first.'); S.route = S.drawn; go('route'); },
  past(b) { S.past = b.dataset.id; go('past'); }, moreRides() { S.more = (S.more || 40) + 60; show(true); }, wk(b) { $('#wkcap').textContent = b.dataset.t; },
  stkind(b) { const st = statState(); if (b.dataset.k !== 'all' && st.kind === 'all') st.at = Date.now(); st.kind = b.dataset.k; show(true); },
  stmove(b) { const st = statState(); st.at = Stats.span(st.kind, st.at, +b.dataset.n).start; show(true); }, stmet(b) { statState().metric = b.dataset.k; show(true); },
  sthist(b) { statState().hist = b.dataset.k; S.histN = 0; show(true); }, sthistmore() { S.histN = (S.histN || 12) + 26; show(true); },
  stgo(b) { const st = statState(); st.kind = b.dataset.k === 'day' ? 'week' : b.dataset.k; st.at = +b.dataset.n; show(true); $('#sheet').scrollTop = 0; $('.when h2').tabIndex = -1; $('.when h2').focus({ preventScroll: true }); },
  stbar(b) { document.querySelectorAll('.cols .on').forEach(x => x.classList.remove('on')); b.classList.add('on'); const c = $('#stcap'); c.textContent = b.dataset.t; if (b.dataset.k) { const o = document.createElement('button'); o.dataset.act = 'stgo'; o.dataset.k = b.dataset.k; o.dataset.n = b.dataset.n; o.textContent = 'Open'; c.append(' ', o); } },
  stday(b, e) { const r = b.querySelector('svg').getBoundingClientRect(), c = Math.floor((e.clientX - r.left) / 16), w = Math.floor((e.clientY - r.top - 18) / 16); if (c < 0 || c > 52 || w < 0 || w > 6) return; const n = +b.dataset.n + c * 7 + w, d = rides().filter(q => Stats.dayNo(q.date) === n); if (n > Stats.dayNo(Date.now())) return; $('#heatcap').textContent = `${new Date(n * 864e5).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}: ${d.length ? `${mi(d.reduce((t, q) => t + q.meters, 0))} mi` : 'no ride'}`; },
  update() { S.fresh && S.fresh.postMessage('now'); },
  seg(b) { const g = S.segs.find(x => x.id === b.dataset.id); if (!g) return; map.showRoutes([{ id: 0, line: g.line, selected: true }], { fit: true }); if (!wide.matches) sheetTo('peek'); },
  async rerate(b) { const r = { ...Store.get('rides', b.dataset.id), rating: +b.dataset.n }; Store.put('rides', r).catch(fail); S.routes = []; show(true); toast('Got it. Suggestions updated.'); },
  async again(b) { const r = Store.get('rides', b.dataset.id), pts = Engine.decodeLine(r.line), d = await Work('again', { line: r.line }).catch(() => null); S.route = d ? { ...d, name: r.name } : { ...r, id: null, cues: [{ d: 0, t: 'start', name: '', at: pts[0] }, { d: r.meters, t: 'finish', name: '', at: pts[pts.length - 1] }] }; go('route'); },
  edit(b) { pend(Store.get('rides', b.dataset.id), true); go('rate'); },
  del(b) { askDel(b.dataset.id, 1); }, del2(b) { askDel(b.dataset.id, 2); }, delno: askOff,
  async del3(b) { askOff(); const r = Store.get('rides', b.dataset.id); if (!r) return; try { await Store.bin('rides', r); } catch (e) { return fail(e); } S.routes = []; go('log'); toast(BINNED, 'Undo', () => putBack(r.id)); }, unbin(b) { return putBack(b.dataset.id); },
  stars(b) { S.pending.rating = +b.dataset.n; pull(); document.querySelectorAll('.bigstars button').forEach((x, i) => { x.classList.toggle('on', i < S.pending.rating); x.setAttribute('aria-checked', i + 1 === S.pending.rating); }); $('#starw').textContent = STARS[S.pending.rating]; },
  tag(b) { const k = b.dataset.k, t = S.pending.tags, i = t.indexOf(k); i < 0 ? t.push(k) : t.splice(i, 1); b.setAttribute('aria-pressed', i < 0); pull(); },
  async keep() { pull(); clearTimeout(autoT); const own = auto(S.pending), { editing, stored, ...r } = S.pending; if (!own && !(r.meters > 100)) { toast('Add the miles first.'); const m = $('#f-mi'); if (m) m.focus(); return; }
    if (later(r)) { toast('That date is in the future.'); $('#f-date').focus(); return; } const v = r.movingMs ? r.meters / MI / (r.movingMs / 36e5) : 0; if (v > 40 && $('#f-h')) { toast(`${mi(r.meters)} miles in ${dur(r.movingMs)} is ${Math.round(v)} mph. Check the miles and time.`); ($('#f-mi') || $('#f-h')).focus(); return; }
    r.name = r.name || 'Ride'; try { await Store.put('rides', r); } catch (e) { return fail(e); } S.pending = null; Store.ls.set('pending', null); S.past = r.id; S.routes = []; go(editing ? 'past' : 'log'); toast(!(r.meters > 0) ? 'Saved. Open it in the Log any time to add the miles.' : r.rating ? 'Saved. Your next loops will reflect it.' : 'Saved.'); },
  async toss() { pull(); const { editing, stored, ...r } = S.pending, blank = !(r.meters > 0 || r.movingMs); if (!blank) try { await Store.bin('rides', r); } catch (e) { return fail(e); }
    S.pending = null; Store.ls.set('pending', null); S.routes = []; go('log'); toast(blank ? 'Not added.' : 'Not added. You can put it back from the Log for 30 days.', 'Undo', () => { if (!blank) return putBack(r.id, true); pend(r); go('rate'); }); },
  unedit() { S.pending = null; Store.ls.set('pending', null); go('past'); },
  set(b) { setCfg({ [b.dataset.k]: b.dataset.v }); S.routes = []; show(true); }, goal(b) { setCfg({ goal: Math.max(0, Math.min(300, (cfg().goal || 0) + +b.dataset.n)) }); show(true); }, flipset(b) { setCfg({ [b.dataset.k]: !cfg()[b.dataset.k] }); S.routes = []; show(true); },
  unmark(b) { const m = Store.get('marks', b.dataset.id); Store.del('marks', m.id); S.routes = []; show(true); toast(`${m.name} is back to normal.`, 'Undo', () => { Store.put('marks', m); show(true); }); },
  mark(b) { const r = S.road; $('#pop').hidden = true; map.highlight(null); const old = markOf(r); if (old) Store.del('marks', old.id); if (b.dataset.k !== 'none') Store.put('marks', { id: Store.id(), kind: b.dataset.k, name: r.name, lat: r.lat, lon: r.lon, at: Date.now() }).catch(fail); toast(b.dataset.k === 'love' ? `${r.name} is a favorite. New loops will use it more.` : b.dataset.k === 'avoid' ? `Loops will stay off ${r.name}.` : 'Mark removed.'); S.routes = []; if (S.view === 'ride') setTimeout(() => find({ now: true }), 60); else if (S.view === 'pick') setTimeout(() => S.view === 'pick' && show(true), 60); },
  startroad() { const r = S.road; $('#pop').hidden = true; map.highlight(null); S.start = { lat: r.lat, lon: r.lon, label: r.name }; map.setStart(S.start); S.routes = []; go('ride'); }, viaroad() { const r = S.road; $('#pop').hidden = true; map.highlight(null); return goTo({ lat: r.lat, lon: r.lon, label: r.pin ? '' : r.name }); }, popx() { $('#pop').hidden = true; map.highlight(null); map.setPin(S.via); },
  async locate() { const p = await whereami(); if (p) { map.setPosition(p); map.center(p, 15); } }, stops(b) { S.stops = !S.stops; b.setAttribute('aria-pressed', S.stops); drawStops(); }, heat(b) { S.heat = !S.heat; b.setAttribute('aria-pressed', S.heat); const L = Store.list('rides').filter(r => r.line).map(r => r.line); if (S.heat && !L.length) toast('Nothing to show until you log a ride.'); S.heat ? map.showHeat(L) : map.clearHeat(); },
  backup() { give(`long-way-home-${new Date().toLocaleDateString('en-CA')}.json`, JSON.stringify({ app: 'long-way-home', v: 1, rides: Store.list('rides'), saved: Store.list('saved'), marks: Store.list('marks'), settings: Store.list('settings') })); },
  cloudset() { go('cloud'); }, cloudnow() { return cloud.sync(); }, cloudoff() { cloud.off(); show(true); toast('Uploading is off. What was uploaded is still online.'); },
  async cloudon(b) {
    if (b.disabled) return; const code = $('#c-code').value, mail = $('#c-mail').value, pass = $('#c-pass').value; b.disabled = true; b.textContent = 'Checking…'; Store.ls.set('cloudCode', code);
    try { const n = await cloud.on(code, mail, pass); S.routes = []; go('you'); toast(n ? `Uploading is on, and ${plural(n, 'ride')} came back to this phone.` : 'Uploading is on.'); } catch (e) { b.disabled = false; b.textContent = 'Turn on'; toast(e.kind ? e.message : "That didn't work. Try again."); }
  },
  install() { S.install.prompt(); S.install = null; show(true); },
  pause() { const p = S.live && S.live.status === 'paused'; p ? S.rec.resume() : S.rec.pause(); }, mute() { const v = !cfg().voice; setCfg({ voice: v }); S.rec.setVoice(v); $('#h-v').innerHTML = ic(v ? 'sound' : 'mute'); if (!v) { voice.stop(); try { speechSynthesis.cancel(); } catch {} } }, recenter() { map.follow(true); }, step(b) { S.step = Math.max(0, Math.min(S.liveRoute.cues.length - 1, (S.step || 0) + +b.dataset.n)); const c = S.liveRoute.cues[S.step]; live(S.live); if (c.at) { map.setCursor(c.at); map.center({ lat: c.at[0], lon: c.at[1] }, 16); } },
  finish(b) { if (b.dataset.sure) return finish(); b.dataset.sure = 1; b.classList.add('sure'); b.innerHTML = 'Tap to end'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.classList.remove('sure'); b.textContent = 'Finish'; } }, 3500); },
  course() {
    const e = $('#h-menu'); if (!e.hidden) return void (e.hidden = true); const s = S.live || {}, left = Math.max(2, Math.round((s.remainingMeters || 0) / MI)), b = (act, icon, t, d) => `<button data-act="${act}">${ic(icon)}<span><b>${t}</b>${d}</span></button>`;
    e.innerHTML = `<h2>Change course</h2>${b('myway', 'swap', 'Keep going this way', S.liveRoute ? `A new way to finish, about ${left} miles` : 'A loop back from here')}${b('hudpin', 'pin', 'Go to a spot', 'Tap the map, then loop back from there')}${b('takehome', 'home', 'Take me home', 'The shortest calm way')}${S.planned && S.liveRoute !== S.planned ? b('oldloop', 'back', 'Back to my first loop', 'Pick it up again farther along') : ''}${S.liveRoute ? b('noroute', 'bike', 'No directions', 'Just track the ride') : ''}<button class="plain" data-act="course">Cancel</button>`; e.hidden = false; e.querySelector('button').focus({ preventScroll: true });
  },
  look(b) { const v = b.dataset.v, h = document.documentElement; Store.ls.set('theme', v === 'auto' ? null : v); if (v === 'auto') delete h.dataset.theme; else h.dataset.theme = v; retheme(); b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', x === b)); },
  pocket,
  rrx() { S.rr = null; live(S.live); },
  myway: () => doing(async () => {
    $('#h-menu').hidden = true; const at = facing(); if (!at) return toast('Needs a GPS fix first.'); const left = S.liveRoute && S.live.remainingMeters ? S.live.remainingMeters / MI : Math.max(3, S.live.meters / MI), d = await Work('onward', { ...at, to: finishAt(), miles: S.wayMi || (S.wayMi = Math.max(1, left)), been: S.rec.pts.length > 8 ? Engine.encodeLine(S.rec.pts) : null, pick: S.pickN++ });
    clearTimeout(S.wayT); S.wayT = setTimeout(() => { S.wayMi = 0; S.pickN = 0; }, 75000); if (!replan(d, `New route, ${mi(d ? d.meters : 0)} miles to the finish.`, d && { text: `Your way: ${mi(d.meters)} mi to the finish.`, act: 'myway', label: 'Try another' })) toast("Couldn't find a way on from here. Try again on a road."); }),
  hudpin() { $('#h-menu').hidden = true; if (!facing()) return toast('Needs a GPS fix first.'); S.pinning = true; map.follow(false); map.center(S.live.pos, 13); live(S.live); }, nopin() { S.pinning = false; map.follow(true); map.center(S.live.pos, 16); live(S.live); },
  takehome: () => doing(async () => { $('#h-menu').hidden = true; const at = facing(); if (!at) return toast('Needs a GPS fix first.'); const d = await Work('onward', { ...at, to: home(), miles: 0 }) || await Work('toward', { from: S.live.pos, to: home() }); if (!replan(d, 'Taking you home.', d && { text: `${mi(d.meters)} miles home, on the calmest roads.` })) toast("Couldn't find a way from here."); }),
  oldloop: () => doing(async () => { $('#h-menu').hidden = true; const at = facing(), r = S.planned; if (!at) return toast('Needs a GPS fix first.'); const d = await Work('reroute', { ...at, arcs: r.ver === S.ver ? r.arcs : null, line: r.line, along: S.planAt || 0 }); if (!replan(d, 'Back to your loop.', { text: 'Heading back to your first loop.' }, r.name)) toast("Couldn't find a way back to it from here."); }),
  noroute() { $('#h-menu').hidden = true; S.liveRoute = null; S.rr = null; Store.ls.set('liveRoute', null); S.rec.setRoute(null); map.clearRoutes(); map.follow(true); live(S.live); layout(); toast('Directions off. Still tracking.'); },
  mile(b) { const r = Store.get('rides', S.past), n = +b.dataset.n, on = b.classList.contains('on'); document.querySelectorAll('.sp tr.on').forEach(x => x.classList.remove('on')); if (on) { map.highlight(null); return map.fit(r.line); } b.classList.add('on'); const p = Engine.decodeLine(r.line), k = Engine.lineLen(p) / r.meters, a = n * MI * k, z = a + MI * k, o = []; let L = 0; for (let i = 0; i < p.length; i++) { if (i) L += Engine.dist(p[i - 1], p[i]); if (L >= a - 5 && L <= z + 5) o.push(p[i]); } if (o.length > 1) { const l = Engine.encodeLine(o); map.highlight(l); map.fit(l); } },
  fit(b) { const r = Store.get('rides', b.dataset.id); give(slug(r.name) + '.fit', Stats.toFIT(r)); }, hear() { if (own()) voice.wake(); say('In 500 feet, turn left on Weaver Street.'); },
  favs() { S.favBack = S.view === 'pick' ? S.favBack : S.view === 'past' ? 'past' : S.view === 'you' ? 'you' : 'ride'; S.picking = 'fav'; S.view === 'pick' ? show() : go('pick'); }
};
async function ridePin(p) {
  if (S.planning) return; const at = facing(); if (!at) return; S.pinning = false; map.setPin(p); await doing(async () => { const d = await Work('byway', { ...at, spot: p, to: finishAt() }); if (!replan(d, 'New route to your pin.', d && { text: `To your pin, then back: ${mi(d.meters)} mi.`, act: 'hudpin', label: 'Move pin' })) { map.setPin(null); toast("There's no way to ride there on this map."); live(S.live); } }); map.center(S.live.pos, 16); map.follow(true);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && A[b.dataset.act]) { if (b.tagName === 'BUTTON') e.stopPropagation(); Promise.resolve(A[b.dataset.act](b, e)).catch(x => { console.error(x); toast('Something went wrong there. Try again.'); }); } });
document.addEventListener('input', e => { if (e.target.id === 'aq') { S.aq = e.target.value; $('#ahits').innerHTML = areaRows(); } else if (e.target.id === 'miles') { S.miles = +e.target.value; S.fit = false; times(); keepUI(); S.seen = []; find(); } else if (/^f-/.test(e.target.id)) pull(); });
function whereami() { return new Promise(ok => { if (!geo) return ok(null); geo.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }), e => { if (e && e.code === 1 && !S.rec) gate('here'); else toast("Couldn't get your location. Try again outside."); ok(null); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }); }); }
function drawStops(only) { if (!map) return; if (S.stops) map.showStops(roadsRaw.stops.map(s => ({ kind: s[0], name: s[1], lat: s[2], lon: s[3] }))); else map.showStops(only || []); }
const showMarks = () => map && S.markLines && map.setMarks(S.markLines);

/* ---------- shell ---------- */
const SIZE = { peek: .26, half: .61, tall: .72, full: .92 }; let size = 'half';
function sheetTo(k) { size = k; layout(); }
function layout() { const h = innerHeight, W = wide.matches, riding = document.body.classList.contains('riding'), up = S.view === 'draw' && !W ? $('#sheet').offsetHeight : h * SIZE[size]; document.documentElement.style.setProperty('--sheet', Math.round(up) + 'px'); if (!map) return; if (riding) { const d = $('.dash'), q = $('#h-cue'); map.setPadding(W ? { top: 40, right: 40, bottom: 40, left: 440 } : { top: (q ? q.offsetHeight : 0) + 24, right: 24, bottom: (d ? d.offsetHeight : 200) + 20, left: 24 }); } else map.setPadding(W ? { top: 40, right: 70, bottom: 40, left: 460 } : { top: 44, right: 66, bottom: Math.min(up, h * .74) + 24, left: 28 }); }
{ const g = $('#grip'), sh = $('#sheet'); let y0 = null, h0, moved; g.onpointerdown = e => { y0 = e.clientY; h0 = sh.offsetHeight; moved = 0; g.setPointerCapture(e.pointerId); sh.classList.add('drag'); }; g.onpointermove = e => { if (y0 == null) return; moved = Math.max(moved, Math.abs(e.clientY - y0)); document.documentElement.style.setProperty('--sheet', Math.max(90, Math.min(innerHeight * .94, h0 + y0 - e.clientY)) + 'px'); }; const end = () => { if (y0 == null) return; y0 = null; sh.classList.remove('drag'); if (moved < 6) return sheetTo(size === 'peek' ? 'half' : size === 'half' ? 'full' : 'peek'); const f = sh.offsetHeight / innerHeight; sheetTo(Object.entries(SIZE).reduce((a, b) => Math.abs(b[1] - f) < Math.abs(a[1] - f) ? b : a)[0]); }; g.onpointerup = g.onpointercancel = end; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sheetTo(size === 'full' ? 'half' : 'full'); } }; }
function show(same) {
  if (!S.ready) return; if (S.rec) { if (location.hash !== '#riding') { history.pushState(null, '', '#riding'); toast('Still tracking. Tap Finish when you\'re done.'); } return; } let k = location.hash.slice(1) || 'ride'; if (!V[k]) k = 'ride'; if ((k === 'route' && !S.route) || (k === 'past' && !Store.get('rides', S.past)) || (k === 'rate' && !S.pending) || (k === 'pick' && !S.picking)) { history.replaceState(null, '', '#ride'); k = 'ride'; }
  const sc = $('#sheet').scrollTop, old = S.view, sig = b => ['act', 'k', 'v', 'n', 'id', 'i'].map(x => b.dataset[x]).join(), ae = document.activeElement, focus = old === k && ae && ae.closest && ae.closest('#view') && ae.dataset.act ? sig(ae) : ''; if (old !== k) { if (V[old] && V[old].leave) V[old].leave(); if (old && Date.now() - toastAt > 400) toastOff(); } S.view = k; $('#pop').hidden = true; map.highlight(null); map.setCursor(null);
  $('#view').innerHTML = V[k].html(); $('#view').className = 'v-' + k; document.body.dataset.view = k; if (old !== k) sheetTo(V[k].size); $('#sheet').scrollTop = same === true || old === k ? sc : 0;
  document.querySelectorAll('#tabs a').forEach(a => a.setAttribute('aria-current', { ride: 'ride', route: 'ride', pick: 'ride', draw: 'ride', log: 'log', past: 'log', add: 'log', rate: 'log', stats: 'stats', you: 'you', welcome: 'you', cloud: 'you' }[k] === a.dataset.tab ? 'page' : 'false'));
  if (same !== true || (k !== 'log' && k !== 'stats')) V[k].enter && V[k].enter(); else if (k === 'stats') statPaint(false);
  if (focus) { const f = [...document.querySelectorAll('#view [data-act]')].find(b => sig(b) === focus); if (f) f.focus({ preventScroll: true }); }
}
addEventListener('hashchange', () => show()); addEventListener('resize', () => { layout(); map && map.invalidate(); }); wide.addEventListener('change', () => { layout(); map && map.invalidate(); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.install = e; });
const look = () => Store.ls.get('theme') || 'auto';   // light, dark, or whatever the phone is set to. Kept on this device, not with the rides.
const theme = () => { const t = document.documentElement.dataset.theme; return t === 'dark' || t === 'light' ? t : dark.matches ? 'dark' : 'light'; };
const retheme = () => { map && map.setTheme(theme()); document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => m.content = (look() === 'auto' ? i : theme() === 'dark') ? '#0c1e28' : '#f4e6bb'); }; dark.addEventListener('change', retheme); new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); retheme();

let syncT; const sync = () => new Promise(r => { clearTimeout(syncT); syncT = setTimeout(async () => { try { const x = await Work('sync', { rides: Store.list('rides').map(({ id, date, rating, tags, feat, line }) => ({ id, date, rating, tags, feat, line })), marks: Store.list('marks'), setup: cfg() }); S.taste = x.taste; S.markLines = x.marks; showMarks(); } catch (e) { console.error(e); } r(); }, 30); });
const changed = c => { if (canCloud()) cloud.poke(); if (!S.ready) return; map.setHome(cfg().home || null); if (c === 'saved') return; if (c === 'rides' || c === 'settings') { S.ex = null; exN++; } sync().then(() => { if (S.view === 'stats') { show(true); explore(); } if (S.view === 'you' || S.view === 'log' || (S.view === 'past' && c === 'rides')) show(true); if (S.view === 'ride' && !S.routes.length) find(); }); };

(async () => {
  try {
    const engine = Work('init'); const load = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
    [roadsRaw, mapRaw] = await Promise.all([load('data/roads.json'), load('data/map.json')]);
    if (!self.claude && 'geolocation' in navigator && isSecureContext) geo = navigator.geolocation;
    map = new MapView($('#map'), { roads: roadsRaw, map: mapRaw, theme: theme() }); layout(); map.center(VILLAGE, 13);
    map.on('route', i => { if (S.view === 'ride') pickCard(+i, true); });
    map.on('stop', s => { if (S.view === 'pick' || S.view === 'welcome') chose({ ...s, label: s.name }); else { S.road = { ...s }; pop(s.name, { c: 'Coffee', p: 'Park', b: 'Beach', v: 'Viewpoint' }[s.kind] || 'Place', false); } });
    map.setPin(S.via); map.on('longpress', p => { if (S.rec || /draw|welcome|pick/.test(S.view)) return; dropped(p); });
    map.on('tap', async p => { if (S.rec) { if (S.pinning) ridePin(p); return; } if (S.view === 'draw') { S.draw.push([p.lat, p.lon]); return drawing(); } if (S.view === 'welcome' || S.view === 'pick') return chose({ ...p, tap: true }); const r = await Work('road', p); if (!r) { if (!$('#pop').hidden) { $('#pop').hidden = true; map.setPin(S.via); return map.highlight(null); } return dropped(p); } S.road = r; map.highlight(r.lines); const m = markOf(r); pop(r.name, roadKind(r), true, m && m.kind); });
    map.on('followoff', () => {});
    Store.onerase = p => cloud.drop(p); const st = await Store.start(changed); Store.purge('rides'); if (auto(S.pending)) { if (Store.binned('rides').some(r => r.id === S.pending.id)) { S.pending = null; Store.ls.set('pending', null); } else await autosave(); } const inf = await engine; S.ver = inf.ver; try { S.segs = await load('data/segments.json'); } catch { S.segs = []; }
    await sync(); S.ready = true; map.setHome(cfg().home || null); if (geo) $('#t-locate').hidden = false;
    if (!S.miles) { const n = Stats.nextStep(rides(), Date.now()); S.miles = Math.round(n.miles || n.meters / MI) || 8; }
    if (st === 'local' && self.claude) toast('Sign in to Claude to keep rides everywhere. For now they stay in this browser.');
    const re = Store.ls.get('retry', null); Store.ls.set('retry', null); if (re && Date.now() - re.at < 6e5) S.asked = Date.now(); S.timer = !!Store.ls.get('timer', false);
    const old = Recorder.recover(safeLS);
    if (old) { S.liveRoute = Store.ls.get('liveRoute', null); if (Date.now() - (old.savedAt || old.startedAt) > 2 * 36e5) { Recorder.clear(safeLS); S.liveRoute = null; Store.ls.set('liveRoute', null); await land({ startedAt: old.startedAt, points: old.points, t: old.t, meters: old.meters, movingMs: old.movingMs, elapsedMs: null, splits: old.splits, completed: 0 }, null, false); toast('This ride was still open from last time, so it ended where you left off.'); } else { S.rec = Recorder.resume(old, recOpts(S.liveRoute)); S.rec.setVoice(cfg().voice !== false); S.live = null; hudOpen(); map.showTrack((old.points || []).map(p => [p[0], p[1]])); toast('Picked up the ride you had going.'); } }
    if (!cfg().home && !location.hash && !rides().length && !self.claude) history.replaceState(null, '', '#welcome'); if (S.pending && !S.rec && !location.hash) history.replaceState(null, '', '#rate');
    show(); document.body.classList.add('ready'); if (S.asked && !S.rec && /first|again|ready/.test(re.k)) gate('ready', re.r); cloudGo(); setTimeout(() => learn(null, cfg().home), 5000);
  } catch (e) { console.error(e); $('#view').innerHTML = `<div class="boot"><h1>The map didn't load</h1><p>Check the connection and try again.</p><button class="go" onclick="location.reload()">Try again</button></div>`; }
  if (!self.claude && 'serviceWorker' in navigator && location.protocol === 'https:') updates();
})();
/* a new version downloads by itself; offer it when he isn't riding, otherwise it takes over next launch */
function updates() {
  const sw = navigator.serviceWorker, had = !!sw.controller; let going = false; const offer = w => { if (!w || !had) return; S.fresh = w; if (!S.rec && !S.pending) toast('A new version is ready.', 'Update', A.update); };
  sw.register('sw.js').then(r => { offer(r.waiting); r.onupdatefound = () => { const w = r.installing; if (w) w.onstatechange = () => { if (w.state === 'installed') offer(w); }; }; document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; r.update().catch(() => {}); offer(r.waiting); }); }).catch(() => {});
  sw.oncontrollerchange = () => { if (!had || going || S.rec) return; going = true; location.reload(); };
}
function dropped(p) { S.road = { lat: p.lat, lon: p.lon, name: 'Your pin', pin: true }; map.highlight(null); map.setPin(p); pop('Dropped pin', 'Ride here and loop back a different way', false); }
function pop(name, sub, road, mark) { const p = $('#pop'); p.innerHTML = `<button class="x" data-act="popx" aria-label="Close">×</button><h2>${esc(name)}</h2><p>${sub}</p><div class="acts">${road ? markBtns(mark) : ''}<button data-act="viaroad">${ic('pin')}Ride here</button><button data-act="startroad">Start here</button></div>`; p.hidden = false; }
}
