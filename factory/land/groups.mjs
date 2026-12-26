// Which group a test file is in (docs/quality.md, "A test file names its group"). The group of a
// failed test decides whether a change is taken back out of main, so it is read from the file and
// never judged. The file says it in one line at its top, Vitest's own tag for a whole file:
//
//   // @module-tag data
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** The groups, the one that weighs most first, each with what a failure in it means. */
export const GROUPS = {
  data: "a store, a log or a saved file of a user could be lost or misread",
  protection: "what an agent may do, who decides, what may land, secrets",
  ordinary: "everything else",
};

/** As Vitest finds a file's tags, so that both always say the same. */
const TAG = /(?:\/\/|\*)\s*@module-tag\s+([\w\-/]+)\b/g;

/** The group the text of a test file names; undefined when it names none. */
export function groupNamed(text) {
  const tags = [...text.matchAll(TAG)].map((found) => found[1]);
  return Object.keys(GROUPS).find((group) => tags.includes(group));
}

/**
 * The group of a test file, by its path from the root of the checkout `root`: `app/src/...` for one
 * of the page, which the page's own Vitest names from `app/`. A file that names
 * none is ordinary. One that is not there has no group, and that is an error: a wrong path must
 * not pass for an ordinary test.
 */
export const groupOf = (file, root = ".") =>
  groupNamed(readFileSync(resolve(root, file), "utf8")) ?? "ordinary";
