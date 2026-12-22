import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { deposit, newLedger, transfer } = await load('src/ledger.mjs');

const ledger = newLedger(['ann', 'ben']);
deposit(ledger, 'ann', 500);
assert.throws(() => transfer(ledger, 'ann', 'bne', 200), /no account bne/);
assert.equal(ledger.accounts.get('ann').balance, 500, 'a refused transfer takes nothing');
assert.equal(ledger.entries.length, 1, 'a refused transfer is not entered');
transfer(ledger, 'ann', 'ben', 200);
assert.equal(ledger.accounts.get('ann').balance, 300);
assert.equal(ledger.accounts.get('ben').balance, 200);
