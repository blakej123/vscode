const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../store.js'), 'utf8') + '\n;Store';
/* a phone with no IndexedDB, so the store falls back to localStorage. `mem` outlives an app restart. */
async function open(mem, clock = { now: 1e12 }) {
  const box = { console, setTimeout, clearTimeout, DOMException, navigator: {}, Date: class extends Date { static now() { return clock.now; } }, localStorage: { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => { if (mem.full) throw new Error('quota'); mem.set(k, v); }, removeItem: k => mem.delete(k) } }; box.self = box;
  const s = vm.runInNewContext(src, box); await s.start(() => {}); return s;
}
const ride = { id: 'a', name: 'First ride', meters: 9000, line: 'abc', note: 'windy' }, plain = x => JSON.parse(JSON.stringify(x));

test('a deleted ride leaves the log but survives a restart, and comes back whole', async () => {
  const mem = new Map(); let s = await open(mem); await s.put('rides', ride); await s.bin('rides', s.get('rides', 'a'));
  assert.equal(s.list('rides').length, 0); assert.equal(s.get('rides', 'a'), undefined);
  s = await open(mem); assert.equal(s.list('rides').length, 0); assert.equal(s.binned('rides').length, 1);
  await s.restore('rides', 'a'); s = await open(mem); assert.deepEqual(plain(s.list('rides')), [ride]); assert.equal(s.binned('rides').length, 0);
});
test('purge erases only what was deleted over 30 days ago', async () => {
  const mem = new Map(), clock = { now: 1e12 }, s = await open(mem, clock); await s.put('rides', ride); await s.put('rides', { ...ride, id: 'b' }); await s.put('rides', { ...ride, id: 'kept' });
  await s.bin('rides', s.get('rides', 'a')); clock.now += 10 * 864e5; await s.bin('rides', s.get('rides', 'b')); clock.now += 21 * 864e5; await s.purge('rides');
  assert.deepEqual(plain(s.binned('rides').map(r => r.id)), ['b']); assert.deepEqual(plain(s.list('rides').map(r => r.id)), ['kept']);
});
test('a delete that fails leaves the ride in the log', async () => {
  const mem = new Map(), s = await open(mem); await s.put('rides', ride); mem.full = true;
  await assert.rejects(s.bin('rides', s.get('rides', 'a')), /Couldn't delete/); assert.deepEqual(plain(s.list('rides')), [ride]);
});
