// Talks to your server from the outside, over HTTP. It never looks at your code.
//   SERVER=path/to/server.js node --test learn/projects/4-server/acceptance.test.js
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const file = process.env.SERVER;
const skip = file ? false : 'Set SERVER=path/to/your/server.js to run these';
const dir = mkdtempSync(join(tmpdir(), 'followup-'));
let child, base, output = '';

const freePort = () => new Promise(done => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
async function start() {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`; output = '';
  child = spawn(process.execPath, [resolve(file)], { env: { ...process.env, PORT: String(port), DB_FILE: join(dir, 'test.db') } });
  child.stdout.on('data', d => output += d); child.stderr.on('data', d => output += d);
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Your server stopped by itself:\n' + output);
    try { await fetch(base + '/api/people'); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error(`Nothing answered on port ${port}. Does your server read process.env.PORT?\n` + output);
}
const stop = () => new Promise(done => { if (!child || child.exitCode !== null) return done(); child.once('exit', done); child.kill(); });

// One visitor, with their own cookie.
function visitor() {
  let cookie = '';
  return async (method, path, body, raw) => {
    const res = await fetch(base + path, { method, redirect: 'manual', headers: { ...(cookie && { Cookie: cookie }), ...(body !== undefined && { 'Content-Type': 'application/json' }) }, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.getSetCookie(); if (set.length) cookie = set.map(c => c.split(';')[0]).join('; ');
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, text, setCookie: set.join('\n') };
  };
}
const ana = visitor(), ben = visitor(), nobody = visitor();
const PW = 'correct horse battery';

before(async () => { if (!skip) await start(); });
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });

test('nobody gets in without an account', { skip }, async () => {
  assert.equal((await nobody('GET', '/api/people')).status, 401);
  assert.equal((await nobody('POST', '/api/people', { name: 'X' })).status, 401);
  assert.equal((await nobody('DELETE', '/api/people/1')).status, 401);
});

test('signup: checks the details, logs you in, never returns the password', { skip }, async () => {
  assert.equal((await ana('POST', '/api/signup', { email: 'ana@example.com', password: 'short' })).status, 400);
  assert.equal((await ana('POST', '/api/signup', { email: 'not an email', password: PW })).status, 400);
  const r = await ana('POST', '/api/signup', { email: 'Ana@Example.com', password: PW });
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/i, 'the session cookie needs HttpOnly');
  assert.match(r.setCookie, /SameSite=(Lax|Strict)/i, 'the session cookie needs SameSite');
  assert.ok(!r.text.includes(PW) && !/hash|salt/i.test(r.text), 'the reply gives away the password or its hash');
  assert.equal((await visitor()('POST', '/api/signup', { email: ' ana@example.com ', password: PW })).status, 409);
  assert.equal((await ben('POST', '/api/signup', { email: 'ben@example.com', password: PW })).status, 201);
});

test('login: right, wrong and unknown', { skip }, async () => {
  assert.equal((await visitor()('POST', '/api/login', { email: 'ANA@example.com', password: PW })).status, 200);
  const wrong = await visitor()('POST', '/api/login', { email: 'ana@example.com', password: PW + '!' });
  const unknown = await visitor()('POST', '/api/login', { email: 'who@example.com', password: PW });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.text, unknown.text, 'different replies let a stranger find out who has an account');
});

let dana;
test('people: add, list, change', { skip }, async () => {
  assert.deepEqual((await ana('GET', '/api/people')).data, []);
  const r = await ana('POST', '/api/people', { name: 'Dana Lee', every: 14, value: 1200, last: '2026-02-02' });
  assert.equal(r.status, 201);
  dana = r.data;
  assert.ok(dana.id, 'a new person needs an id');
  assert.equal(dana.name, 'Dana Lee'); assert.equal(dana.every, 14); assert.equal(dana.value, 1200); assert.equal(dana.stage, 'active');
  assert.deepEqual(dana.touches, ['2026-02-02']);
  assert.match(dana.added, /^\d{4}-\d{2}-\d{2}$/);
  const plain = await ana('POST', '/api/people', { name: 'Sam' });
  assert.equal(plain.data.every, 21); assert.equal(plain.data.value, 0); assert.deepEqual(plain.data.touches, []);
  const p = await ana('PATCH', `/api/people/${dana.id}`, { every: 30 });
  assert.equal(p.status, 200); assert.equal(p.data.every, 30); assert.equal(p.data.name, 'Dana Lee', 'fields you did not send must stay the same');
  const t = await ana('POST', `/api/people/${dana.id}/touches`, { day: '2026-02-20' });
  assert.equal(t.status, 201); assert.deepEqual([...t.data.touches].sort(), ['2026-02-02', '2026-02-20']);
  assert.equal((await ana('GET', '/api/people')).data.length, 2);
});

test('bad input gets a 400, and the server survives', { skip }, async () => {
  for (const body of [{}, { name: '   ' }, { name: 'X', every: 0 }, { name: 'X', every: 1.5 }, { name: 'X', value: -1 }, { name: 'X', last: 'Tuesday' }, { name: 5 }])
    assert.equal((await ana('POST', '/api/people', body)).status, 400, JSON.stringify(body));
  assert.equal((await ana('POST', '/api/people', '{"name":', true)).status, 400, 'broken JSON');
  assert.equal((await ana('PATCH', `/api/people/${dana.id}`, { every: -3 })).status, 400);
  assert.equal((await ana('PATCH', '/api/people/999999', { every: 3 })).status, 404);
  assert.equal((await ana('GET', '/api/nothing-here')).status, 404);
  assert.equal((await ana('GET', '/api/people')).data.length, 2, 'none of the bad ones should be saved');
});

test('text that looks like SQL is only text', { skip }, async () => {
  const name = `Robert'); DROP TABLE people;--`;
  const r = await ana('POST', '/api/people', { name });
  assert.equal(r.status, 201); assert.equal(r.data.name, name);
  assert.equal((await ana('GET', '/api/people')).data.length, 3);
  assert.equal((await visitor()('POST', '/api/login', { email: `' OR 1=1 --`, password: PW })).status, 401);
});

