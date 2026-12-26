/* The online copy. Every ride, favorite and setting is copied to a private Firebase database by itself, so a lost phone doesn't lose them.
   Rules it lives by:
   - The phone is the original. What's on it always wins, and nothing here can hold up or undo a save.
   - Something missing from the phone is never taken as "delete it online". It's brought back. Only an explicit erase (`drop`) deletes.
   - No keys in the code. The project's setup code, and a sign-in that only this app's owner can create, are typed in once on the phone. */
(function (root) {
'use strict';
const AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', TOKEN = 'https://securetoken.googleapis.com/v1/token', DB = 'https://firestore.googleapis.com/v1/', COLL = ['rides', 'saved', 'marks', 'settings'];
/* the setup code is either the block Firebase shows you, or project:key */
function readCode(s) { s = String(s).trim(); const f = n => (s.match(new RegExp(`${n}["']?\\s*:\\s*["']([^"']+)["']`)) || [])[1], short = s.match(/^([a-z0-9-]{4,40}):([\w-]{10,80})$/), project = short ? short[1] : f('projectId'), key = short ? short[2] : f('apiKey'); return project && key && /^[a-z0-9-]+$/.test(project) && /^[\w-]+$/.test(key) ? { project, key } : null; }
const hash = s => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length.toString(36); };
const err = (kind, message) => Object.assign(new Error(message), { kind });

/* store: { raw(c), put(c, doc), has(c, id) }   ls: { get(k, d), set(k, v) } */
function Cloud({ store, ls, fetch: go = (...a) => root.fetch(...a), clock = () => Date.now(), later = (f, ms) => setTimeout(f, ms), unlater = t => clearTimeout(t), onchange = () => {} }) {
  let me = ls.get('cloud', null), done = ls.get('cloudDone', {}), drops = ls.get('cloudDrop', []), id = null, idUntil = 0, busy = null, again = false, timer = 0, wait = 0;
  const C = { state: me ? 'idle' : 'off', at: me ? me.at || 0 : 0, note: '' };
  const say = (state, note = '') => { C.state = state; C.note = note; onchange(C); }, keep = () => { ls.set('cloudDone', done); ls.set('cloudDrop', drops); };
  const seen = new WeakMap(), pack = d => { let x = seen.get(d); if (!x) { const j = JSON.stringify(d); seen.set(d, x = { h: hash(j), size: j.length }); } return x; };
  const home = () => `projects/${me.project}/databases/(default)/documents`, name = p => `${home()}/users/${me.uid}/${p}`;

  async function call(url, opt) {
    let r; try { r = await go(url, opt); } catch { throw err('offline', 'No signal.'); }
    let b = null; try { b = await r.json(); } catch { /* empty */ } if (r.ok) return b || {};
    const m = String(b && b.error && (b.error.message || b.error.status) || (Array.isArray(b) && b[0] && b[0].error && b[0].error.message) || ''); throw Object.assign(err(r.status === 429 || r.status >= 500 ? 'offline' : 'refused', m), { status: r.status });
  }
  async function token(fresh) {
    if (id && !fresh && clock() < idUntil) return id; const who = me;
    let t; try { t = await call(`${TOKEN}?key=${encodeURIComponent(me.key)}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(me.refresh)}` }); }
    catch (e) { if (e.kind === 'refused') throw err('signin', 'Sign in again to keep uploading.'); throw e; }
    if (me !== who) throw err('stopped', ''); id = t.id_token; idUntil = clock() + (t.expires_in - 120) * 1000; if (t.refresh_token && t.refresh_token !== me.refresh) { me.refresh = t.refresh_token; ls.set('cloud', me); } return id;
  }
  async function db(path, body) {
    const f = t => call(DB + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + t, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
    try { return await f(await token()); } catch (e) { if (e.status !== 401) throw e; return f(await token(true)); }
  }
  /* fetch what's online and add whatever this phone doesn't have */
  async function pull() {
    let n = 0; for (const c of COLL) for (let page = ''; ;) {
      const r = await db(`${name(c)}?pageSize=100${page && '&pageToken=' + encodeURIComponent(page)}`);
      for (const d of r.documents || []) {
        const j = d.fields && d.fields.j && d.fields.j.stringValue; if (!j) continue; let o; try { o = JSON.parse(j); } catch { continue; } const p = `${c}/${o.id}`; if (!o.id || d.name !== name(p) || drops.includes(p)) continue;
        if (!store.has(c, o.id)) { await store.put(c, o); n += c === 'rides' && !o.gone; } done[p] = hash(j);
      }
      if (!(page = r.nextPageToken)) break;
    } keep(); return n;
  }
  const todo = () => { const o = []; for (const c of COLL) for (const d of store.raw(c)) { const p = `${c}/${d.id}`, x = pack(d); if (done[p] !== x.h) o.push({ p, d, ...x }); } return o; };
  const write = async xs => { await db(home() + ':commit', { writes: xs.map(x => ({ update: { name: name(x.p), fields: { j: { stringValue: JSON.stringify(x.d) }, at: { timestampValue: new Date(clock()).toISOString() } } } })) }); for (const x of xs) done[x.p] = x.h; keep(); };
  async function push() {
    // anything put back since it was erased isn't to be erased any more
    let bad = 0; drops = drops.filter(p => { const i = p.indexOf('/'); return !store.has(p.slice(0, i), p.slice(i + 1)); }); if (drops.length) { const ds = drops.slice(0, 200); await db(home() + ':commit', { writes: ds.map(p => ({ delete: name(p) })) }); for (const p of ds) delete done[p]; drops = drops.filter(p => !ds.includes(p)); keep(); if (drops.length) again = true; }
    const xs = todo(); while (xs.length) {
      const batch = [xs.shift()]; let size = batch[0].size; while (xs.length && batch.length < 100 && size + xs[0].size < 3e6) { size += xs[0].size; batch.push(xs.shift()); }
      try { await write(batch); } catch (e) { if (e.kind !== 'refused' || (e.status !== 400 && e.status !== 413)) throw e; for (const x of batch) try { await write([x]); } catch (e1) { if (e1.kind !== 'refused' || (e1.status !== 400 && e1.status !== 413)) throw e1; bad++; } }   // one the server won't take mustn't block the rest
    } return bad;
  }
  /* one run at a time; a change during a run starts another */
  C.sync = () => {
    unlater(timer); timer = 0; if (!me) return Promise.resolve(); if (busy) { again = true; return busy; } const who = me; say('busy');
    return busy = (async () => {
      let end = null; try {
        do { again = false; if (Object.keys(done).some(p => { const i = p.indexOf('/'); return !drops.includes(p) && !store.has(p.slice(0, i), p.slice(i + 1)); })) await pull(); const bad = await push(); end = bad ? ['part', `${bad} couldn't be uploaded.`] : ['ok']; } while (again && me === who);
        if (me === who) { wait = 0; C.at = me.at = clock(); ls.set('cloud', me); }
      } catch (e) { if (e.kind === 'signin' || e.kind === 'offline') end = [e.kind, e.message]; else end = ['error', e.status === 403 ? "The database refused it. Check its rules." : e.status === 404 ? "The database isn't there. Create it in Firebase first." : e.message || 'That didn\'t work.']; }
      busy = null; if (me !== who) return; say(...end); if (end[0] === 'offline' || end[0] === 'error') { wait = Math.min(wait ? wait * 2 : 30000, 15 * 6e4); timer = later(C.sync, wait); }
    })();
  };
  C.poke = () => { if (!me) return; if (busy) { again = true; return; } unlater(timer); timer = later(C.sync, 1500); };   // something changed: upload once it settles
  C.drop = p => { if (drops.includes(p) || (!me && !(p in done))) return; drops.push(p); keep(); C.poke(); };
  C.has = p => !!me && p in done;
  C.waiting = () => me ? todo().filter(x => x.p.startsWith('rides/')).length : 0;
  C.who = () => me && me.email;
  C.on = async (code, email, password) => {
    const s = readCode(code); if (!s) throw err('code', "That setup code isn't complete. Copy the whole thing.");
    let r; try { r = await call(`${AUTH}?key=${encodeURIComponent(s.key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password, returnSecureToken: true }) }); }
    catch (e) { if (e.kind === 'offline') throw err('offline', 'No connection. Try again when you have signal.'); throw err('signin', /INVALID_LOGIN|NOT_FOUND$|INVALID_PASSWORD|INVALID_EMAIL|MISSING_/.test(e.message) && !/CONFIGURATION/.test(e.message) ? "That email or password isn't right." : /TOO_MANY/.test(e.message) ? 'Too many tries. Wait a few minutes.' : /API key/i.test(e.message) ? "That setup code isn't right." : /DISABLED/.test(e.message) ? 'That account is turned off.' : 'Email sign-in is not switched on in Firebase.'); }
    const was = ls.get('cloudFor', ''), now = `${s.project}/${r.localId}`; if (was !== now) { done = {}; drops = []; } ls.set('cloudFor', now); me = { ...s, uid: r.localId, email: r.email || email.trim(), refresh: r.refreshToken, at: 0 }; id = r.idToken; idUntil = clock() + (r.expiresIn - 120) * 1000;
    try { const n = await pull(); ls.set('cloud', me); C.at = 0; await C.sync(); return n; } catch (e) { me = null; id = null; ls.set('cloud', null); say('off'); if (e.status === 403) throw err('error', "Signed in, but the database refused. Check its rules in Firebase."); if (e.status === 404) throw err('error', "Signed in, but there's no database yet. Create it in Firebase."); throw e; }
  };
  C.off = () => { me = null; id = null; unlater(timer); ls.set('cloud', null); say('off'); };   // the online copy stays; only this phone stops adding to it
  return C;
}
root.Cloud = Cloud; root.Cloud.readCode = readCode;
if (typeof module !== 'undefined') module.exports = root.Cloud;
})(typeof self !== 'undefined' ? self : globalThis);
