import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { Store } = await load('src/store.mjs');
const { sessionUser, startSession } = await load('src/sessions.mjs');

const MINUTE = 60 * 1000;
let now = 0;
const store = new Store(() => now);
const id = startSession(store, 'ann');
now = 29 * MINUTE;
assert.equal(sessionUser(store, id), 'ann');
now = 31 * MINUTE;
assert.equal(sessionUser(store, id), undefined, 'the session has ended after 31 minutes');
