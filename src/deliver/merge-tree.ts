/**
 * Merges of two commits without a work tree (`git merge-tree --write-tree`), many in one git
 * process. Nothing but objects is written: no ref, no index and no file.
 */
import type { Git } from "./sync-git.js";

/** What merging two commits gives. */
export interface Merged {
  clean: boolean;
  /** The tree of the result; with a conflict, the files in it hold git's marks. */
  tree: string;
  /** The files in conflict. */
  files: string[];
}

/**
 * Merges each pair, in one git process however many there are. Two commits that share no history
 * end that process, so the caller rules them out first.
 */
export async function mergeEach(
  git: Git,
  pairs: readonly (readonly [string, string])[],
): Promise<Merged[]> {
  if (pairs.length === 0) return [];
  const read = await git(
    ["merge-tree", "--write-tree", "--stdin", "--no-messages", "--name-only"],
    pairs.map(([one, other]) => `${one} ${other}\n`).join(""),
  );
  if (read.code !== 0)
    throw new Error(
      `git merge-tree exited with ${read.code ?? "no code"} (it needs git 2.39 or later)`,
    );
  // For each merge: 1 when it is clean, its tree, the files in conflict, and an empty field.
  const fields = read.stdout.split("\0");
  let at = 0;
  return pairs.map(() => {
    const end = fields.indexOf("", at);
    if (end === -1)
      throw new Error("git merge-tree did not answer for every commit");
    const [clean, tree = "", ...files] = fields.slice(at, end);
    at = end + 1;
    return { clean: clean === "1", tree, files: [...new Set(files)] };
  });
}
