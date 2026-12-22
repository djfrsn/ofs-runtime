import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { formatDuration, parseDuration } = await load('src/duration.mjs');
const { totalLength } = await load('src/playlist.mjs');

// Below an hour nothing changed, for every length there is.
for (let seconds = 0; seconds < 3600; seconds += 1) {
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  assert.equal(formatDuration(seconds), text);
  assert.equal(parseDuration(text), seconds);
}
// What was read before is read as before, and what is no duration is still refused.
assert.equal(parseDuration('75:00'), 4500);
assert.equal(parseDuration('100:07'), 6007);
for (const text of ['', '5', '1:5', ':05', 'a:05', '1:05 ']) assert.throws(() => parseDuration(text), /not a duration/);
// From one hour on.
assert.equal(formatDuration(3600), '1:00:00');
assert.equal(formatDuration(3725), '1:02:05');
assert.equal(formatDuration(36_000), '10:00:00');
assert.equal(parseDuration('1:02:05'), 3725);
assert.equal(totalLength([{ length: '59:30' }, { length: '0:35' }]), '1:00:05');
