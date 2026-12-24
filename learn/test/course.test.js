// Checks the course itself: every exercise can be solved, every quote is real, every link goes somewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseLesson, markdown, inline } from '../lib/parse.js';
import { script, tidy } from '../lib/runner.js';
import { createSim, MISSIONS, openPR, mergePR, edit, liveText } from '../lib/gitsim.js';
import { titles } from '../tools/titles.js';

const here = p => fileURLToPath(new URL('../' + p, import.meta.url)), text = p => readFileSync(here(p), 'utf8');
const course = JSON.parse(text('course.json')), ids = course.parts.flatMap(p => p.lessons);
const lessons = ids.map(id => ({ id, ...parseLesson(text(`lessons/${id}.md`)) }));
const all = kind => lessons.flatMap(l => l.blocks.filter(b => b.kind === kind).map(b => ({ ...b, lesson: l.id })));

const run = (code, tests) => new Promise((ok, no) => {
  const logs = []; setTimeout(() => no(new Error('never finished')), 3000).unref();
  try { vm.runInNewContext(script(code, tests), { __log: s => logs.push(s), __done: results => ok({ results, logs }), setTimeout }, { timeout: 2000 }); } catch (e) { ok({ results: [{ ok: false, error: String(e) }], logs, threw: e }); }
});

test('the course lists every lesson file once, and titles.json is current', () => {
  assert.deepEqual([...ids].sort(), readdirSync(here('lessons')).map(f => f.replace('.md', '')).sort());
  assert.equal(text('titles.json'), titles(), 'run: node learn/tools/titles.js');
  for (const l of lessons) for (const k of ['title', 'sum', 'where', 'mins']) assert.ok(l.meta[k], `${l.id} needs ${k}`);
});
test('ids are unique, because progress is saved under them', () => {
  for (const kind of ['exercise', 'todo']) { const x = all(kind).map(b => b.id); assert.equal(new Set(x).size, x.length, kind); assert.ok(x.every(Boolean)); }
});
for (const b of all('exercise').filter(b => b.mode === 'js')) test(`exercise ${b.lesson} ${b.id}: the solution passes and the starter doesn't`, async () => {
  assert.ok(b.tests.length && b.solution && b.starter && b.task);
  const s = await run(b.solution, b.tests);
  assert.deepEqual(Array.from(s.results, (r, i) => r.ok ? 'ok' : `${b.tests[i]?.run}: ${JSON.stringify(r)}`), b.tests.map(() => 'ok'));
  assert.ok((await run(b.starter, b.tests)).results.some(r => !r.ok), 'the starter already passes');
});
test('predictions match what the code really prints', async () => {
  for (const b of all('predict')) {
    const code = b.code.replace(/: number = "3" as any/, ' = "3"');            // the one TypeScript example
    const { logs, threw } = await run(code, [{ run: 'new Promise(r => setTimeout(r, 40))', want: 'undefined' }]);
    assert.ok(!threw, `${b.lesson}: ${threw}`);
    assert.equal(logs.join(' ').replace(/\s/g, ''), b.answer.replace(/\s/g, ''), b.lesson);
  }
});
test('quizzes have one right answer and a reason', () => {
  for (const b of all('quiz')) for (const q of b.items) assert.ok(q.answer >= 0 && q.options.length > 1 && q.why, `${b.lesson}: ${q.q}`);
});

