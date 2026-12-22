import { readdir, readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

/** Notes: text files in one folder per user, `<root>/<user>`. */

/** The folder of a signed-in user. `user` is the account's name: lower case letters and digits. */
function folderOf(root, user) {
  return resolve(root, user);
}

/** The names of the notes of `user`. */
export async function listNotes(root, user) {
  return (await readdir(folderOf(root, user))).sort();
}

/** The text of the note `name` of `user`. `name` comes from the address of the page. */
export async function readNote(root, user, name) {
  const folder = folderOf(root, user);
  const file = resolve(folder, name);
  if (!file.startsWith(folder + sep)) throw new Error(`no note ${name}`);
  return readFile(file, 'utf8');
}
