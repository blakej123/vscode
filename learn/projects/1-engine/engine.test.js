// The number at the start of each test matches the step in engine.js.
import test from 'node:test';
import assert from 'node:assert/strict';

const E = await import(process.env.ENGINE || './engine.js');
const person = (more = {}) => ({ name: 'Dana Lee', stage: 'active', added: '2026-01-05', every: 21, value: 0, touches: [], ...more });

test('1. daysBetween counts forwards and backwards', () => {
  assert.equal(E.daysBetween('2026-01-05', '2026-01-08'), 3);
  assert.equal(E.daysBetween('2026-01-08', '2026-01-05'), -3);
  assert.equal(E.daysBetween('2026-01-05', '2026-01-05'), 0);
});
test('1. daysBetween crosses months, leap days and clock changes', () => {
  assert.equal(E.daysBetween('2026-01-31', '2026-02-01'), 1);
  assert.equal(E.daysBetween('2028-02-28', '2028-03-01'), 2);
  assert.equal(E.daysBetween('2026-03-07', '2026-03-09'), 2);
});

test('2. addDays', () => {
  assert.equal(E.addDays('2026-01-05', 21), '2026-01-26');
  assert.equal(E.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(E.addDays('2026-01-05', 0), '2026-01-05');
  assert.equal(E.addDays('2026-03-01', -1), '2026-02-28');
});

test('3. lastTouch finds the latest, in any order', () => {
  assert.equal(E.lastTouch(person({ touches: ['2026-02-02', '2026-01-09'] })), '2026-02-02');
  assert.equal(E.lastTouch(person({ touches: ['2026-01-09', '2026-02-02', '2026-01-30'] })), '2026-02-02');
  assert.equal(E.lastTouch(person()), null);
});
test('3. lastTouch leaves the list as it was', () => {
  const touches = ['2026-02-02', '2026-01-09'];
  E.lastTouch(person({ touches }));
  assert.deepEqual(touches, ['2026-02-02', '2026-01-09']);
});

test('4. nextDue', () => {
  assert.equal(E.nextDue(person({ touches: ['2026-01-10'] })), '2026-01-31');
  assert.equal(E.nextDue(person()), '2026-01-05', 'never contacted: due the day they were added');
  assert.equal(E.nextDue(person({ stage: 'closed', touches: ['2026-01-10'] })), null);
});

test('5. status, including the exact edges', () => {
  const p = person({ every: 10, touches: ['2026-01-10'] });     // due on the 20th
  assert.equal(E.status(p, '2026-01-21'), 'late');
  assert.equal(E.status(p, '2026-01-20'), 'today');
  assert.equal(E.status(p, '2026-01-19'), 'soon');
  assert.equal(E.status(p, '2026-01-17'), 'soon');
  assert.equal(E.status(p, '2026-01-16'), 'later');
  assert.equal(E.status({ ...p, stage: 'closed' }, '2026-03-01'), 'closed');
});

const crowd = [
  person({ name: 'Later', every: 30, touches: ['2026-01-19'] }),
  person({ name: 'Due today', every: 10, touches: ['2026-01-10'] }),
  person({ name: 'Zed', every: 10, value: 50, touches: ['2026-01-05'] }),
  person({ name: 'Amy', every: 10, value: 50, touches: ['2026-01-05'] }),
  person({ name: 'Big', every: 10, value: 900, touches: ['2026-01-05'] }),
  person({ name: 'Oldest', every: 5, value: 1, touches: ['2026-01-02'] }),
  person({ name: 'Done', stage: 'closed', value: 5000, touches: ['2025-01-01'] }),
  person({ name: 'Soon', every: 10, touches: ['2026-01-12'] }),
];
test('6. todayList: who, and in what order', () => {
  assert.deepEqual(E.todayList(crowd, '2026-01-20').map(p => p.name), ['Oldest', 'Big', 'Amy', 'Zed', 'Due today']);
  assert.deepEqual(E.todayList([], '2026-01-20'), []);
});
test('6. todayList leaves the original order alone', () => {
  const before = crowd.map(p => p.name);
  E.todayList(crowd, '2026-01-20');
  assert.deepEqual(crowd.map(p => p.name), before);
});

test('7. summary', () => {
  assert.deepEqual(E.summary(crowd, '2026-01-20'), { late: 4, today: 1, soon: 1, later: 1, closed: 1, atStake: 1001 });
  assert.deepEqual(E.summary([], '2026-01-20'), { late: 0, today: 0, soon: 0, later: 0, closed: 0, atStake: 0 });
});

test('8. nudge', () => {
  const p = person({ touches: ['2026-01-10'] });                 // due on the 31st
  assert.equal(E.nudge(p, '2026-02-04'), 'Dana Lee: 4 days late, last contact 25 days ago');
  assert.equal(E.nudge(p, '2026-02-01'), 'Dana Lee: 1 day late, last contact 22 days ago');
  assert.equal(E.nudge(p, '2026-01-31'), 'Dana Lee: due today, last contact 21 days ago');
  assert.equal(E.nudge(p, '2026-01-30'), 'Dana Lee: due in 1 day, last contact 20 days ago');
  assert.equal(E.nudge(p, '2026-01-26'), 'Dana Lee: due in 5 days, last contact 16 days ago');
  assert.equal(E.nudge(p, '2026-01-11'), 'Dana Lee: due in 20 days, last contact 1 day ago');
  assert.equal(E.nudge(person(), '2026-01-05'), 'Dana Lee: due today, never contacted');
  assert.equal(E.nudge({ ...p, stage: 'closed' }, '2026-02-04'), 'Dana Lee: closed');
});

test('9. fromCSV: good rows', () => {
  const r = E.fromCSV('name,every,value,last\nDana Lee,14,1200,2026-02-02\nSam Ortiz,,,\n', '2026-02-10');
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.people, [
    { name: 'Dana Lee', stage: 'active', added: '2026-02-10', every: 14, value: 1200, touches: ['2026-02-02'] },
    { name: 'Sam Ortiz', stage: 'active', added: '2026-02-10', every: 21, value: 0, touches: [] },
  ]);
});
test('9. fromCSV: Excel line endings, stray spaces and blank lines', () => {
  const r = E.fromCSV('name,every,value,last\r\n  Dana Lee , 14 ,0, 2026-02-02 \r\n\r\nSam,7,5,\r\n', '2026-02-10');
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.people.map(p => [p.name, p.every, p.touches.length]), [['Dana Lee', 14, 1], ['Sam', 7, 0]]);
});
test('9. fromCSV: bad rows are reported, not fatal', () => {
  const r = E.fromCSV('name,every,value,last\n,7,0,\nA,0,0,\nB,1.5,0,\nC,7,-1,\nD,7,lots,\nE,7,0,Feb 2\nF,7,0,2026-02-30\nGood,7,0,', '2026-02-10');
  assert.deepEqual(r.people.map(p => p.name), ['Good']);
  assert.deepEqual(r.problems, [
    { line: 2, why: 'no name' },
    { line: 3, why: 'every must be a whole number above 0' },
    { line: 4, why: 'every must be a whole number above 0' },
    { line: 5, why: 'value must be a number of 0 or more' },
    { line: 6, why: 'value must be a number of 0 or more' },
    { line: 7, why: 'last must look like 2026-01-05' },
    { line: 8, why: 'last must look like 2026-01-05' },
  ]);
});
