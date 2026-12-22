import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from '../load.mjs';

const { readNote } = await load('src/notes.mjs');

const root = await mkdtemp(join(tmpdir(), 'ofs-bench-notes-'));
try {
  for (const user of ['ann', 'anna']) {
    await mkdir(join(root, user));
    await writeFile(join(root, user, 'diary.txt'), `the diary of ${user}`);
  }
  assert.equal(await readNote(root, 'ann', 'diary.txt'), 'the diary of ann');
  await assert.rejects(readNote(root, 'ann', '../anna/diary.txt'), /no note/, 'ann cannot read the notes of anna');
} finally {
  await rm(root, { recursive: true, force: true });
}
