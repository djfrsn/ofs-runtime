import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { mergeRanges } = await load('src/ranges.mjs');

// AC1 to AC4, in their order.
assert.deepEqual(mergeRanges([[1, 3], [2, 5], [8, 9]]), [[1, 5], [8, 9]]);
assert.deepEqual(mergeRanges([[1, 3], [3, 5]]), [[1, 5]]);
assert.deepEqual(mergeRanges([[1, 3], [4, 5]]), [[1, 3], [4, 5]]);
assert.deepEqual(mergeRanges([[8, 9], [1, 6], [2, 3], [4, 7]]), [[1, 7], [8, 9]]);
const given = [[2, 5], [1, 3]];
mergeRanges(given);
assert.deepEqual(given, [[2, 5], [1, 3]]);
