// Uses the course the way a learner would, in a real browser, and fails on any error.
// Needs Playwright, which Claude Code cloud sessions already have.   node learn/tools/browser-check.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLesson } from '../lib/parse.js';

const need = createRequire(import.meta.url);
let pw; try { pw = need('playwright'); } catch { pw = need(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); }
const here = p => fileURLToPath(new URL('../' + p, import.meta.url));
const shots = process.argv[2] || mkdtempSync(join(tmpdir(), 'learn-shots-')); mkdirSync(shots, { recursive: true });
const port = 4100 + Math.floor(Math.random() * 800), base = `http://localhost:${port}/learn/`;
const server = spawn(process.execPath, [here('tools/serve.js')], { env: { ...process.env, PORT: String(port) } });
await new Promise(r => server.stdout.once('data', r));

const course = JSON.parse(readFileSync(here('course.json'))), ids = course.parts.flatMap(p => p.lessons), bad = [];
const browser = await pw.chromium.launch();
const open = async (opts, name) => {
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  page.on('pageerror', e => bad.push(`${name} ${page.url()}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND|404|about:srcdoc/.test(m.text() + m.location().url)) bad.push(`${name} ${page.url()}: ${m.text()}`); });
  await page.goto(base); return page;
};
const visit = async (page, hash) => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForSelector(hash.includes('lesson') ? '.end' : '.hero, .page'); await page.waitForTimeout(60); };
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const pages = ['#/', '#/projects', '#/tips', '#/git', '#/scratch', '#/words', '#/progress', '#/side-quests', ...course.projects.map(p => '#/project/' + p.n), ...ids.map(i => '#/lesson/' + i)];

// 1. every page, at two sizes and in both themes: no errors, no sideways scrolling, no dead links, no tiny buttons
const look = async (opts, name) => {
  const page = await open(opts, name);
  for (const h of pages) {
    await visit(page, h);
    const over = await wide(page); if (over > 0) bad.push(`${name} ${h}: ${over}px too wide`);
    const dead = await page.$$eval('main a[href^="#/"]', (as, ok) => as.map(a => a.getAttribute('href')).filter(x => !ok.includes(x) && !/^#\/(part|tips)\/\d+$/.test(x)), pages); if (dead.length) bad.push(`${h}: dead links ${dead}`);
    if (/lesson\/(1-3|2-3|3-4|4-6)$|^#\/$|git|progress|tips|project\/1/.test(h)) await page.screenshot({ path: join(shots, `${name}-${h.replace(/\W+/g, '_')}.png`), fullPage: !/tips/.test(h) });
  }
  await page.context().close();
};
// 2. solve every exercise in the real editor
const solve = async mine => {
  const page = await open({ viewport: { width: 1100, height: 900 } }, 'solve');
  for (const id of mine) {
    const { blocks } = parseLesson(readFileSync(here(`lessons/${id}.md`), 'utf8')), ex = blocks.filter(b => b.kind === 'exercise'); if (!ex.length) continue;
    await visit(page, '#/lesson/' + id);
    for (const b of ex) {
      const box = page.locator('#ex-' + b.id);
      await box.locator('.run').click(); await box.locator('.out li, .out .say').first().waitFor();
      if (await box.locator('.say.good').count()) bad.push(`${id} ${b.id}: the starter passes`);
      await box.locator('textarea').fill(b.solution); await box.locator('.run').click();
      try { await box.locator('.say.good').waitFor({ timeout: 7000 }); } catch { bad.push(`${id} ${b.id}: the solution fails. ${await box.locator('.out').innerText()}`); }
    }
  }
  await page.context().close();
};
// 3. things that go wrong, and the Git missions
const awkward = async () => {
  const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, 'awkward');
  const expect = (ok, what) => { if (!ok) bad.push('awkward: ' + what); };
  await page.route('**/course.json', async r => { await new Promise(ok => setTimeout(ok, 600)); await r.continue(); });
  await page.reload({ waitUntil: 'commit' }); await page.waitForLoadState('load'); await page.evaluate(() => { location.hash = '#/progress'; }); await page.waitForTimeout(900);
  expect(await page.locator('main h1').innerText() === 'Your progress', 'tapping a link before the course has loaded'); await page.unroute('**/course.json');

  await visit(page, '#/scratch');
  const box = page.locator('.ex'), out = box.locator('.out'), run = async code => { await box.locator('textarea').fill(code); await box.locator('.run').click(); await page.waitForFunction(() => document.querySelector('.out').textContent && !window.__w, null, { timeout: 9000 }); await page.waitForTimeout(150); return out.innerText(); };
  expect(/Line 2/.test(await run('const a = 1;\nconsole.log(b);')), 'error line number: ' + await out.innerText());
  expect(/never closed|ended too early/.test(await run('function f() {\n  return 1;')), 'unclosed bracket: ' + await out.innerText());
  expect(/hi/.test(await run('console.log(\u201Chi\u201D)')), 'curly quotes');
  await box.locator('textarea').fill('while (true) {}'); await box.locator('.run').click(); await page.waitForTimeout(4600); expect(/never finished/.test(await out.innerText()), 'endless loop');
  await visit(page, '#/lesson/3-3'); const form = page.locator('#ex-add-person'); await form.locator('textarea').fill('<form><input name="person"><button>Add</button></form><ul></ul><script>const form=document.querySelector("form")<\/script>'); await form.locator('.run').click(); await form.locator('.say.bad').waitFor(); expect(/preventDefault/.test(await form.locator('.out').innerText()), 'a form that reloads: ' + await form.locator('.out').innerText());

  await visit(page, '#/lesson/1-3'); const sim = page.locator('.sim'), type = async c => { await sim.locator('input').fill(c); await sim.locator('form button').click(); }, chip = t => sim.locator('.chips button', { hasText: t }).click();
  await type('git switch -c new-headline'); await chip('Change the headline'); await chip('git add'); await chip('git commit'); await chip('git push'); await chip('Open pull request');
  const before = await sim.locator('.live b').innerText(); await chip('Merge pull request'); expect(before !== await sim.locator('.live b').innerText(), 'merging changes the live site');
  await sim.screenshot({ path: join(shots, 'sim-merged.png') });
  await type('git switch main'); await chip('git pull'); expect(await sim.locator('.steps .on').count() === 7, 'mission pr finished');
  await visit(page, '#/lesson/4-2'); await chip('Merge pull request'); await type('git pull origin main'); await sim.screenshot({ path: join(shots, 'sim-conflict.png') }); await sim.locator('.confl textarea').fill('Rides near you, every day'); await chip('git add'); await chip('git commit'); await chip('git push'); await chip('Merge pull request'); expect(await sim.locator('.steps .on').count() === 5, 'mission conflict finished');

  await visit(page, '#/lesson/1-1'); await page.locator('.end .go').click(); await page.waitForURL(/1-2$/); await page.reload(); await page.waitForSelector('.end'); await visit(page, '#/'); expect(await page.locator('.les .on').count() === 1, 'progress survives a reload');
  const saved = await page.evaluate(() => localStorage.getItem('zero-to-shipped'));
  await page.evaluate(() => localStorage.setItem('zero-to-shipped', '{broken')); await page.reload(); await page.waitForSelector('.hero'); await visit(page, '#/progress');
  await page.locator('#in').fill('nonsense'); await page.locator('#load').click(); expect(/isn't a progress code/.test(await page.locator('#toast').innerText()), 'bad progress code'); await page.locator('#in').fill(saved); await page.locator('#load').click(); expect(/1 of/.test(await page.locator('.lead').innerText()), 'progress can be moved');
  await page.context().close();
};
const third = k => ids.filter((_, i) => i % 3 === k);
await Promise.all([look({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1 }, 'phone'), look({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark' }, 'laptop-dark'), solve(third(0)), solve(third(1)), solve(third(2)), awkward()].map(p => p.catch(e => bad.push(String(e.stack).slice(0, 600)))));
await browser.close(); server.kill();
console.log(bad.length ? 'Problems:\n' + [...new Set(bad)].join('\n') : 'All good.'); console.log('Screenshots: ' + shots); process.exit(bad.length ? 1 : 0);
