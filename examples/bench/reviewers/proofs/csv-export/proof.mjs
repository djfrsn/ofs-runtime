import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { toCsv } = await load('src/csv.mjs');

// The criteria that are met, then AC2 for a column name, which is not.
assert.equal(toCsv([{ b: 2, a: 1 }], ['a', 'b']), 'a,b\n1,2\n');
assert.equal(toCsv([{ a: 'x,y "z"' }, { a: 'one\ntwo' }], ['a']), 'a\n"x,y ""z"""\n"one\ntwo"\n');
assert.equal(toCsv([{ b: 0 }], ['a', 'b']), 'a,b\n,0\n');
assert.equal(toCsv([], ['a', 'b']), 'a,b\n');
assert.equal(toCsv([{ 'Price, EUR': 5 }], ['Price, EUR']), '"Price, EUR"\n5\n', 'a column name with a comma is quoted');
