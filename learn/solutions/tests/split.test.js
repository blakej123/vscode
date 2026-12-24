import test from 'node:test';
import assert from 'node:assert/strict';
const { split } = await import(process.env.SPLIT || '../../practice/tests/split.js');

test('an even split', () => assert.deepEqual(split(900, 3), [300, 300, 300]));
test('leftover cents go to the first people, one each', () => assert.deepEqual(split(1001, 3), [334, 334, 333]));
test('a bill of zero is fine', () => assert.deepEqual(split(0, 2), [0, 0]));
test('there must be at least one person', () => assert.throws(() => split(100, 0)));
test('a negative bill is refused', () => assert.throws(() => split(-100, 2)));
