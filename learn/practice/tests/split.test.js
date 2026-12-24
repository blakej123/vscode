// Write tests that pass on split.js and fail on every impostor.
// Check with: node learn/practice/tests/grade.js
import test from 'node:test';
import assert from 'node:assert/strict';
const { split } = await import(process.env.SPLIT || './split.js');   // the grader swaps in the impostors here

test('an even split', () => {
  assert.deepEqual(split(900, 3), [300, 300, 300]);
});

// To check that something throws an error:
//   assert.throws(() => split(100, 0));
