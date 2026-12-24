// One way to build Project 4 with nothing but Node. Look only after yours passes.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const db = new DatabaseSync(process.env.DB_FILE || 'followup.db');
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    name TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'active', added TEXT NOT NULL, every INTEGER NOT NULL, value REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS touches (person_id INTEGER NOT NULL REFERENCES people ON DELETE CASCADE, day TEXT NOT NULL, PRIMARY KEY (person_id, day));
  CREATE TABLE IF NOT EXISTS failures (email TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS people_user ON people (user_id);
`);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);

class Refuse extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, status, message) => { if (!ok) throw new Refuse(status, message); };

/* passwords */
const slow = promisify(scrypt), COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const hash = async (password, salt = randomBytes(16)) => salt.toString('hex') + ':' + (await slow(password, salt, 64, COST)).toString('hex');
const matches = async (password, stored) => {
  const [salt, want] = stored.split(':').map(x => Buffer.from(x, 'hex'));
  return timingSafeEqual(await slow(password, salt, 64, COST), want);
};
const DUMMY = await hash('nobody has this password');     // so unknown emails take just as long

/* sessions: the cookie holds a random token, the database only its fingerprint */
const MONTH = 30 * 86_400, secure = process.env.NODE_ENV === 'production' ? ' Secure;' : '';
const print = token => createHash('sha256').update(token).digest('hex');
const cookie = (value, age) => `session=${value}; HttpOnly;${secure} SameSite=Lax; Path=/; Max-Age=${age}`;
const tokenOf = req => /(?:^|;\s*)session=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1] || '';
function logIn(res, userId) {
  const token = randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires < ?', Date.now());
  run('INSERT INTO sessions VALUES (?, ?, ?)', print(token), userId, Date.now() + MONTH * 1000);
  res.setHeader('Set-Cookie', cookie(token, MONTH));
}
const userOf = req => one('SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires > ?', print(tokenOf(req)), Date.now());

/* people */
const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().startsWith(s);
const RULES = {
  name: [v => typeof v === 'string' && v.trim() && v.length <= 200, 'name is required'],
  every: [v => Number.isInteger(v) && v > 0 && v <= 3650, 'every must be a whole number of days above 0'],
  value: [v => typeof v === 'number' && v >= 0 && Number.isFinite(v), 'value must be 0 or more'],
  stage: [v => v === 'active' || v === 'closed', 'stage must be active or closed'],
};
const clean = body => {                                     // only known fields get through, and only if they're valid
  const out = {};
  for (const [k, [ok, message]] of Object.entries(RULES)) if (body[k] !== undefined) { need(ok(body[k]), 400, message); out[k] = k === 'name' ? body[k].trim() : body[k]; }
  return out;
};
const person = row => ({ id: row.id, name: row.name, stage: row.stage, added: row.added, every: row.every, value: row.value, touches: all('SELECT day FROM touches WHERE person_id = ? ORDER BY day', row.id).map(t => t.day) });
const mine = (user, id) => { const row = one('SELECT * FROM people WHERE id = ? AND user_id = ?', Number(id), user.id); need(row, 404, 'Not found'); return row; };

/* requests */
async function readBody(req) {
  let text = '';
  for await (const chunk of req) { text += chunk; need(text.length < 100_000, 413, 'Too large'); }
  let body; try { body = text ? JSON.parse(text) : {}; } catch { throw new Refuse(400, 'That is not valid JSON'); }
  need(body && typeof body === 'object' && !Array.isArray(body), 400, 'Send a JSON object');
  return body;
}
const account = body => {
  need(typeof body.email === 'string' && typeof body.password === 'string' && body.password.length <= 200, 400, 'Email and password are required');
  return { email: body.email.trim().toLowerCase(), password: body.password };
};
const WINDOW = 15 * 60_000;

const routes = {
  async 'POST /api/signup'({ body, res }) {
    const { email, password } = account(body);
    need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, 'That email doesn\'t look right');
    need(password.length >= 10, 400, 'Use at least 10 characters');
    need(!one('SELECT 1 FROM users WHERE email = ?', email), 409, 'That email already has an account');
    const stored = await hash(password);
    let id; try { id = run('INSERT INTO users (email, password) VALUES (?, ?)', email, stored).lastInsertRowid; } catch { throw new Refuse(409, 'That email already has an account'); }
    logIn(res, id);
    return [201, { email }];
  },
  async 'POST /api/login'({ body, res }) {
    const { email, password } = account(body), now = Date.now();
    run('DELETE FROM failures WHERE at < ?', now - WINDOW);
    need(one('SELECT COUNT(*) AS n FROM failures WHERE email = ?', email).n < 10, 429, 'Too many tries. Wait 15 minutes.');
    run('INSERT INTO failures VALUES (?, ?)', email, now);    // counted first, so many tries at once can't slip past
    const user = one('SELECT * FROM users WHERE email = ?', email);
    const ok = await matches(password, user ? user.password : DUMMY);
    need(user && ok, 401, 'That email and password don\'t match');
    run('DELETE FROM failures WHERE email = ?', email);
    logIn(res, user.id);
    return [200, { email }];
  },
  'POST /api/logout'({ req, res }) { run('DELETE FROM sessions WHERE token = ?', print(tokenOf(req))); res.setHeader('Set-Cookie', cookie('', 0)); return [200, {}]; },
  'GET /api/people'({ user }) { return [200, all('SELECT * FROM people WHERE user_id = ? ORDER BY id', user.id).map(person)]; },
  'POST /api/people'({ user, body }) {
    const p = { every: 21, value: 0, ...clean(body) };
    need(p.name, 400, 'name is required');
    need(body.last === undefined || body.last === null || isDay(body.last), 400, 'last must look like 2026-01-05');
    const id = run('INSERT INTO people (user_id, name, added, every, value) VALUES (?, ?, ?, ?, ?)', user.id, p.name, new Date().toISOString().slice(0, 10), p.every, p.value).lastInsertRowid;
    if (body.last) run('INSERT INTO touches VALUES (?, ?)', id, body.last);
    return [201, person(mine(user, id))];
  },
  'PATCH /api/people/:id'({ user, body, id }) {
    const row = mine(user, id), p = { ...row, ...clean(body) };
    run('UPDATE people SET name = ?, stage = ?, every = ?, value = ? WHERE id = ? AND user_id = ?', p.name, p.stage, p.every, p.value, row.id, user.id);
    return [200, person(mine(user, id))];
  },
  'POST /api/people/:id/touches'({ user, body, id }) {
    const row = mine(user, id); need(isDay(body.day), 400, 'day must look like 2026-01-05');
    run('INSERT OR IGNORE INTO touches VALUES (?, ?)', row.id, body.day);
    return [201, person(row)];
  },
  'DELETE /api/people/:id'({ user, id }) { mine(user, id); run('DELETE FROM people WHERE id = ? AND user_id = ?', Number(id), user.id); return [200, {}]; },
};

createServer(async (req, res) => {
  const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    const path = new URL(req.url, 'http://x').pathname, m = /^\/api\/people\/(\d+)(\/touches)?$/.exec(path);
    const route = routes[`${req.method} ${m ? '/api/people/:id' + (m[2] || '') : path}`];
    const user = userOf(req);
    if (path.startsWith('/api/people')) need(user, 401, 'Please log in');
    need(route, 404, 'Not found');
    const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req);
    reply(...await route({ req, res, user, body, id: m && m[1] }));
  } catch (e) {
    if (e instanceof Refuse) return reply(e.status, { error: e.message });
    console.error(e);                                          // details for you, not for the visitor
    if (!res.headersSent) reply(500, { error: 'Something went wrong' });
  }
}).listen(Number(process.env.PORT) || 3000, () => console.log('Listening on port ' + (process.env.PORT || 3000)));
