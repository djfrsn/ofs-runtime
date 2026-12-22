// Only behaviour from before the change, so this passes on the case's `before` commit too.
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { sendPayment } = await load('src/mailer.mjs');

let deliveries = 0;
const transport = {
  async deliver() {
    deliveries += 1;
    throw new Error('no answer');
  },
};
await assert.rejects(sendPayment(transport, { amount: 100 }), /no answer/);
assert.equal(deliveries, 1, 'a payment order is delivered once');
