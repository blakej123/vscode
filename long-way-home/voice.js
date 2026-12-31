/* The app's own voice. Everything it might say, road names included, was recorded once by a neural voice (tools/build_voice.py),
   and here the pieces are joined into a sentence, the way car navigation does it. Nothing is worked out on the phone, so it's
   quick, light on battery and works with no signal.
   On iPhones it also plays as 'transient' audio, which iOS mixes over whatever else is on. Safari's built-in speech stops music
   and audiobooks and never gives the sound back. */
(function (root) {
'use strict';
const KEEP = 'lwh-voice';                          // where road names are kept on the phone. sw.js must leave it alone
const FIXED = ['Going the other way round.', 'Rerouting.', "You're off the route.", "You're riding the route backwards.", 'Back on the route.', "That's the loop.", 'Nice ride.', "Turn around when it's safe.", 'Taking you home.', 'Back to your loop.', 'New route to your pin.', 'New route.', "Your ride isn't being tracked.", 'Check your phone.', 'Tracking again.'];
const ALONE = { 'turn left': 'turn left.', 'turn right': 'turn right.', 'bear left': 'bear left.', 'bear right': 'bear right.', 'make a u-turn': 'make a u-turn.', continue: 'continue straight.', 'head out': 'head out.', stay: 'keep going' };
const far = v => v < .32 ? 'a quarter mile' : v < .42 ? 'four tenths of a mile' : v < .6 ? 'half a mile' : v < .88 ? 'three quarters of a mile' : v < 1.13 ? '1 mile' : `${v.toFixed(v < 10 ? 1 : 0).replace(/\.0$/, '')} miles`;

/* a sentence -> the clips that say it, or null if there's no way to. '@Weaver Street' is "on Weaver Street". */
function plan(text) {
  let s = String(text).replace(/[’‘]/g, "'").trim(), m; const out = [], road = n => out.push(n === 'the bike path' ? 'on the bike path' : '@' + n);
  while (s) {
    const f = FIXED.find(x => s.startsWith(x)); if (f) { out.push(f.toLowerCase()); s = s.slice(f.length).trim(); continue; }
    if ((m = s.match(/^New route, ([\d.]+) miles to the finish\.\s*/))) { out.push('new route.', far(+m[1]) + ' to the finish.'); s = s.slice(m[0].length); continue; }
    if ((m = s.match(/^Mile (\d+)\. ([\d.]+) miles an hour\.$/))) { out.push(`mile ${m[1]}.`); if (+m[2] >= 3 && +m[2] <= 40) out.push(`${m[2]} miles an hour.`); return out; }
    if ((m = s.match(/^In ([^,]+), /))) { out.push(`in ${m[1]},`); s = s.slice(m[0].length); continue; }
    if ((m = s.match(/^(?:Stay on (.+)|Keep going) for (.+?)\.?$/))) { if (m[1]) { out.push('stay'); road(m[1]); } else out.push('keep going'); out.push(`for ${m[2]}.`); return out; }
    if (/^arrive back at the finish\.?$/i.test(s)) { out.push('arrive back at the finish.'); return out; }
    if ((m = s.match(/^(turn left|turn right|bear left|bear right|make a U-turn|continue|head out)(?: straight)?(?: (?:onto|on) (.+?))?(?:, then (turn left|turn right|bear left|bear right|make a U-turn))?\.?$/i))) { const k = m[1].toLowerCase(); if (m[2]) { out.push(k); road(m[2]); } else out.push(ALONE[k]); if (m[3]) out.push(`then ${m[3].toLowerCase()}.`); return out; }
    return null;
  }
  return out.length ? out : null;
}
/* Road names come in packs of neighbours. `load(file)` gives a file's bytes. */
function bank(load) {
  const open = new Map(); let where = null, ver = '';
  const names = () => where || (where = load('names.json').then(b => { const j = JSON.parse(new TextDecoder().decode(b)), w = new Map(); ver = j.v; j.packs.forEach((p, i) => p.forEach(n => w.has(n) ? w.get(n).push(i) : w.set(n, [i]))); return w; }).catch(e => { where = null; throw e; }));
  const pack = f => { let p = open.get(f); if (!p) { open.set(f, p = load(f, ver).then(b => { const n = new DataView(b).getUint32(0, true); return { b, at: 4 + n, head: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) }; })); p.catch(() => open.delete(f)); } return p; };
  const cut = (p, k) => { const h = Object.hasOwn(p.head, k) && p.head[k]; return h ? p.b.slice(p.at + h[0], p.at + h[0] + h[1]) : null; };
  const B = { names, ready: () => Promise.all([pack('core.bin'), names()]) };
  B.clip = async k => {
    if (k[0] !== '@') return cut(await pack('core.bin'), k); const w = await names(), n = k.slice(1), real = w.has(n) ? n : n + '.', at = w.get(real); if (!at) return null; const isOpen = i => open.has(i + '.bin'), i = at.find(isOpen) ?? at[0];
    return Promise.race([pack(i + '.bin').then(p => cut(p, '@' + real), () => null), new Promise(r => setTimeout(r, 900, null))]);   // no signal and not on the phone: the turn goes out without the name
  };
  /* bring these roads' packs onto the phone, a few at a time. Returns how many couldn't be had. */
  B.want = async list => { const w = await names(), need = new Set(list.filter(n => w.has(n))), q = [], worth = new Map(); for (const n of need) for (const i of w.get(n)) worth.set(i, (worth.get(i) || 0) + 1);
    for (const n of need) { const at = w.get(n); if (!at.some(i => q.includes(i))) q.push(at.reduce((a, b) => worth.get(b) > worth.get(a) ? b : a)); }   // a name in several files: take the file with the most names this ride needs
    let bad = 0; await Promise.all([1, 2, 3].map(async () => { while (q.length) try { await pack(q.shift() + '.bin'); } catch { bad++; } })); return bad; };
  return B;
}
/* clips -> one stretch of sound. A name that isn't on the phone is left out, and the words before it end the sentence. */
async function join(ks, clip, decode, rate) {
  const got = await Promise.all(ks.map(k => clip(k))), use = []; for (let i = 0; i < ks.length; i++) { if (got[i]) use.push([ks[i], got[i]]); else if (ks[i][0] === '@') { const k = ALONE[ks[i - 1]], b = k && await clip(k); if (!b) throw new Error('Voice: no clip for ' + ks[i - 1]); use[use.length - 1] = [k, b]; } else throw new Error('Voice: no clip for ' + ks[i]); }
  const parts = await Promise.all(use.map(async ([k, b]) => { const x = await decode(b); let a = 0, z = x.length; while (a < z && Math.abs(x[a]) < .004) a++; while (z > a && Math.abs(x[z - 1]) < .004) z--; return [k, x.subarray(a, z)]; }));   // MP3 pads both ends with silence
  const gap = (k, n) => !n ? 0 : /\.$/.test(k) ? .22 : /,$/.test(k) ? .11 : /^then/.test(n) ? .13 : /^for/.test(n) ? .05 : .02, len = parts.map(([k, x], i) => x.length + Math.round(rate * gap(k, parts[i + 1] && parts[i + 1][0])));
  const o = new Float32Array(len.reduce((a, b) => a + b, 0)); let at = 0; parts.forEach(([, x], i) => { o.set(x, at); at += len[i]; }); return o;
}
/* plays it. `system(text)` is the phone's own voice, used if this one can't: a turn matters more than the music. */
function player({ nav = root.navigator, Ctx = root.AudioContext, load, system }) {
  const session = !!(nav && nav.audioSession), old = !session && /iP(hone|ad|od)/.test(nav && nav.userAgent || '');   // an iPhone too old to mix would go silent with the ring switch
  let ctx = null, now = null, turn = 0; const B = bank(load), V = { hold: false, can: !!(Ctx && !old), mixes: session, want: l => B.want(l) };
  const decode = async b => { const a = await ctx.decodeAudioData(b); return a.getChannelData(0); };
  const stop = () => { turn++; if (now) { const s = now; now = null; try { s.stop(); } catch { /* already over */ } } };
  /* must first run inside a tap, or iOS keeps the page silent */
  V.wake = () => { if (!V.can) return; try { if (session) nav.audioSession.type = 'transient'; if (!ctx) ctx = new Ctx(); if (ctx.state !== 'running') ctx.resume().catch(() => {}); } catch { V.can = false; return; } B.ready().catch(() => {}); };
  V.rest = () => { V.hold = false; stop(); if (!ctx) return; ctx.suspend().catch(() => {}); try { if (session) nav.audioSession.type = 'auto'; } catch { /* fine */ } };
  V.stop = stop;
  let line = Promise.resolve();
  V.say = (text, wait) => {                        // `wait`: let the one before finish. Anything else cuts in.
    if (!wait) { stop(); line = Promise.resolve(); } const mine = turn;
    return line = line.then(async () => {
      try {
        if (mine !== turn) return; const ks = plan(text); if (!ks) throw new Error('Voice: no words for ' + text); V.wake(); if (!ctx) throw new Error('Voice: no sound');
        const x = await join(ks, B.clip, decode, ctx.sampleRate); if (mine !== turn) return;
        if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 600))]); if (mine !== turn) return; if (ctx.state !== 'running') throw new Error('Voice: no sound');
        const b = ctx.createBuffer(1, x.length, ctx.sampleRate), s = ctx.createBufferSource(); b.getChannelData(0).set(x); s.buffer = b; s.connect(ctx.destination); now = s;
        await new Promise(r => { s.onended = r; s.start(); }); if (now === s) now = null; if (!V.hold && mine === turn) ctx.suspend().catch(() => {});
      } catch (e) { if (mine === turn) system(text, wait); }
    });
  };
  return V;
}
let tidied = '';
/* a file of recordings, kept on the phone once it has been fetched. Files from an older recording are thrown away. */
async function fetchPack(base, file, ver) {
  const url = base + file + (ver ? '?v=' + ver : ''), get = async () => { const r = await fetch(url); if (!r.ok) throw new Error(url); return r; };
  if (!ver || !root.caches) return (await get()).arrayBuffer(); let c; try { c = await caches.open(KEEP); } catch { return (await get()).arrayBuffer(); }
  if (tidied !== ver) { tidied = ver; c.keys().then(a => a.forEach(k => { if (!k.url.endsWith('?v=' + ver)) c.delete(k); })).catch(() => {}); }
  const hit = await c.match(url); if (hit) return hit.arrayBuffer(); const r = await get(); c.put(url, r.clone()).catch(() => {}); return r.arrayBuffer();
}
root.Voice = { plan, bank, join, player, fetchPack, KEEP };
if (typeof module !== 'undefined') module.exports = root.Voice;
})(typeof self !== 'undefined' ? self : globalThis);