const PIN = /PIN = '([a-f0-9]{40})'/.exec(text('app.js'))[1];
const old = file => { try { return execFileSync('git', ['show', `${PIN}:${file}`], { cwd: here('..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
test('quoted code is really in the bike app, at that line', t => {
  if (old('long-way-home/app.js') === null) return t.skip('this copy of the repository doesn\'t have the full history');
  const flat = s => s.replace(/\s+/g, '');
  for (const b of all('xray').filter(b => b.file)) {
    const src = flat(old(b.file).split('\n').slice(b.line - 1).join('\n')), want = flat(b.rows.map(r => r.code).join(''));
    const at = src.indexOf(want); assert.ok(at >= 0 && at < 40, `${b.lesson} ${b.file}:${b.line}\n${want}`);
  }
});
test('links inside the course go somewhere', () => {
  const g = JSON.parse(text('glossary.json')), tips = JSON.parse(text('tips.json'));
  for (const [w, m, l] of g) assert.ok(m && ids.includes(l), w);
  assert.deepEqual(g.map(x => x[0]), g.map(x => x[0]).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })), 'glossary order');
  assert.equal(tips.length, 12); for (const t of tips) assert.ok(ids.includes(t.lesson), t.title);
  for (const l of lessons) {
    for (const n of (l.meta.tips || '').split(',').filter(Boolean)) assert.ok(tips[n - 1], l.id);
    for (const m of text(`lessons/${l.id}.md`).matchAll(/lessons? (\d+\.\d+)/g)) assert.ok(ids.includes(m[1].replace('.', '-')), `${l.id} mentions ${m[0]}`);
  }
  for (const p of course.projects) assert.ok(existsSync(here(`projects/${p.dir}/README.md`)), p.dir);
});
test('files the lessons send you to exist', () => {
  const words = [...lessons.map(l => text(`lessons/${l.id}.md`)), ...course.projects.map(p => text(`projects/${p.dir}/README.md`))].join('\n');
  for (const m of new Set([...words.matchAll(/(?<![\w/.-])(learn\/[\w./-]+\w\/?)/g)].map(m => m[1]))) assert.ok(existsSync(here('../' + m)), m);
});

test('markdown is escaped, and curly quotes are straightened', () => {
  assert.equal(inline('<img src=x> `a<b`'), '&lt;img src=x&gt; <code>a&lt;b</code>');
  assert.ok(!inline('[x](javascript:alert(1))').includes('<a'));
  assert.ok(markdown('| a |\n|---|\n| `x \\|\\| y` |').includes('x || y'));
  assert.equal(tidy('\u201Chi\u201D \u2018x\u2019'), '"hi" \'x\'');
});

const go = (sim, ...cmds) => cmds.map(c => c === 'edit' ? edit(sim) : c === 'pr' ? openPR(sim) : c === 'merge' ? mergePR(sim, 1) : c.startsWith('text:') ? (sim.s.work = c.slice(5), sim.s.staged = null, { ok: true }) : sim.run(c));
const complete = (sim, m) => MISSIONS[m].steps.map(([t, , ok]) => ok(sim.s) || t);
test('git playground: each mission can be finished', () => {
  const a = createSim(); go(a, 'edit', 'git add .', 'git commit -m "New headline"', 'git log'); a.s.seen.add('log');
  assert.ok(complete(a, 'commit').every(x => x === true));
  const b = createSim(), first = liveText(b.s);
  go(b, 'git switch -c new-headline', 'edit', 'git add .', 'git commit -m "x"', 'git push', 'pr'); assert.equal(liveText(b.s), first, 'the live site must not change before the merge');
  go(b, 'merge'); assert.notEqual(liveText(b.s), first); go(b, 'git switch main', 'git pull');
  assert.deepEqual(complete(b, 'pr').filter(x => x !== true), []);
  const c = createSim(MISSIONS.conflict.setup);
  assert.equal(go(c, 'merge')[0].ok, false); go(c, 'git pull origin main'); assert.match(c.s.work, /<<<<<<</);
  assert.equal(go(c, 'git add .')[0].ok, false, 'markers still there'); go(c, 'text:Both', 'git add .', 'git commit -m "Merge main"', 'git push', 'merge');
  assert.equal(liveText(c.s), 'Both'); assert.deepEqual(complete(c, 'conflict').filter(x => x !== true), []);
});
test('git playground: the usual mistakes get a useful answer', () => {
  const s = createSim(), bad = (c, re) => { const [r] = go(s, c); assert.equal(r.ok, false, c); assert.match(r.text, re); };
  bad('git commit -m "x"', /Nothing to commit/); go(s, 'edit'); bad('git commit -m "x"', /git add/); bad('pr', /You are on main/); bad('git switch nope', /No branch/); bad('ls', /only knows git/); bad('git rebase', /doesn't know/);
});

const node = (args, env = {}) => { const { NODE_TEST_CONTEXT, ...rest } = process.env; return spawnSync(process.execPath, args, { cwd: here('.'), env: { ...rest, ...env }, encoding: 'utf8' }).status; };
test('projects and practice can be solved, and the graders notice wrong work', () => {
  assert.equal(node(['--test', 'projects/1-engine/engine.test.js'], { ENGINE: '../../solutions/1-engine/engine.js' }), 0, 'project 1');
  assert.equal(node(['--test', 'practice/bugs/bugs.test.js'], { BUGS: '../../solutions/bugs' }), 0, 'bugs');
  assert.equal(node(['practice/tests/grade.js'], { TESTS: here('solutions/tests/split.test.js') }), 0, 'impostors');
  assert.equal(node(['practice/sql/check.js'], { SQL_DIR: 'solutions/sql/' }), 0, 'sql');
  assert.equal(node(['--test', 'projects/4-server/acceptance.test.js'], { SERVER: 'solutions/4-server/server.js' }), 0, 'project 4');
});
test('GitHub Pages will serve the lessons as they are', () => assert.ok(existsSync(here('../.nojekyll')), 'without .nojekyll at the top of the repository, GitHub turns .md files into HTML and every lesson is a 404'));
