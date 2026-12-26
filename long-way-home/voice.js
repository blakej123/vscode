/* The app's own voice, for iPhones. Safari's built-in speech takes the sound away from music and audiobooks and never
   gives it back, so they stay stopped. This makes the speech here (SVOX Pico, offline, about 2 MB) and plays it as
   'transient' audio, which iOS mixes over whatever else is playing. Nothing gets paused, so nothing has to resume. */
(function (root) {
'use strict';
const RATE = 16000, MEM = 2500000;
/* text in, 16-bit samples out. `load(name)` gives a file's bytes. */
async function picoVoice(init, load) {
  const [ta, sg, wasm] = await Promise.all(['en-US_ta.bin', 'en-US_lh0_sg.bin', 'svoxpico.wasm'].map(load)), m = await init({ wasmBinary: wasm });
  const ok = (code, what) => { if (code !== 0) throw new Error(`Voice: ${what} failed (${code})`); };
  const alloc = n => { const p = m._malloc(n); if (!p) throw new Error('Voice: out of memory'); m.HEAPU8.fill(0, p, p + n); return p; }, ptr = p => m.HEAPU32[p >> 2];
  const str = s => { const b = new TextEncoder().encode(s), p = alloc(b.length + 1); m.HEAPU8.set(b, p); return [p, b.length + 1]; };
  const out = alloc(4); ok(m._pico_initialize(alloc(MEM), MEM, out), 'start'); const sys = ptr(out), [name] = str('Ride');
  const res = [['ta.bin', ta], ['sg.bin', sg]].map(([f, d]) => { m.FS.writeFile('./' + f, new Uint8Array(d)); const p = alloc(4), n = alloc(200); ok(m._pico_loadResource(sys, str('./' + f)[0], p), 'loading ' + f); ok(m._pico_getResourceName(sys, ptr(p), n), 'naming ' + f); return n; });
  ok(m._pico_createVoiceDefinition(sys, name), 'voice'); for (const n of res) ok(m._pico_addResourceToVoiceDefinition(sys, name, n), 'voice part');
  ok(m._pico_newEngine(sys, name, out), 'engine'); const eng = ptr(out), buf = alloc(4096), num = alloc(4), type = alloc(4);
  return text => {
    const [p, len] = str(text.replace(/[’‘]/g, "'").replace(/[<>\\]/g, ' ')), parts = []; let total = 0;
    try {
      for (let at = 0; at < len;) {
        ok(m._pico_putTextUtf8(eng, p + at, len - at, num), 'text'); const took = m.HEAP16[num >> 1]; at += took; let code, got = 0;
        do { code = m._pico_getData(eng, buf, 4096, num, type); if (code !== 200 && code !== 201) ok(code || -1, 'speech'); const n = m.HEAP16[num >> 1]; if (n > 0) { parts.push(m.HEAPU8.slice(buf, buf + n)); total += n; got = 1; } } while (code === 201);
        if (!took && !got) throw new Error('Voice: stuck');
      }
    } catch (e) { m._pico_resetEngine(eng, 0); throw e; } finally { m._free(p); }
    const b = new Uint8Array(total); let o = 0; for (const x of parts) { b.set(x, o); o += x.length; } return new Int16Array(b.buffer, 0, total >> 1);
  };
}
/* Pico is boomy and quiet: cut the low middle, lift the consonants, then level it so it carries over an audiobook and wind. */
function polish(pcm) {
  const x = Float32Array.from(pcm, v => v / 32768), w = f => 2 * Math.PI * f / RATE;
  const run = (b0, b1, b2, a0, a1, a2) => { let p = 0, q = 0, r = 0, s = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * p + b2 * q - a1 * r - a2 * s) / a0; q = p; p = v; s = r; r = y; x[i] = y; } };
  const shelf = (f, db, hi) => { const A = 10 ** (db / 40), c = Math.cos(w(f)) * (hi ? -1 : 1), g = 2 * Math.sqrt(A) * Math.sin(w(f)) / Math.SQRT2, k = hi ? -1 : 1; run(A * (A + 1 - (A - 1) * c + g), k * 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - g), A + 1 + (A - 1) * c + g, k * -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - g); };
  const peak = (f, q, db) => { const A = 10 ** (db / 40), c = Math.cos(w(f)), g = Math.sin(w(f)) / (2 * q); run(1 + g * A, -2 * c, 1 - g * A, 1 + g / A, -2 * c, 1 - g / A); };
  shelf(177, -2.6); peak(440, .667, -9.7); shelf(5180, 10.6, true);
  let top = 0; for (const v of x) top = Math.max(top, Math.abs(v)); if (top) for (let i = 0; i < x.length; i++) x[i] = Math.tanh(2.2 * x[i] / top) / Math.tanh(2.2) * .97; return x;
}
/* plays it. `system(text)` is the phone's own voice, used if this one can't start: a turn matters more than the music. */
function player({ nav = root.navigator, Ctx = root.AudioContext, voice, system }) {
  let ctx = null, load = null, now = null, turn = 0; const V = { hold: false, can: !!(nav && nav.audioSession && Ctx) };
  const ready = () => load || (load = voice().catch(e => { load = null; throw e; }));
  const stop = () => { turn++; if (now) { const s = now; now = null; try { s.stop(); } catch { /* already over */ } } };
  /* must first run inside a tap, or iOS keeps the page silent */
  V.wake = () => { if (!V.can) return; try { nav.audioSession.type = 'transient'; if (!ctx) ctx = new Ctx(); if (ctx.state !== 'running') ctx.resume().catch(() => {}); } catch { V.can = false; return; } ready().catch(() => {}); };
  V.rest = () => { V.hold = false; stop(); if (!ctx) return; ctx.suspend().catch(() => {}); try { nav.audioSession.type = 'auto'; } catch { /* fine */ } };
  V.stop = stop;
  let line = Promise.resolve();
  V.say = (text, wait) => {                        // `wait`: let the one before finish. Anything else cuts in.
    if (!wait) { stop(); line = Promise.resolve(); } const mine = turn;
    return line = line.then(async () => {
      try {
        const speak = await ready(); if (mine !== turn) return; V.wake();
        if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 600))]); if (mine !== turn) return; if (ctx.state !== 'running') throw new Error('Voice: no sound');
        const x = polish(speak(text)), b = ctx.createBuffer(1, x.length, RATE), s = ctx.createBufferSource(); b.getChannelData(0).set(x); s.buffer = b; s.connect(ctx.destination); now = s;
        await new Promise(r => { s.onended = r; s.start(); }); if (now === s) now = null; if (!V.hold && mine === turn) ctx.suspend().catch(() => {});
      } catch (e) { if (mine === turn) system(text, wait); }
    });
  };
  return V;
}
root.Voice = { picoVoice, polish, player, RATE };
if (typeof module !== 'undefined') module.exports = root.Voice;
})(typeof self !== 'undefined' ? self : globalThis);
