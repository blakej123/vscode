// The course site. Same pattern as lesson 3.4: state first, then functions that draw it.
import { parseLesson, markdown, inline, esc } from './lib/parse.js';
import { runJS, runHTML, page, plain, tidy } from './lib/runner.js';
import { createSim, MISSIONS, openPR, mergePR, edit, liveText, dirty } from './lib/gitsim.js';

const REPO = 'https://github.com/blakej123/vscode', PIN = '75287bb898f239ee1950512aa2c6109283df772c';   // the version of the bike app the lessons quote
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const main = $('#main');

/* ---------- saved progress ---------- */
const KEY = 'zero-to-shipped', PARTS = ['done', 'code', 'pass', 'todo', 'quiz', 'sim'];
const fresh = () => ({ v: 1, done: {}, code: {}, pass: {}, todo: {}, quiz: {}, sim: {} });
function clean(x) {                                  // anything pasted or stored is checked before it's used
  if (!x || typeof x !== 'object') return null;
  const s = fresh();
  for (const k of PARTS) if (x[k] && typeof x[k] === 'object' && !Array.isArray(x[k])) s[k] = { ...x[k] };
  return s;
}
const read = () => { try { return clean(JSON.parse(localStorage.getItem(KEY))) || fresh(); } catch { return fresh(); } };
let S = read(), warned = false;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch { if (!warned) { warned = true; toast('This browser won\'t save your progress. A private window can cause that.'); } }
}
addEventListener('storage', e => { if (e.key === KEY) S = read(); });     // two tabs open: don't overwrite each other
const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

let timer; const toast = t => { $('#toast').textContent = t; clearTimeout(timer); timer = setTimeout(() => { $('#toast').textContent = ''; }, 3200); };
async function copy(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch { const t = el('<textarea class="ta" readonly></textarea>'); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); toast(ok ? done : 'Couldn\'t copy. Select the text and copy it by hand.'); }
}

/* ---------- content ---------- */
const files = new Map();
const get = path => { if (!files.has(path)) files.set(path, fetch(path).then(r => { if (!r.ok) throw new Error(`${path}: ${r.status}`); return path.endsWith('.json') ? r.json() : r.text(); }).catch(e => { files.delete(path); throw e; })); return files.get(path); };
let course, titles = {};
const order = () => course.parts.flatMap(p => p.lessons);
const partOf = id => course.parts.find(p => p.lessons.includes(id));
const num = id => id.replace('-', '.');
const nextUp = () => order().find(id => !S.done[id]);
const ICON = { yes: '<svg viewBox="0 0 18 18" aria-label="Pass"><circle cx="9" cy="9" r="9" fill="var(--blue)"/><path d="M5 9.2l2.8 2.8L13 6.4" fill="none" stroke="var(--on)" stroke-width="2.2"/></svg>', no: '<svg viewBox="0 0 18 18" aria-label="Not yet"><circle cx="9" cy="9" r="7.8" fill="none" stroke="var(--hot)" stroke-width="2.2"/><path d="M6 6l6 6M12 6l-6 6" stroke="var(--hot)" stroke-width="2.2"/></svg>' };

// Colours for code. One pass, so a word inside a string is never coloured twice.
const WORDS = /^(const|let|var|function|return|if|else|for|of|in|while|new|async|await|import|export|from|try|catch|throw|class|switch|case|default|type|true|false|null|undefined|SELECT|FROM|WHERE|AND|OR|ORDER|BY|GROUP|JOIN|LEFT|ON|LIMIT|DESC|AS|COUNT|SUM|AVG|DELETE|IS|NULL|INTEGER|TEXT)$/;
const paint = code => code.replace(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\w.]*)|([A-Za-z_$][\w$]*)|([\s\S])/g,
  (m, c, s, n, w) => c && !/^\/\/\S*\.\w/.test(c) ? `<span class="c">${esc(m)}</span>` : s ? `<span class="s">${esc(m)}</span>` : n ? `<span class="n">${esc(m)}</span>` : w && WORDS.test(w) ? `<span class="k">${w}</span>` : esc(m));
const prose = text => { const d = el(`<div>${markdown(text)}</div>`); $$('pre.code code', d).forEach(c => { c.innerHTML = paint(c.textContent); }); return d; };