test('one user cannot see or touch another user\'s people', { skip }, async () => {
  assert.deepEqual((await ben('GET', '/api/people')).data, []);
  assert.equal((await ben('PATCH', `/api/people/${dana.id}`, { name: 'Hacked' })).status, 404);
  assert.equal((await ben('POST', `/api/people/${dana.id}/touches`, { day: '2026-03-01' })).status, 404);
  assert.equal((await ben('DELETE', `/api/people/${dana.id}`)).status, 404);
  const still = (await ana('GET', '/api/people')).data.find(p => p.id === dana.id);
  assert.equal(still.name, 'Dana Lee'); assert.equal(still.touches.length, 2);
  await ben('PATCH', `/api/people/${dana.id}`, { user_id: 2, userId: 2, id: 1 });
  assert.equal((await ana('GET', '/api/people')).data.length, 3, 'nobody can hand a person to another account');
});

test('delete, then it is gone', { skip }, async () => {
  assert.equal((await ana('DELETE', `/api/people/${dana.id}`)).status, 200);
  assert.equal((await ana('DELETE', `/api/people/${dana.id}`)).status, 404);
  assert.equal((await ana('GET', '/api/people')).data.length, 2);
});

test('a restart loses nothing, and you stay logged in', { skip }, async () => {
  await stop(); await start();
  const r = await ana('GET', '/api/people');
  assert.equal(r.status, 200, 'sessions should be in the database, not in memory');
  assert.equal(r.data.length, 2);
});

test('the database never holds a readable password', { skip }, async () => {
  for (const f of readdirSync(dir)) assert.ok(!readFileSync(join(dir, f)).includes(PW), `${f} contains the password itself`);
});

test('logout really ends the session', { skip }, async () => {
  assert.equal((await ben('POST', '/api/logout')).status, 200);
  assert.equal((await ben('GET', '/api/people')).status, 401);
});

test('guessing passwords gets slowed down', { skip }, async () => {
  const guess = visitor(), seen = [];
  for (let i = 0; i < 11; i++) seen.push((await guess('POST', '/api/login', { email: 'ben@example.com', password: 'guess number ' + i })).status);
  assert.deepEqual(seen, [...Array(10).fill(401), 429]);
  assert.equal((await guess('POST', '/api/login', { email: 'ben@example.com', password: PW })).status, 429);
});
