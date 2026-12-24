// Shows today's list for the sample people. Run: node learn/projects/1-engine/run.js 2026-02-02
import { readFileSync } from 'node:fs';
import { summary, todayList, nudge } from './engine.js';

const people = JSON.parse(readFileSync(new URL('./people.json', import.meta.url), 'utf8'));
const today = process.argv[2] || '2026-02-02';
const counts = summary(people, today), list = todayList(people, today);

if (!counts || !list) {
  console.log('Not yet: this needs steps 1 to 8. Run the tests to see where you are.');
} else {
  console.log(`\n${today}: ${counts.late} late, ${counts.today} due today, $${counts.atStake.toLocaleString('en-US')} at stake\n`);
  for (const p of list) console.log('  ' + nudge(p, today));
  console.log();
}