/* ---------- home ---------- */
const graph = now => strip(now, 'wide', 1120, 26, 7, 118, [course.parts]) + strip(now, 'narrow', 350, 21, 6, 84, [course.parts.slice(0, 2), course.parts.slice(2, 4), course.parts.slice(4)]);
// One row of branches for each list in `rows`. Every dot in a row is the same distance from the next, so longer parts get longer branches.
function strip(now, cls, W, k, r, h, rows) {
  const top = r + 4, y = h - 34, GAP = 14, all = p => p.lessons.every(id => S.done[id]);
  const body = rows.map((parts, n) => {
    const step = (W - parts.length * (2 * k + GAP)) / parts.reduce((t, p) => t + p.lessons.length - 1, 0); let x = 4;
    return `<g transform="translate(0 ${n * h})"><path class="ln main" d="M0 ${y}H${W}"/>` + parts.map(p => {
      const a = x, l = a + k, e = l + step * (p.lessons.length - 1), z = e + k; x = z + GAP;
      const dots = p.lessons.map((id, j) => `<circle cx="${(l + j * step).toFixed(1)}" cy="${top}" r="${r}" class="${S.done[id] ? 'on' : id === now ? 'now' : ''}"/>`).join('');
      return `<a href="#/part/${p.n}" aria-label="Part ${p.n}: ${esc(p.title)}"><rect x="${a}" y="0" width="${z - a}" height="${h - 6}" fill="transparent"/><path class="ln ${all(p) ? 'on' : ''}" d="M${a} ${y}C${a + k * .7} ${y} ${a + k * .3} ${top} ${l} ${top}H${e}C${z - k * .3} ${top} ${z - k * .7} ${y} ${z} ${y}"/>${dots}<circle cx="${z}" cy="${y}" r="${r + 1}" class="${all(p) ? 'on' : ''}"/><text x="${(a + z) / 2}" y="${(top + y) / 2 + 8}" text-anchor="middle">${p.n}</text></a>`;
    }).join('') + (n ? '' : `<text class="m" x="0" y="${y + 21}">main</text>`) + '</g>';
  }).join('');
  return `<svg class="graph ${cls}" viewBox="0 0 ${W} ${h * rows.length}" role="group" aria-label="The course drawn as a Git history: seven branches that each merge back into main">${body}</svg>`;
}
function home(partN) {
  const now = nextUp(), started = Object.keys(S.done).length > 0, t = now && titles[now];
  main.innerHTML = `<section class="hero"><div class="in"><h1>Learn to build software by building it</h1>
    <p>${order().length} short lessons and five projects that grow into one product. You learn to read code using your own bike app, and you learn to work with Claude instead of just watching it.</p>
    ${now ? `<a class="go" href="#/lesson/${now}"><span>${started ? 'Carry on' : 'Start here'}<small>${num(now)} ${esc(t.title)}, about ${t.mins} min</small></span></a>` : '<a class="go" href="#/project/5">Every lesson done. Go and sell it</a>'}
    ${graph(now)}
    <div class="key"><span>Each arc is a branch, and each dot is a lesson. Finish a part and it merges into main.</span></div></div></section>
    <div class="parts">${course.parts.map(p => {
      const pr = course.projects.find(x => x.n === p.project);
      return `<section class="part" id="part-${p.n}"><div><h2>${p.n}. ${esc(p.title)}</h2><p>${esc(p.line)}</p><span class="tag">${p.where === 'phone' ? 'Works on your phone' : 'Needs a computer for the practice'}</span></div>
      <ol class="les">${p.lessons.map(id => `<li class="${S.done[id] ? 'on' : id === now ? 'now' : ''}"><a href="#/lesson/${id}"><b>${num(id)} ${esc(titles[id].title)}</b><em>${S.done[id] ? 'Done' : titles[id].mins + ' min'}</em></a></li>`).join('')}${pr ? `<li class="proj"><a href="#/project/${pr.n}"><b>Project ${pr.n}: ${esc(pr.title)}</b><em>Project</em></a></li>` : ''}</ol></section>`;
    }).join('')}
    <section class="part"><div><h2>Side quests</h2><p>Real improvements to things you already own, for when the main path gets heavy.</p></div><p><a href="#/side-quests">See the list</a></p></section></div>`;
  if (partN) $('#part-' + partN)?.scrollIntoView();
}

