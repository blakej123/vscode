// Runs your queries and compares the rows with the expected ones.
process.removeAllListeners('warning');            // node:sqlite is marked experimental in some versions
import { existsSync, readFileSync } from 'node:fs';
const { openDb } = await import('./data.js');

const want = {
  1: [['Bay Dental', 'Rye'], ['Hill Street Flats', 'Harrison'], ['North Gym', 'Harrison'], ['Oak Cafe', 'Rye'], ["Rosa's Bakery", 'Mamaroneck']],
  2: [['Stairwells', 240000], ['Carpets', 45000]],
  3: [['lost', 2, 78000], ['sent', 3, 315000], ['won', 3, 217000]],
  4: [['Bay Dental', 'Weekly clean', 120000], ["Rosa's Bakery", 'Floors', 52000], ["Rosa's Bakery", 'Ovens', 45000]],
  5: [['Bay Dental', 2], ['Hill Street Flats', 2], ['Oak Cafe', 2], ["Rosa's Bakery", 2]],
  6: [['Bay Dental', 120000], ["Rosa's Bakery", 97000], ['Hill Street Flats', 0], ['North Gym', 0], ['Oak Cafe', 0]],
  7: [[60]],
  8: [['Hill Street Flats', 'Stairwells', 240000], ['Oak Cafe', 'Kitchen deep clean', 30000]],
};
const dir = process.env.SQL_DIR ? new URL(process.env.SQL_DIR, `file://${process.cwd()}/`) : new URL('./', import.meta.url);
const only = process.argv[2], line = r => '    ' + r.map(v => v === null ? 'NULL' : v).join(' | ');
let right = 0, asked = 0;
for (const n of only ? [only] : Object.keys(want)) {
  if (!want[n]) { console.log(`There is no question ${n}.`); process.exit(1); }
  asked++;
  const file = new URL(`${n}.sql`, dir), sql = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (!sql.replace(/--.*$/gm, '').trim()) { console.log(`${n}. Not started`); continue; }
  try {
    const rows = openDb().prepare(sql).all().map(r => Object.values(r));
    const ok = JSON.stringify(rows) === JSON.stringify(want[n]);
    right += ok;
    console.log(`${n}. ${ok ? 'Correct' : 'Not yet'}`);
    if (!ok || only) console.log(['  Your rows:', ...(rows.length ? rows.map(line) : ['    (none)']), '  Expected:', ...want[n].map(line)].join('\n'));
  } catch (e) { console.log(`${n}. SQLite says: ${e.message}`); }
}
console.log(`\n${right} of ${asked} correct`);
process.exit(right === asked ? 0 : 1);
