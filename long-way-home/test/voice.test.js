const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), { plan, bank, join, player, KEEP } = require('../voice.js'), Recorder = require('../recorder.js');
const at = f => path.join(__dirname, '..', f), bytes = f => { const b = fs.readFileSync(at('voice/' + f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const head = f => { const b = fs.readFileSync(at('voice/' + f)), n = b.readUInt32LE(0); return { h: JSON.parse(b.subarray(4, 4 + n)), size: b.length - 4 - n }; };
const core = head('core.bin').h, roads = JSON.parse(fs.readFileSync(at('data/roads.json'))), { packs } = JSON.parse(fs.readFileSync(at('voice/names.json')));

test('every road on the map has a recording, and every recording is where its pack says', () => {
  const have = new Set(packs.flat()); assert.deepEqual(roads.names.filter(n => n && !have.has(n)), []);
  packs.forEach((p, i) => { const { h, size } = head(i + '.bin'); assert.deepEqual(Object.keys(h), p.map(n => '@' + n)); let o = 0; for (const [a, n] of Object.values(h)) { assert.equal(a, o); assert.ok(n > 1200 && n < 40000, `${i}: ${n}`); o += n; } assert.equal(o, size); });
});
test('there are words for everything a ride can say', () => {
  const D = []; for (let m = 15; m < 90000; m += m < 3000 ? 3 : 40) D.push(Recorder.away(m)); const say = t => { const k = plan(t); assert.ok(k, t); for (const x of k) assert.ok(x[0] === '@' || core[x], `${t} -> ${x}`); return k; };
  const turns = ['start', 'left', 'right', 'slight left', 'slight right', 'straight', 'uturn', 'finish'], leads = ['Going the other way round.', 'Rerouting.', 'Taking you home.', 'Back to your loop.', 'New route to your pin.', 'New route, 12.3 miles to the finish.', 'New route, 0.8 miles to the finish.'];
  for (const d of new Set(D)) { say(`Keep going for ${d}.`); assert.deepEqual(say(`Stay on Oak Street for ${d}.`), ['stay', '@Oak Street', `for ${d}.`]); for (const l of leads) say(`${l} In ${d}, turn left on Oak Street.`); }
  for (const t of turns) for (const name of ['', 'Oak Street', 'the bike path']) { const p = Recorder.phrase({ t, name }); for (const s of [p, p[0].toUpperCase() + p.slice(1), `In 500 feet, ${p}`, `In half a mile, ${p}`]) say(s); if (t !== 'finish') for (const n of ['left', 'right', 'slight left', 'slight right', 'uturn']) assert.match(say(p + ', then ' + Recorder.phrase({ t: n, name: '' })).at(-1), /^then /); }
  for (const l of leads) { say(l); say(l + ' Turn around when it’s safe.'); } for (const s of ['You’re off the route.', 'You’re riding the route backwards.', 'Back on the route.', 'That’s the loop. Nice ride.', 'Your ride isn’t being tracked. Check your phone.', 'Tracking again.']) say(s);
  for (let n = 1; n < 150; n += 7) for (let v = 2; v < 45; v += .3) say(`Mile ${n}. ${v.toFixed(1)} miles an hour.`); assert.equal(plan('Something new'), null);
});
test('any road name survives being put in a sentence', () => { for (const n of roads.names) if (n) for (const s of [`Turn left on ${n}`, `In 300 feet, bear right on ${n}, then turn left`, `Rerouting. In 1.2 miles, continue onto ${n}.`, `Stay on ${n} for 2 miles.`]) assert.equal(plan(s).find(k => k[0] === '@').replace(/\.$/, ''), '@' + n.replace(/\.$/, ''), s); });
test('a name ending in a dot still finds its recording', async () => { const n = roads.names.find(x => /\.$/.test(x)), b = bank(async f => bytes(f)), k = plan(`Turn left on ${n}.`).find(k => k[0] === '@'), i = packs.findIndex(p => p.includes(n)), [, len] = head(i + '.bin').h['@' + n]; assert.equal((await b.clip(k)).byteLength, len); assert.equal((await b.clip('@' + n)).byteLength, len); });
test('fetches only the packs it needs, once, and finds the names in them', async () => {
  const got = [], b = bank(async f => { got.push(f); return bytes(f); }); assert.equal(await b.want([packs[3][0], packs[3][1], packs[5][0], 'Nowhere Road']), 0); await b.want([packs[3][2]]); assert.deepEqual(got.sort(), ['3.bin', '5.bin', 'names.json']);
  assert.ok((await b.clip('@' + packs[3][0])).byteLength > 1200); assert.equal(await b.clip('@Nowhere Road'), null); assert.ok((await b.clip('turn left')).byteLength > 1200);
});
test('a name used in several towns comes with the file this ride needs most', async () => {
  const n = packs.flat().find((x, i, a) => a.indexOf(x) !== i), at = packs.flatMap((p, i) => p.includes(n) ? [i] : []); assert.ok(at.length > 1);
  for (const i of at) { const got = [], b = bank(async f => { got.push(f); return bytes(f); }), only = packs[i].filter(x => packs.every((p, j) => j === i || !p.includes(x))); assert.ok(only.length > 1); await b.want([n, ...only]); assert.ok((await b.clip('@' + n)).byteLength > 1200); assert.deepEqual(got.sort(), [i + '.bin', 'names.json']); }
});
test('leaves out a road name it does not have, and still makes a sentence', async () => {
  const said = []; const go = t => { said.length = 0; return join(plan(t), async k => k[0] === '@' ? null : k, async k => { said.push(k); return Float32Array.of(0, 0, .5, .5, 0); }, 100).then(x => x.length); };
  await go('In 500 feet, turn left on Oak Street, then turn right'); assert.deepEqual(said, ['in 500 feet,', 'turn left.', 'then turn right.']); await go('Stay on Oak Street for 2 miles.'); assert.deepEqual(said, ['keep going', 'for 2 miles.']);
  assert.equal(await go('Turn left'), 2);   // the silence MP3 adds at both ends is gone
});
test('the phone keeps the names when the app updates', () => assert.ok(fs.readFileSync(at('sw.js'), 'utf8').includes(`x !== '${KEEP}'`)));

/* a pretend phone: records what was played and by which voice */
function phone({ state = 'suspended', stuck = false, broken = false, nav = { audioSession: { type: 'auto' } } } = {}) {
  const log = []; let last;
  class Ctx { constructor() { this.state = state; this.sampleRate = 100; log.push('open:' + (nav.audioSession || {}).type); } async resume() { if (!stuck) this.state = 'running'; } async suspend() { this.state = 'suspended'; log.push('rest'); } async decodeAudioData() { return { getChannelData: () => Float32Array.of(.5, .5) }; } createBuffer(c, n) { return { n, getChannelData: () => new Float32Array(n) }; } createBufferSource() { const s = last = { connect() {}, start() { log.push('play'); }, stop() { log.push('cut'); this.onended(); } }; return s; } }
  const p = player({ nav, Ctx, load: async f => { if (broken) throw new Error('x'); return bytes(f); }, system: t => log.push('system:' + t) }); return { p, log, end: () => last.onended() };
}
const tick = () => new Promise(r => setTimeout(r, 60));
test('asks iOS to mix before opening any sound, and lets go afterwards', async () => { const { p, log, end } = phone(); p.wake(); p.say('Rerouting.'); await tick(); assert.deepEqual(log, ['open:transient', 'play']); end(); await tick(); assert.equal(log.at(-1), 'rest'); });
test('a turn cuts in; a mile call waits its turn', async () => { const { p, log, end } = phone(); p.hold = true; p.wake(); p.say('Turn left'); await tick(); p.say('Mile 2. 12.0 miles an hour.', true); await tick(); assert.deepEqual(log.slice(1), ['play']); end(); await tick(); assert.deepEqual(log.slice(1), ['play', 'play']); p.say('Turn right'); await tick(); assert.deepEqual(log.slice(-2), ['cut', 'play']); });
test("falls back to the phone's voice when this one can't load, can't make a sound or has no words", async () => { for (const [o, t] of [[{ broken: true }, 'Turn left'], [{ stuck: true }, 'Turn left'], [{}, 'Something new']]) { const { p, log } = phone(o); p.wake(); await p.say(t); assert.equal(log.at(-1), 'system:' + t); } });
test('muting stops it at once, even while loading', async () => { const { p, log } = phone(); p.wake(); p.say('Turn left'); p.stop(); await tick(); assert.ok(!log.includes('play')); });
test('used everywhere but on iPhones too old to mix sound', () => { assert.equal(phone({ nav: {} }).p.can, true); assert.equal(phone({ nav: { userAgent: 'iPhone' } }).p.can, false); assert.equal(phone().p.mixes, true); });
