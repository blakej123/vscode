// Collects every lesson's title and length into titles.json, so the home page needs one small file instead of all of them.
// Run it after adding or renaming a lesson:  node learn/tools/titles.js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parseLesson } from '../lib/parse.js';

const dir = new URL('../lessons/', import.meta.url);
export function titles() {
  const out = {};
  for (const f of readdirSync(dir).filter(f => f.endsWith('.md')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    const { meta } = parseLesson(readFileSync(new URL(f, dir), 'utf8'));
    out[f.slice(0, -3)] = { title: meta.title, mins: Number(meta.mins) };
  }
  return JSON.stringify(out, null, 1) + '\n';
}
if (process.argv[1] && import.meta.url.endsWith('/titles.js') && process.argv[1].endsWith('titles.js')) writeFileSync(new URL('../titles.json', import.meta.url), titles());
