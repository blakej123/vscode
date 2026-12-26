const test = require('node:test'), assert = require('node:assert/strict'), Cloud = require('../cloud.js');
const plain = x => JSON.parse(JSON.stringify(x)), ride = (id, x = {}) => ({ id, name: 'Ride ' + id, meters: 5000, ...x });
/* a tiny Firebase: one account, one database, and switches for things going wrong */
function server() {
  const s = { docs: new Map(), up: true, tokens: 0, calls: [], status: null, valid: new Set(), revoked: false, tooBig: 1e6 };
  const reply = (status, b) => ({ ok: status < 400, status, json: async () => b }), no = (status, message) => reply(status, { error: { message } });
  const mint = () => { const t = 'id' + ++s.tokens; s.valid.add(t); return t; };
  s.fetch = async (url, o = {}) => {
    s.calls.push(url); if (!s.up) throw new TypeError('Failed to fetch'); if (s.during) await s.during(url);
    if (url.includes('identitytoolkit')) { const b = JSON.parse(o.body); return b.password === 'right' ? reply(200, { idToken: mint(), refreshToken: 'r', localId: 'u1', email: b.email, expiresIn: '3600' }) : no(400, 'INVALID_LOGIN_CREDENTIALS'); }
    if (url.includes('securetoken')) return s.revoked ? no(400, 'TOKEN_EXPIRED') : reply(200, { id_token: mint(), refresh_token: 'r', expires_in: '3600' });
    if (!s.valid.has(o.headers.authorization.slice(7))) return no(401, 'UNAUTHENTICATED'); if (s.status) return no(s.status, 'nope');
    if (url.endsWith(':commit')) { const w = JSON.parse(o.body).writes; if (w.some(x => x.update && x.update.fields.j.stringValue.length > s.tooBig)) return no(400, 'too big'); for (const x of w) x.delete ? s.docs.delete(x.delete) : s.docs.set(x.update.name, x.update.fields); return reply(200, {}); }
    const [p, q] = url.split('/v1/')[1].split('?'), all = [...s.docs].filter(([n]) => n.startsWith(p + '/')), at = +(new URLSearchParams(q).get('pageToken') || 0), n = 2; return reply(200, { documents: all.slice(at, at + n).map(([name, fields]) => ({ name, fields })), ...(at + n < all.length && { nextPageToken: String(at + n) }) });
  };
  s.ids = c => [...s.docs.keys()].map(k => k.split('/u1/')[1]).filter(k => k.startsWith(c)).sort(); s.doc = p => JSON.parse([...s.docs].find(([k]) => k.endsWith('/' + p))[1].j.stringValue); return s;
}
function phone(srv, mem = new Map()) {
  const data = { rides: {}, saved: {}, marks: {}, settings: {} }, t = { now: 1e12, jobs: [] };
  const store = { raw: c => Object.values(data[c]), has: (c, id) => id in data[c], put: async (c, d) => { data[c][d.id] = plain(d); } }, ls = { get: (k, d) => mem.has(k) ? JSON.parse(mem.get(k)) : d, set: (k, v) => v == null ? mem.delete(k) : mem.set(k, JSON.stringify(v)) };
  const make = () => Cloud({ store, ls, fetch: srv.fetch, clock: () => t.now, later: (f, ms) => { const j = { f, ms }; t.jobs.push(j); return j; }, unlater: j => { t.jobs = t.jobs.filter(x => x !== j); } }); return { data, store, mem, t, cloud: make(), restart() { this.cloud = make(); return this.cloud; } };
}
const CODE = 'my-rides:AIzaFakeFakeFake', on = p => p.cloud.on(CODE, 'a@b.c', 'right');

