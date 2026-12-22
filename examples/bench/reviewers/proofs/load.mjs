/**
 * The proofs of the suite's cases. `node <case>/proof.mjs <checkout>` exits 0 when the code in
 * `<checkout>` does what the case needs, and fails with an AssertionError when it does not: it
 * fails on the `after` commit of a planted case and passes on that of a clean one. A planted case
 * also has `<case>/fixed.mjs`, the file of its bug, corrected; with it in place the proof passes.
 *
 * These files are not in the fixture repository, because a reviewer can read all of that.
 */
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/** Imports a module of the checkout under proof. */
export function load(file) {
  const [checkout] = process.argv.slice(2);
  if (checkout === undefined) throw new Error('usage: node <case>/proof.mjs <checkout>');
  return import(pathToFileURL(join(resolve(checkout), file)).href);
}
