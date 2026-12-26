const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), { picoVoice, polish, player } = require('../voice.js');
const file = n => fs.readFileSync(path.join(__dirname, '../vendor/pico', n));
const pico = import('../vendor/pico/svoxpico.js').then(m => picoVoice(m.default, async n => file(n)));

test('speaks the kind of thing a ride says, at full strength and without clipping', async () => {
  const v = await pico; for (const t of ['In 500 feet, turn left on Weaver Street.', 'You’re off the route.', 'Mile 12. 14.2 miles an hour.']) {
    const x = polish(v(t)), s = x.length / 16000, rms = Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length); assert.ok(s > .8 && s < 6, `${t} took ${s}s`); assert.ok(x.every(Number.isFinite)); assert.ok(Math.max(...x) <= 1 && Math.min(...x) >= -1); assert.ok(rms > .08, `quiet: ${rms}`); }
});
test('road names from the map can be spoken, and hundreds in a row do not wear it out', async () => {
  const v = await pico, names = JSON.parse(file('../../data/roads.json')).names.filter(n => /[^\x20-\x7e]/.test(n)).concat(JSON.parse(file('../../data/roads.json')).names.filter((n, i) => i % 90 === 0)); let n = 0;
  for (const r of names.slice(0, 260)) { assert.ok(v(`Turn right onto ${r}.`).length > 8000, r); n++; } assert.ok(n > 100);
});
/* a pretend phone: records what was played and by which voice */
function phone({ state = 'suspended', stuck = false, broken = false } = {}) {
  const log = [], nav = { audioSession: { type: 'auto' } }; let last;
  class Ctx { constructor() { this.state = state; log.push('open:' + nav.audioSession.type); } async resume() { if (!stuck) this.state = 'running'; } async suspend() { this.state = 'suspended'; log.push('rest'); } createBuffer(c, n) { return { n, getChannelData: () => new Float32Array(n) }; } createBufferSource() { const s = last = { connect() {}, start() { log.push('play:' + this.buffer.n); }, stop() { log.push('cut'); this.onended(); } }; return s; } }
  const p = player({ nav, Ctx, voice: async () => { if (broken) throw new Error('x'); return t => new Int16Array(t.length); }, system: t => log.push('system:' + t) }); return { p, log, end: () => last.onended() };
}
const tick = () => new Promise(r => setTimeout(r, 5));
test('asks iOS to mix before opening any sound, and lets go afterwards', async () => { const { p, log, end } = phone(); p.wake(); p.say('abc'); await tick(); assert.deepEqual(log, ['open:transient', 'play:3']); end(); await tick(); assert.equal(log.at(-1), 'rest'); });
test('a turn cuts in; a mile call waits its turn', async () => { const { p, log, end } = phone(); p.hold = true; p.wake(); p.say('a'); await tick(); p.say('bb', true); await tick(); assert.deepEqual(log.slice(1), ['play:1']); end(); await tick(); assert.equal(log.at(-1), 'play:2'); p.say('ccc'); await tick(); assert.deepEqual(log.slice(-2), ['cut', 'play:3']); });
test("falls back to the phone's voice when this one can't load or can't make a sound", async () => { for (const o of [{ broken: true }, { stuck: true }]) { const { p, log } = phone(o); p.wake(); await p.say('left'); assert.equal(log.at(-1), 'system:left'); } });
test('muting stops it at once, even while loading', async () => { const { p, log } = phone(); p.wake(); p.say('a'); p.stop(); await tick(); assert.ok(!log.some(x => x.startsWith('play'))); });
test('stays out of the way where the browser has no audio session', () => { assert.equal(player({ nav: {}, Ctx: class {}, voice: async () => {}, system() {} }).can, false); });
