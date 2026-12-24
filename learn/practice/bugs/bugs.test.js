// These describe what the code should do. The tests are right, and the code is wrong.
process.env.TZ = 'America/New_York';
import test from 'node:test';
import assert from 'node:assert/strict';
const from = process.env.BUGS || '.';
const { withLateFee } = await import(`${from}/1-invoice.js`);
const { totalOf, readRows } = await import(`${from}/2-import.js`);
const { sendAll } = await import(`${from}/3-reminders.js`);
const { renewal } = await import(`${from}/4-month.js`);

test('1. looking at an invoice twice charges one fee', () => {
  const invoice = { id: 1, unpaid: 200 };
  assert.equal(withLateFee(invoice, 40).total, 210);
  assert.equal(withLateFee(invoice, 41).total, 210);
  assert.deepEqual(invoice, { id: 1, unpaid: 200 }, 'the original should not change');
  assert.equal(withLateFee(invoice, 30).total, 200);
});
test('2. prices from a spreadsheet add up', () => {
  assert.equal(totalOf(readRows('job,price\nWindows,120\nGutters,0\nDeck,80\n')), 200);
  assert.equal(totalOf(readRows('job,price\nWindows,120\nGutters,\n')), 120);
});
test('3. the count matches what was sent', async () => {
  const send = person => new Promise(done => setTimeout(() => done(person !== 'bad address'), 5));
  assert.equal(await sendAll(['a', 'b', 'bad address'], send), 'Sent 2');
  assert.equal(await sendAll([], send), 'Sent 0');
});
test('4. a plan renews on the same date a year later', () => {
  assert.equal(renewal('2026-03-01'), '2027-03-01');
  assert.equal(renewal('2026-07-15'), '2027-07-15');
});
