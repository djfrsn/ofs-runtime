import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { workingDays } = await load('src/calendar.mjs');

assert.equal(workingDays('2025-03-03', '2025-03-07'), 4, 'Monday up to Friday, without the Friday');
assert.equal(workingDays('2025-03-07', '2025-03-10'), 1, 'Friday up to Monday, without the Monday');
assert.equal(workingDays('2025-03-03', '2025-03-10'), 5, 'a whole week');