/* ---------- lesson ---------- */
const DRAW = {
  text: b => prose(b.text),
  note: b => { const d = el(`<aside class="box nt">${b.label ? `<h3>${esc(b.label)}</h3>` : ''}<div class="pad"></div></aside>`); $('.pad', d).append(...prose(b.text).childNodes); return d; },
  ask(b) {
    const d = el(`<section class="box ask"><h3>${esc(b.label || 'Ask Claude')}</h3><div class="pad"><pre></pre><button class="pill">Copy</button></div></section>`);
    $('pre', d).textContent = b.text; $('button', d).onclick = () => copy(b.text); return d;
  },
  todo(b) {
    const d = el(`<section class="box do"><div class="pad"><div class="t"></div><label><input type="checkbox" id="todo-${b.id}"><span>I've done this</span></label></div></section>`), c = $('input', d);
    $('.t', d).append(...prose(b.text).childNodes); c.checked = !!S.todo[b.id]; c.onchange = () => { if (c.checked) S.todo[b.id] = today(); else delete S.todo[b.id]; save(); }; return d;
  },
  xray(b) {
    const link = b.file ? `<a href="${REPO}/blob/${PIN}/${b.file}#L${b.line}" target="_blank" rel="noopener">${esc(b.file.replace('long-way-home/', ''))}, line ${b.line}</a>` : '';
    const d = el(`<section class="box xr"><div class="bh"><h3>${esc(b.title)}</h3>${link || '<span></span>'}</div><ol>${b.rows.map((r, i) => r.note ? `<li><button aria-expanded="false" aria-controls="n${i}"><code>${paint(r.code) || '&nbsp;'}</code></button><p hidden>${inline(r.note)}</p></li>` : `<li><button tabindex="-1" disabled><code>${paint(r.code) || '&nbsp;'}</code></button></li>`).join('')}</ol><div class="bar"><button class="lk">Explain every line</button></div></section>`);
    $$('button[aria-expanded]', d).forEach(x => { x.removeAttribute('aria-controls'); x.onclick = () => { const on = x.getAttribute('aria-expanded') !== 'true'; x.setAttribute('aria-expanded', on); x.nextElementSibling.hidden = !on; }; });
    const all = $('.lk', d); all.onclick = () => { const on = all.textContent.startsWith('Explain'); $$('button[aria-expanded]', d).forEach(x => { x.setAttribute('aria-expanded', on); x.nextElementSibling.hidden = !on; }); all.textContent = on ? 'Hide the notes' : 'Explain every line'; };
    return d;
  },
  quiz(b, id, k) {
    const d = el('<section class="box"><h3>Check yourself</h3><div class="pad"></div></section>');
    b.items.forEach((it, i) => {
      const key = `${id}:${k}:${i}`, f = el(`<fieldset class="q"><legend>${inline(it.q)}</legend>${it.options.map(o => `<button type="button">${inline(o)}</button>`).join('')}<div class="say" role="status" hidden></div></fieldset>`), bs = $$('button', f), why = $('.say', f);
      const settle = () => { bs.forEach((x, j) => { x.disabled = true; if (j === it.answer) x.className = 'right'; }); why.className = 'say'; why.innerHTML = `<p>${inline(it.why)}</p>`; why.hidden = false; };
      bs.forEach((x, j) => { x.onclick = () => { if (j === it.answer) { S.quiz[key] = 1; save(); settle(); } else { x.className = 'wrong'; x.disabled = true; why.className = 'say bad'; why.innerHTML = '<p>Not that one. Think it through and pick again.</p>'; why.hidden = false; } }; });
      if (S.quiz[key]) settle();
      $('.pad', d).append(f);
    });
    return d;
  },
  predict(b, id, k) {
    const key = `${id}:${k}`, flat = s => tidy(s).replace(/\s+/g, '').replace(/^["'](.*)["']$/, '$1').toLowerCase(), fid = `p-${id}-${k}`;
    const d = el(`<section class="box pr"><h3>What does it print?</h3><pre class="code"><code>${paint(b.code)}</code></pre><div class="pad"><form><input id="${fid}" aria-label="Your prediction" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Your prediction"><button class="run">Check</button></form><div class="say" role="status" hidden></div><button class="lk" hidden>Show the answer</button></div></section>`);
    const say = $('.say', d), show = $('.lk', d), input = $('input', d);
    const settle = right => { say.className = 'say'; say.innerHTML = `<p><strong>${right ? 'Right.' : 'The answer is'}</strong> <code>${esc(b.answer)}</code></p><p>${inline(b.why)}</p>`; say.hidden = false; show.hidden = true; S.quiz[key] = right ? 1 : 2; save(); };
    $('form', d).onsubmit = e => { e.preventDefault(); if (!input.value.trim()) return input.focus(); if (flat(input.value) === flat(b.answer)) return settle(true); say.className = 'say bad'; say.innerHTML = '<p>Not quite. Go line by line and write down what each name holds.</p>'; say.hidden = false; show.hidden = false; };
    show.onclick = () => settle(false);
    if (S.quiz[key]) { input.value = S.quiz[key] === 1 ? b.answer : ''; settle(S.quiz[key] === 1); }
    return d;
  },
  exercise: exercise,
  sim: b => playground(b.mission),
};

const KEYS = ['{', '}', '(', ')', '[', ']', '=>', '=', ';', ':', '.', ',', '"', "'", '`', '${', '!', '&', '|', '?', '<', '>', '+', '-', '*', '/', '%', '_'];
function editor(box, value, onInput) {
  const t = $('textarea', box);
  const grow = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 4 + 'px'; };
  const put = s => { t.setRangeText(s, t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input')); };
  t.value = value;
  t.oninput = () => { const at = t.selectionStart, was = t.value, now = tidy(was); if (now !== was) { t.value = now; t.selectionStart = t.selectionEnd = at + now.length - was.length; } grow(); onInput(t.value); };
  let esc1 = false;
  t.onkeydown = e => {
    if (e.key === 'Escape') { esc1 = true; return; }                       // Escape, then Tab, leaves the editor
    if (e.key === 'Tab' && !e.shiftKey && !esc1) { e.preventDefault(); put('  '); }
    else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.isComposing) { const line = t.value.slice(0, t.selectionStart).split('\n').pop(); e.preventDefault(); put('\n' + /^\s*/.exec(line)[0] + (/[{([]\s*$/.test(line) ? '  ' : '')); }
    else if (e.key === 'Enter') { e.preventDefault(); $('.run', box).click(); }
    if (e.key !== 'Tab') esc1 = false;
  };
  const keys = $('.keys', box); if (keys) { keys.innerHTML = KEYS.map(k => `<button type="button" tabindex="-1">${esc(k)}</button>`).join(''); $$('button', keys).forEach((k, i) => { k.onpointerdown = e => e.preventDefault(); k.onclick = () => { t.focus({ preventScroll: true }); put(KEYS[i]); }; }); }
  requestAnimationFrame(grow); return { t, grow, set(v) { t.value = v; grow(); onInput(v); } };
}
const AREA = label => `<textarea spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" aria-label="${label}"></textarea><div class="keys" aria-hidden="true"></div>`;

function exercise(b) {
  const html = b.mode === 'html', d = el(`<section class="box ex" id="ex-${b.id}"><h3>Your turn</h3><div class="task"></div>${AREA('Code editor')}${html ? '<p class="cap">Your page, live</p><iframe class="prev" sandbox="allow-scripts allow-forms" title="Preview of your page"></iframe>' : ''}
    <div class="bar"><button class="run">${html ? 'Check' : 'Run'}</button><button class="lk hint" ${b.hints.length ? '' : 'hidden'}>Hint</button><button class="lk reset">Start over</button><button class="lk sol" hidden>Show one solution</button></div><div class="out" aria-live="polite"></div></section>`);
  $('.task', d).append(...prose(b.task).childNodes);
  const out = $('.out', d), run = $('.run', d), sol = $('.sol', d), frame = $('.prev', d); let tries = 0, hint = 0, pt, turn = 0;
  const show = () => { if (frame) frame.srcdoc = page(ed.t.value); };
  const ed = editor(d, S.code[b.id] ?? b.starter, v => { if (v === b.starter) delete S.code[b.id]; else S.code[b.id] = v; save(); if (html) { clearTimeout(pt); pt = setTimeout(show, 700); } });
  if (html) show();
  const passed = () => el(`<div class="say good"><p><strong>That works.</strong> ${b.after ? inline(b.after.replace(/\n+/g, ' ')) : ''}</p></div>`);
  if (S.pass[b.id]) { out.append(passed()); sol.hidden = false; }
  run.onclick = async () => {
    const code = ed.t.value, me = ++turn; run.disabled = true;
    if (html) show();
    const r = await (html ? runHTML : runJS)(code, b.tests);
    if (me !== turn) return;
    run.disabled = false; out.replaceChildren();
    if (r.logs.length) { const l = el('<div class="log" tabindex="0" aria-label="Printed by your code"></div>'); l.textContent = r.logs.join('\n'); out.append(l); }
    if (r.error) out.append(el(`<div class="say bad"><p><strong>${r.line ? `Line ${r.line}: ` : ''}</strong>${r.results || r.line || r.plain ? `<code>${esc(r.error)}</code>` : esc(r.error)}</p>${r.plain ? `<p>${inline(r.plain)}</p>` : ''}</div>`));
    if (r.results) {
      const ok = r.results.every(x => x.ok);
      out.append(el(`<ul>${r.results.map((x, i) => { const t = b.tests[i], label = t.note ? inline(t.note) : `<code>${esc(t.run)}</code>`; return `<li class="${x.ok ? 'yes' : 'no'}">${ICON[x.ok ? 'yes' : 'no']}${label}${x.ok ? '' : `<small>${x.error ? `Error: ${esc(x.error)}${plain(x.error) ? '. ' + inline(plain(x.error)) : ''}` : html && x.want === 'true' ? 'Not yet' : `Got <code>${esc(x.got)}</code>, expected <code>${esc(x.want)}</code>`}</small>`}</li>`; }).join('')}</ul>`));
      if (ok) { S.pass[b.id] = S.pass[b.id] || today(); save(); out.prepend(passed()); sol.hidden = false; return; }
    }
    if (++tries >= 3) sol.hidden = false;
  };
  $('.hint', d).onclick = e => { out.append(el(`<div class="say"><p>${inline(b.hints[hint].replace(/\n/g, ' '))}</p></div>`)); if (++hint >= b.hints.length) e.target.hidden = true; else e.target.textContent = 'Another hint'; };
  $('.reset', d).onclick = e => { const was = ed.t.value; if (was === b.starter) return; ed.set(b.starter); out.replaceChildren(); const u = el('<div class="say"><p>Back to the start. <button class="lk">Undo</button></p></div>'); $('button', u).onclick = () => { ed.set(was); u.remove(); }; out.append(u); };
  sol.onclick = () => { if ($('.shown', d)) return; const p = el(`<div class="shown"><p>One way to do it. Yours may be different and just as good. If you looked before solving it, close this, wait ten minutes, and write it from memory.</p><pre class="code"><code>${paint(b.solution)}</code></pre></div>`); out.append(p); };
  return d;
}

async function lesson(id) {
  const text = await get(`lessons/${id}.md`); if (!location.hash.endsWith('/' + id)) return;
  const { meta, blocks } = parseLesson(text), part = partOf(id), all = order(), i = all.indexOf(id), next = all[i + 1], prev = all[i - 1];
  const tips = (meta.tips || '').split(',').filter(Boolean);
  main.innerHTML = `<article><header class="lh"><div class="wrap"><span class="tag">Part ${part.n}, ${esc(part.title)}</span><h1>${esc(meta.title)}</h1><p>${inline(meta.sum)}</p></div></header><div class="wrap body"></div></article>`;
  const body = $('.body', main);
  blocks.forEach((b, k) => body.append(DRAW[b.kind](b, id, k)));
  if (tips.length) body.append(el(`<p class="tag">Boris's ${tips.length > 1 ? 'tips' : 'tip'} in this lesson: ${tips.map(n => `<a href="#/tips/${n}">${n}</a>`).join(', ')}</p>`));
  const last = part.lessons[part.lessons.length - 1] === id && part.project;
  const end = el(`<div class="end"><p></p><button class="go"></button>${prev ? `<a class="pn" href="#/lesson/${prev}">Back to ${num(prev)}</a>` : ''}</div>`), btn = $('button', end), left = $('p', end);
  const ex = blocks.filter(b => b.kind === 'exercise');
  const draw = () => { const n = ex.filter(b => !S.pass[b.id]).length; left.textContent = S.done[id] ? 'You finished this one.' : n ? `${n} ${n === 1 ? 'exercise' : 'exercises'} not solved yet. You can move on and come back.` : ''; btn.textContent = S.done[id] ? (last ? `Go to Project ${part.project}` : next ? `Next: ${titles[next].title}` : 'Back to the course') : 'Finish this lesson'; };
  btn.onclick = () => { if (!S.done[id]) { S.done[id] = today(); save(); } location.hash = last ? `#/project/${part.project}` : next ? `#/lesson/${next}` : '#/'; };
  body.append(end); draw(); body.addEventListener('click', () => setTimeout(draw, 600));
  document.title = `${meta.title} | Zero to Shipped`;
}

/* ---------- git playground ---------- */
function playground(mission) {
  const M = MISSIONS[mission], d = el(`<section class="box sim"><h3>${esc(M ? M.title : 'Git playground')}</h3><div class="pad" style="padding-bottom:12px"><p>${M ? 'Type the commands, or tap the buttons. Nothing here is real, so you can\'t break anything.' : 'Try anything. Nothing here is real.'}</p></div>
    <div class="sites"><div class="live"><span>What visitors see</span><b></b></div><div class="mine"><span>In your copy</span><b></b></div></div><div class="sg" tabindex="0" role="img"></div>${M ? '<ol class="steps"></ol>' : ''}<div class="confl" hidden><label>The file, with both versions in it<textarea spellcheck="false" autocapitalize="off" autocorrect="off"></textarea></label></div>
    <div class="term"><div class="hist" tabindex="0" aria-live="polite"></div><form><span aria-hidden="true">$</span><input aria-label="Git command" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="git status"><button>Run</button></form></div><div class="chips"></div></section>`);
  let sim, wasLive = '', past = [], pi = 0; const hist = $('.hist', d), input = $('input', d), confl = $('.confl', d), ta = $('textarea', d);
  const print = (cmd, r) => { if (cmd) hist.append(el(`<div class="cmd">$ ${esc(cmd)}</div>`)); if (r.text) { const o = el(`<div class="${r.ok ? '' : 'err'}"></div>`); o.textContent = r.text; hist.append(o); } hist.scrollTop = hist.scrollHeight; };
  const act = (label, f) => { const r = f(); print(label, r); draw(); };
  const cmd = line => { const c = tidy(line).trim(); if (!c) return; past.push(c); pi = past.length; act(c, () => { const r = sim.run(c); if (/^git log/.test(c)) sim.s.seen.add('log'); return r; }); };
  function start() { sim = createSim(M && M.setup); hist.replaceChildren(); wasLive = liveText(sim.s); print('', { ok: true, text: M && M.setup ? 'You are on my-headline, with pull request #1 open. While you worked, someone else merged a change to the same line.' : 'You are on main, and GitHub has the same version.' }); draw(); }
  function draw() {
    const s = sim.s, live = liveText(s);
    $('.live b', d).textContent = live; $('.mine b', d).textContent = s.conflict && /<<<<<<<|=======|>>>>>>>/.test(s.work) ? 'Two versions, waiting for you to choose' : s.work + (dirty(s) || s.conflict ? ' (not committed)' : '');
    if (live !== wasLive) { wasLive = live; $('.live', d).classList.add('flash'); setTimeout(() => $('.live', d).classList.remove('flash'), 1400); }
    // the history, oldest at the left, one row per branch
    const rows = ['main', ...new Set([...s.order.map(id => s.commits[id].branch), ...Object.keys(s.branches)].filter(b => b !== 'main'))], X = i => 34 + i * 74, Y = b => 46 + rows.indexOf(b) * 74, at = Object.fromEntries(s.order.map((id, i) => [id, i])), W = Math.max(X(s.order.length - 1) + 210, 320), H = 46 + rows.length * 74 - 22;
    let g = ''; for (const id of s.order) for (const p of s.commits[id].parents) { const x1 = X(at[p]), y1 = Y(s.commits[p].branch), x2 = X(at[id]), y2 = Y(s.commits[id].branch); g += `<path d="M${x1} ${y1}C${x1 + 38} ${y1} ${x2 - 38} ${y2} ${x2} ${y2}" fill="none" stroke="var(--blue)" stroke-width="4"/>`; }
    const tags = {}; for (const [b, id] of Object.entries(s.branches)) (tags[id] ||= []).push(b + (b === s.head ? ' (you)' : '')); for (const [b, id] of Object.entries(s.remote)) (tags[id] ||= []).push('GitHub ' + b);
    for (const id of s.order) { const c = s.commits[id], x = X(at[id]), y = Y(c.branch), last = s.order[s.order.length - 1] === id, here = s.branches[s.head] === id; g += `<circle cx="${x}" cy="${y}" r="11" fill="${s.remote.main === id ? 'var(--hotfill)' : 'var(--bg)'}" stroke="${here ? 'var(--ink)' : 'var(--blue)'}" stroke-width="4"><title>${esc(c.msg)}</title></circle><text class="m" x="${x}" y="${y + 29}" text-anchor="middle">${id}</text>`; if (tags[id]) tags[id].forEach((t, k) => { g += `<text x="${x + (last || c.branch !== 'main' ? 18 : -10)}" y="${y - 18 - (tags[id].length - 1 - k) * 15 + (tags[id].length > 1 ? 3 : 0)}">${esc(t)}</text>`; }); }
    const sg = $('.sg', d); sg.innerHTML = `<svg width="${W}" height="${H + 16}" viewBox="0 -16 ${W} ${H + 16}">${g}</svg>`; sg.setAttribute('aria-label', `History: ${s.order.length} commits. You are on ${s.head}. The orange one is live.`); sg.scrollLeft = 1e5;
    if (M) { let found = false; $('.steps', d).innerHTML = M.steps.map(([t, how, ok]) => { const on = ok(s), now = !on && !found; if (now) found = true; return `<li class="${on ? 'on' : now ? 'now' : ''}"><span>${esc(t)}${now ? `: ${esc(how).replace(/git .+?(?= then | , |, then|$)/g, m => `<code>${m}</code>`)}` : ''}</span></li>`; }).join(''); if (!found && !S.sim[mission]) { S.sim[mission] = today(); save(); toast('Mission complete'); } }
    confl.hidden = !s.conflict; if (s.conflict && ta.value !== s.work && document.activeElement !== ta) ta.value = s.work;
    const pr = s.prs.find(p => p.state === 'open'), chips = [['Change the headline', () => act('(edit the file)', () => edit(sim)), !s.conflict], ['git add .', () => cmd('git add .')], ['git commit', () => cmd(`git commit -m "${s.conflict ? 'Merge main' : 'New headline'}"`)], ['git push', () => cmd('git push')], ['Open pull request', () => act('(on GitHub: open a pull request)', () => openPR(sim)), s.head !== 'main' && !pr], [`Merge pull request #${pr && pr.n}`, () => act('(on GitHub: press Merge)', () => mergePR(sim, pr.n)), !!pr], ['git pull', () => cmd('git pull'), s.head === 'main'], ['Start over', start]];
    const box = $('.chips', d); box.replaceChildren(...chips.filter(c => c[2] !== false).map(([l, f]) => { const b = el('<button type="button"></button>'); b.textContent = l; b.onclick = f; return b; }));
  }
  ta.oninput = () => { sim.s.work = tidy(ta.value).trim(); sim.s.staged = null; draw(); };
  $('form', d).onsubmit = e => { e.preventDefault(); const v = input.value; input.value = ''; cmd(v); };
  input.onkeydown = e => { if (e.key === 'ArrowUp' && pi > 0) { e.preventDefault(); input.value = past[--pi]; } else if (e.key === 'ArrowDown') { pi = Math.min(past.length, pi + 1); input.value = past[pi] || ''; } };
  start(); return d;
}

/* ---------- other pages ---------- */
function checklist(root, key) {                     // "- [ ] item" lines become boxes you can tick
  $$('li', root).forEach(li => {
    const m = /^\[ \]\s*/.exec(li.textContent); if (!m) return; const k = `${key}:${li.textContent.slice(4, 64)}`; li.parentElement.className = 'ck'; li.innerHTML = li.innerHTML.replace(/^\[ \]\s*/, '');
    const l = el('<label><input type="checkbox"><span></span></label>'); $('span', l).append(...li.childNodes); const c = $('input', l); c.checked = !!S.todo[k]; c.onchange = () => { if (c.checked) S.todo[k] = today(); else delete S.todo[k]; save(); }; li.replaceChildren(l);
  });
}
async function doc(path, key, folder) {
  const hash = location.hash, d = prose((await get(path)).replace(/^# .*\n/, m => '## ' + m.slice(2))); if (location.hash !== hash) return;
  const h = $('h2', d), title = h.textContent; h.remove(); main.innerHTML = `<div class="wrap page"><h1>${esc(title)}</h1></div>`; const w = $('.page', main); w.append(...d.childNodes); checklist(w, key);
  if (folder) w.append(el(`<p><a href="${REPO}/tree/main/learn/projects/${folder}" target="_blank" rel="noopener">Open the files on GitHub</a></p>`)); document.title = `${title} | Zero to Shipped`;
}
const projects = () => { main.innerHTML = `<div class="wrap page"><h1>Five projects, one product</h1><p class="lead">Each is the next version of the same thing: a tool that tells people who they're about to lose by forgetting to follow up. By the fifth, strangers pay for it.</p>${course.projects.map(p => `<a class="pj" href="#/project/${p.n}"><h2>${p.n}. ${esc(p.title)}</h2><p>${esc(p.line)}</p></a>`).join('')}<a class="pj" href="#/side-quests"><h2>Side quests</h2><p>Smaller jobs on your bike app.</p></a></div>`; };
async function tips(n) {
  const t = await get('tips.json'); main.innerHTML = `<div class="wrap page"><h1>Boris's twelve habits, for a beginner</h1><p class="lead">Boris Cherny created Claude Code. His advice is for people who can already judge code, so here is what each habit means and when to pick it up.</p>${t.map(x => `<section class="tip" id="tip-${x.n}"><b>${x.n}</b><div><h2>${esc(x.title)}</h2><p>${esc(x.plain)}</p><p><strong>When:</strong> ${esc(x.when)}.</p><p><strong>Try:</strong> ${esc(x.try)}</p><p><a href="#/lesson/${x.lesson}">Lesson ${num(x.lesson)}</a></p></div></section>`).join('')}</div>`;
  if (n) $('#tip-' + Number(n))?.scrollIntoView();
}
async function words() {
  const g = await get('glossary.json'); main.innerHTML = '<div class="wrap page"><h1>Words</h1><p class="lead">Every piece of jargon in the course, in plain English.</p><input class="find" id="find" type="search" aria-label="Search the words" placeholder="Search" autocomplete="off"><div id="words" style="margin-top:20px"></div></div>';
  const draw = () => { const q = $('#find').value.trim().toLowerCase(), hit = g.filter(([w, m]) => !q || w.toLowerCase().includes(q) || m.toLowerCase().includes(q)).sort((a, b) => b[0].toLowerCase().startsWith(q) - a[0].toLowerCase().startsWith(q)); $('#words').innerHTML = hit.length ? hit.map(([w, m, l]) => `<div class="word"><h2>${esc(w)}</h2><p>${esc(m)} <a href="#/lesson/${l}">Lesson ${num(l)}</a></p></div>`).join('') : '<p>Not in the list. Ask Claude: "What does this mean, and where would I see it in my own repository?"</p>'; };
  $('#find').oninput = draw; draw();
}
function scratch() {
  main.innerHTML = '<div class="wrap page"><h1>Scratchpad</h1><p class="lead">Type any JavaScript and run it. Use console.log to print. On a keyboard, Ctrl or Cmd with Enter runs it.</p></div>';
  const d = el(`<section class="box ex">${AREA('Scratchpad code')}<div class="bar"><button class="run">Run</button></div><div class="out" aria-live="polite"></div></section>`); $('.page').append(d);
  const ed = editor(d, S.code.scratch ?? 'const miles = [12, 8, 31];\nconst total = miles.reduce((sum, m) => sum + m, 0);\nconsole.log(total);', v => { S.code.scratch = v; save(); });
  $('.run', d).onclick = async () => { const r = await runJS(ed.t.value, []), out = $('.out', d); out.replaceChildren(); if (r.logs.length || !r.error) { const l = el('<div class="log" tabindex="0"></div>'); l.textContent = r.logs.join('\n') || 'It ran, and printed nothing.'; out.append(l); } if (r.error) out.append(el(`<div class="say bad"><p>${r.line ? `<strong>Line ${r.line}:</strong> ` : ''}<code>${esc(r.error)}</code></p>${r.plain ? `<p>${inline(r.plain)}</p>` : ''}</div>`)); };
}
function progress() {
  const done = order().filter(id => S.done[id]).length, exs = Object.keys(S.pass).length;
  main.innerHTML = `<div class="wrap page"><h1>Your progress</h1><p class="lead">${done} of ${order().length} lessons, and ${exs} ${exs === 1 ? 'exercise' : 'exercises'} solved.</p>${course.parts.map(p => { const n = p.lessons.filter(id => S.done[id]).length; return `<div class="meter"><span>${p.n}. ${esc(p.title)}</span><i style="--w:${n / p.lessons.length * 100}%"></i><span>${n}/${p.lessons.length}</span></div>`; }).join('')}
    <h2>Tell Claude where you are</h2><p>Paste this after <code>/lesson</code> so your tutor knows what you've done.</p><div class="row"><button class="run" id="tell">Copy summary</button></div>
    <h2>Move to another device</h2><p>Progress is saved in this browser only. Copy it here, open the course on the other device, and paste it there. Loading replaces what that device has.</p><div class="row"><button class="run" id="out">Copy progress</button></div><textarea class="ta" id="in" aria-label="Paste progress here" placeholder="Paste progress here" spellcheck="false"></textarea><div class="row"><button class="pill" id="load">Load it</button></div></div>`;
  $('#tell').onclick = () => { const d = order().filter(id => S.done[id]), l = d[d.length - 1], n = nextUp(); copy(`Course progress on ${today()}: finished ${d.length ? d.map(num).join(', ') : 'nothing yet'}. ${l ? `Latest: ${num(l)} ${titles[l].title}. ` : ''}Next: ${n ? `${num(n)} ${titles[n].title}` : 'all lessons done'}. Exercises solved: ${Object.keys(S.pass).join(', ') || 'none'}. Predictions I needed the answer for, in lessons: ${[...new Set(Object.entries(S.quiz).filter(([, v]) => v === 2).map(([k]) => num(k.split(':')[0])))].join(', ') || 'none'}.`); };
  $('#out').onclick = () => copy(JSON.stringify(S), 'Progress copied');
  $('#load').onclick = () => { let x; try { x = clean(JSON.parse($('#in').value)); } catch { x = null; } if (!x) return toast('That isn\'t a progress code. Copy the whole thing and try again.'); const was = S; S = x; save(); progress(); toast('Loaded'); const u = el('<p class="say">This replaced what was here. <button class="lk">Undo</button></p>'); $('button', u).onclick = () => { S = was; save(); progress(); }; $('.page h1').after(u); };
}
const git = () => { main.innerHTML = '<div class="wrap page"><h1>Git playground</h1><p class="lead">Branch, break and merge as much as you like. The orange commit is the one visitors see.</p></div>'; $('.page').append(playground()); };

/* ---------- routes ---------- */
const NAV = [['', 'Course'], ['projects', 'Projects'], ['tips', 'Boris\'s habits'], ['git', 'Git playground'], ['scratch', 'Scratchpad'], ['words', 'Words'], ['progress', 'Progress']];
async function route() {
  const [, a = '', b] = location.hash.split('/'); document.title = 'Zero to Shipped';
  const tab = { lesson: '', part: '', project: 'projects', 'side-quests': 'projects' }[a] ?? a; $('#nav').innerHTML = NAV.map(([k, l]) => `<a href="#/${k}"${k === tab ? ' aria-current="page"' : ''}>${esc(l)}</a>`).join('');
  const cur = $('#nav [aria-current]'); if (cur) $('#nav').scrollLeft = cur.offsetLeft - 60;
  scrollTo(0, 0);
  try {
    if (a === 'lesson' && partOf(b)) await lesson(b);
    else if (a === 'project' && course.projects[b - 1]) { const p = course.projects[b - 1]; await doc(`projects/${p.dir}/README.md`, 'project-' + p.n, p.dir); }
    else if (a === 'side-quests') await doc('projects/side-quests.md', 'side');
    else await ({ projects, tips: () => tips(b), git, scratch, words, progress }[a] || (() => home(a === 'part' ? Number(b) : 0)))();
  } catch (e) { console.error(e); main.innerHTML = '<div class="wrap page"><h1>That page didn\'t load</h1><p>Check your connection, then try again.</p><button class="run">Try again</button></div>'; $('.run').onclick = boot; }
}
async function boot() {
  try { [course, titles] = await Promise.all([get('course.json'), get('titles.json')]); }
  catch (e) { console.error(e); main.innerHTML = '<div class="wrap page"><h1>The course didn\'t load</h1><p>Check your connection and reload. If you opened the file directly, run <code>node learn/tools/serve.js</code> and use the address it prints.</p></div>'; return; }
  await route();
}
// Until the course has loaded there's nothing to show. boot() goes to the right page when it has.
addEventListener('hashchange', async () => { if (!course) return; await route(); if (!/^#\/(part|tips)\//.test(location.hash)) main.focus({ preventScroll: true }); });
boot();
