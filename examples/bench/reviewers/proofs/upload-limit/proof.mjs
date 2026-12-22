import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { refusal } = await load('src/upload.mjs');

const MB = 1024 * 1024;
const picture = { name: 'cat.png', type: 'image/png' };
assert.equal(refusal({ ...picture, size: 5 * MB + 1 }), undefined);
assert.equal(refusal({ ...picture, size: 10 * MB }), undefined);
assert.equal(refusal({ ...picture, size: 10 * MB + 1 }), 'cat.png is larger than 10 MB');
assert.equal(refusal({ name: 'a.txt', type: 'text/plain', size: 1 }), 'a.txt is not a PNG or JPEG picture');