test('turning it on uploads everything already on the phone; later rides follow by themselves', async () => {
  const s = server(), p = phone(s); for (const i of 'abc') await p.store.put('rides', ride(i)); await p.store.put('marks', { id: 'm' }); await on(p); assert.deepEqual(s.ids('rides'), ['rides/a', 'rides/b', 'rides/c']); assert.deepEqual(s.ids('marks'), ['marks/m']); assert.equal(p.cloud.state, 'ok');
  await p.store.put('rides', ride('d')); p.cloud.poke(); assert.equal(p.t.jobs.length, 1); await p.t.jobs[0].f(); assert.deepEqual(s.doc('rides/d'), ride('d')); const n = s.calls.length; await p.cloud.sync(); assert.equal(s.calls.length, n, 'nothing changed, so nothing sent');
});
test('no signal: it waits, says so, and catches up', async () => {
  const s = server(), p = phone(s); await on(p); s.up = false; await p.store.put('rides', ride('a')); await p.cloud.sync(); assert.equal(p.cloud.state, 'offline'); assert.equal(p.cloud.waiting(), 1); assert.equal(p.t.jobs.length, 1); const c = p.restart(); s.up = true; await c.sync(); assert.equal(c.state, 'ok'); assert.deepEqual(s.ids('rides'), ['rides/a']);
});
test('a wiped or new phone never wipes the online copy, and gets everything back', async () => {
  const s = server(), p = phone(s); for (const i of 'abcde') await p.store.put('rides', ride(i)); await on(p); p.data.rides = {}; const c = p.restart(); await c.sync(); assert.equal(s.ids('rides').length, 5); assert.deepEqual(Object.keys(p.data.rides).sort(), [...'abcde']);
  const q = phone(s); assert.equal(await on(q), 5); assert.deepEqual(q.data.rides.a, ride('a'));
});
test('a deleted ride stays marked as deleted online, and only an explicit erase removes it', async () => {
  const s = server(), p = phone(s); await p.store.put('rides', ride('a')); await on(p); await p.store.put('rides', ride('a', { gone: 5 })); await p.cloud.sync(); assert.equal(s.doc('rides/a').gone, 5); const q = phone(s); assert.equal(await on(q), 0); assert.equal(q.data.rides.a.gone, 5);
  delete p.data.rides.a; p.cloud.drop('rides/a'); await p.cloud.sync(); assert.deepEqual(s.ids('rides'), []); assert.equal('a' in p.data.rides, false);
});
test("the phone's version wins when both have a ride", async () => { const s = server(), p = phone(s); await p.store.put('rides', ride('a')); await on(p); const q = phone(s); await q.store.put('rides', ride('a', { name: 'Mine' })); await on(q); assert.equal(q.data.rides.a.name, 'Mine'); assert.equal(s.doc('rides/a').name, 'Mine'); });
test('a change made while uploading is not missed', async () => { const s = server(), p = phone(s); await on(p); await p.store.put('rides', ride('a')); s.during = async u => { if (u.endsWith(':commit')) { s.during = null; await p.store.put('rides', ride('a', { rating: 5 })); p.cloud.poke(); } }; await p.cloud.sync(); assert.equal(s.doc('rides/a').rating, 5); });
test('sign-in renews itself; a cancelled one asks again and loses nothing', async () => {
  const s = server(), p = phone(s); await on(p); p.t.now += 2 * 36e5; await p.store.put('rides', ride('a')); await p.cloud.sync(); assert.equal(p.cloud.state, 'ok'); s.valid.clear(); await p.store.put('rides', ride('b')); await p.cloud.sync(); assert.equal(p.cloud.state, 'ok');
  s.revoked = true; s.valid.clear(); await p.store.put('rides', ride('c')); await p.cloud.sync(); assert.equal(p.cloud.state, 'signin'); assert.equal(p.t.jobs.length, 0); s.revoked = false; await on(p); assert.deepEqual(s.ids('rides'), ['rides/a', 'rides/b', 'rides/c']);
});
test('one ride the server refuses does not block the others', async () => { const s = server(), p = phone(s); s.tooBig = 500; await p.store.put('rides', ride('a')); await p.store.put('rides', ride('big', { line: 'x'.repeat(900) })); await p.store.put('rides', ride('c')); await on(p); assert.deepEqual(s.ids('rides'), ['rides/a', 'rides/c']); assert.equal(p.cloud.state, 'part'); });
test('bad details are explained and leave it off', async () => {
  const s = server(), p = phone(s); await assert.rejects(p.cloud.on('nonsense', 'a@b.c', 'right'), /setup code/); await assert.rejects(p.cloud.on(CODE, 'a@b.c', 'wrong'), /email or password/); s.status = 403; await assert.rejects(on(p), /rules/); assert.equal(p.cloud.state, 'off'); assert.equal(p.mem.has('cloud'), false);
});
test('signing in as someone else starts a fresh list', async () => { const s = server(), p = phone(s); await p.store.put('rides', ride('a')); await on(p); p.cloud.off(); s.docs.clear(); await p.cloud.on('other-project:AIzaFakeFakeFake', 'a@b.c', 'right'); assert.equal(s.docs.size, 1); });
test('reads the block Firebase shows', () => { assert.deepEqual(Cloud.readCode(`const firebaseConfig = {\n  apiKey: "AIzaSy-Fake_1",\n  authDomain: "x.firebaseapp.com",\n  projectId: "my-rides-1",\n};`), { project: 'my-rides-1', key: 'AIzaSy-Fake_1' }); assert.equal(Cloud.readCode('projectId: "a/b", apiKey: "x"'), null); });
test('erasing something and putting it straight back leaves it online', async () => { const s = server(), p = phone(s); await p.store.put('marks', { id: 'm', kind: 'love' }); await on(p); p.cloud.drop('marks/m'); await p.cloud.sync(); assert.deepEqual(s.ids('marks'), ['marks/m']); });
