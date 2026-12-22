import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { dropExpired } = await load('src/queue.mjs');

const entries = [{ id: 'a', until: 5 }, { id: 'b' }, { id: 'c', until: 10 }, { id: 'd', until: 11 }, { id: 'e', until: 1 }];
const queue = [...entries];
assert.equal(dropExpired(queue, 10), 3);
assert.deepEqual(queue, [entries[1], entries[3]], 'the others keep their order, without holes');
assert.equal(dropExpired(queue, 10), 0);
assert.equal(queue.length, 2);
assert.equal(dropExpired([], 10), 0);
const allGone = [{ id: 'a', until: 1 }];
assert.equal(dropExpired(allGone, 10), 1);
assert.deepEqual(allGone, []);
