// Runs a learner's code and checks it against an exercise's tests.
// The code runs in a Web Worker (or a sandboxed frame for HTML), so an endless loop or a mistake can't break the page.

// Same rules in the browser and in Node's self-test, so this is kept as plain source text.
const CHECKER = String.raw`
const __show = (v, d = 0) => {
  if (typeof v === 'string') return d ? JSON.stringify(v) : JSON.stringify(v);
  if (typeof v === 'number' && Object.is(v, -0)) return '0';
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return 'a function';
  if (v instanceof Error) return v.name + ': ' + v.message;
  if (Array.isArray(v)) return d > 3 ? '[…]' : '[' + v.map(x => __show(x, d + 1)).join(', ') + ']';
  if (v && typeof v === 'object') {
    if (typeof v.then === 'function') return 'a Promise (did you forget await?)';
    if (d > 3) return '{…}';
    return '{ ' + Object.entries(v).map(([k, x]) => k + ': ' + __show(x, d + 1)).join(', ') + ' }';
  }
  return String(v);
};
const __same = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return a === b || (a !== a && b !== b) || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = Object.keys(a), y = Object.keys(b);
  return x.length === y.length && y.every(k => Object.prototype.hasOwnProperty.call(a, k) && __same(a[k], b[k]));
};
const __check = async list => {
  const out = [];
  for (const [f, g] of list) {
    try { const got = await f(), want = await g(); out.push({ ok: __same(got, want), got: __show(got), want: __show(want) }); }
    catch (e) { out.push({ ok: false, error: e && e.name ? e.name + ': ' + e.message : String(e) }); }
  }
  return out;
};`;

const oneLine = s => s.replace(/\n/g, ' ');
const list = tests => '[' + tests.map(t => `[async () => (${t.run}), async () => (${t.want})]`).join(',\n') + ']';

// The learner's code starts on line 1, so line numbers in error messages match the editor.
export function script(code, tests) {
  return `"use strict"; const console = { log: (...a) => __log(a.map(v => typeof v === 'string' ? v : __show(v)).join(' ')) }; console.info = console.warn = console.error = console.log;`
    + oneLine(CHECKER) + ' ' + code + `\n;__check(${list(tests)}).then(__done);`;
}

const PLAIN = [
  [/(\S+) is not defined/, (m) => `JavaScript doesn't know the name \`${m[1]}\`. Check the spelling, and check that it was created before this line.`],
  [/Can't find variable: (\S+)/, (m) => `JavaScript doesn't know the name \`${m[1]}\`. Check the spelling, and check that it was created before this line.`],
  [/Assignment to constant|assign to (read only|readonly)/i, () => 'This name was made with `const`, so it can\'t be changed later. Use `let` if it has to change.'],
  [/already been declared|redeclare|Cannot declare/i, () => 'The same name is created twice. Drop the second `const` or `let`, or pick another name.'],
  [/Cannot read propert.*(undefined|null)|(undefined|null) is not an object/i, () => 'You asked for something inside a value that isn\'t there. Print the value just before the dot to see what it really is.'],
  [/is not a function/, () => 'You put `()` after something that isn\'t a function. Often it\'s a typo in the name.'],
  [/is not iterable/, () => 'A loop or `...` needs a list, and this value isn\'t one.'],
  [/Unexpected end of|Unexpected EOF|missing \) |end of script/i, () => 'The code ended too early. Usually a `{`, `(` or `[` was never closed.'],
  [/Unexpected token|Unexpected identifier|Unexpected (string|number|keyword)|Parse error|Expected/i, () => 'JavaScript couldn\'t read this. Look for a missing comma, quote or bracket at this spot or just before it.'],
  [/Invalid or unexpected token|Invalid character|Unterminated|unescaped/i, () => 'Often a quote that was opened and never closed.'],
];
export const plain = msg => { for (const [re, f] of PLAIN) { const m = re.exec(msg); if (m) return f(m); } return ''; };

// iPhone keyboards swap in curly quotes and long dashes, which aren't valid code.
export const tidy = s => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2014/g, '--').replace(/\u2026/g, '...').replace(/\u00A0/g, ' ');

const TIMEOUT = 4000;

export function runJS(code, tests) {
  return new Promise(ok => {
    const logs = [];
    let left = 200;
    const src = `const __log = s => postMessage({ log: s }), __done = r => postMessage({ results: r });` + script(code, tests);
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    const end = r => { clearTimeout(t); w.terminate(); URL.revokeObjectURL(url); ok({ logs, ...r }); };
    const t = setTimeout(() => end({ error: 'It never finished. A loop is probably running forever: check that its condition eventually becomes false.' }), TIMEOUT);
    w.onmessage = e => { if ('log' in e.data) { if (left-- > 0) logs.push(e.data.log); } else end({ results: e.data.results }); };
    w.onerror = e => {
      e.preventDefault();
      let msg = (e.message || '').replace(/^Uncaught /, '');
      if (!msg) { try { new Function(code); } catch (x) { msg = `${x.name}: ${x.message}`; } }
      const lines = code.split('\n').length, past = e.lineno > lines;
      end({ error: msg || 'The code could not run.', line: past ? 0 : e.lineno || 0, plain: past ? 'The code ended too early. Usually a `{`, `(` or `[` was never closed.' : plain(msg) });
    };
  });
}

export const page = html => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{font:16px/1.5 system-ui,sans-serif;margin:14px;color:#111;background:#fff}</style>` + html;

export function runHTML(html, tests) {
  return new Promise(ok => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-forms');
    f.style.cssText = 'position:fixed;left:-9999px;top:0;width:390px;height:700px;border:0';
    const key = Math.random().toString(36).slice(2);
    const errs = [];
    const end = r => { clearTimeout(t); removeEventListener('message', hear); f.remove(); ok({ logs: [], ...r }); };
    const t = setTimeout(() => end({ error: 'The page never finished loading. A loop may be running forever.' }), TIMEOUT);
    const hear = e => {
      if (e.source !== f.contentWindow || !e.data || e.data.key !== key) return;
      if (e.data.reload) end({ error: 'Submitting the form reloads the page.', plain: 'That is what forms do unless you stop them. Call `event.preventDefault()` first in your submit listener.' });
      else if (e.data.err) errs.push(e.data.err);
      else end({ results: e.data.results, error: errs[0], plain: errs[0] ? plain(errs[0]) : '' });
    };
    addEventListener('message', hear);
    const send = `parent.postMessage({ key: '${key}',`;
    f.srcdoc = `<script>onerror = m => { ${send} err: String(m).replace(/^Uncaught /, '') }, '*'); }; addEventListener('submit', e => { if (!e.defaultPrevented) { e.preventDefault(); ${send} reload: 1 }, '*'); } });<\/script>` + page(html)
      + `<script>{ ${CHECKER}\n const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], css = (s, p) => getComputedStyle($(s))[p];\n addEventListener('load', () => __check(${list(tests)}).then(r => ${send} results: r }, '*'))); }<\/script>`;
    document.body.append(f);
  });
}
