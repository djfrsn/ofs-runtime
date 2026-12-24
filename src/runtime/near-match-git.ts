/**
 * What git says of the lines a task and the commits of its target changed (`near-match.ts`). Each
 * command only reads objects, and starts no program the checkout's configuration names.
 */
import type { Git } from "../deliver/sync-git.js";

/** The most files of a task's change one look compares. */
const MAX_FILES = 100;

/** A change over a bound of the look, so nothing is said of it. The message says which bound. */
export class TooLarge extends Error {}

/** How many lines a change adds and removes in each file; a file without lines is left out. */
export type Sizes = ReadonlyMap<string, { added: number; removed: number }>;

/** The lines a change adds and removes in each file, each with its `+` or `-`; none in a binary one. */
export type Change = ReadonlyMap<string, readonly string[]>;

/** What is compared: two commits, or each of some commits with its first parent. */
type Compared =
  | { from: string; head: string }
  | { commits: readonly { id: string }[]; paths: readonly string[] };

/** `git diff-tree` with an answer that depends on no setting of a person or a checkout. */
async function diffTree(
  git: Git,
  what: Compared,
  format: readonly string[],
): Promise<string> {
  const args = [
    "-c",
    "core.quotePath=false",
    "--literal-pathspecs",
    "diff-tree",
    "-r",
    "--root",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--diff-algorithm=myers",
    ...format,
  ];
  const read =
    "from" in what
      ? await git([...args, what.from, what.head])
      : await git(
          [
            ...args,
            "--stdin",
            "--diff-merges=first-parent",
            "--",
            ...what.paths,
          ],
          what.commits.map(({ id }) => `${id}\n`).join(""),
        );
  // How `runProgram` ends a program that writes more, or runs longer, than it lets it.
  if (read.code === null)
    throw new TooLarge(
      "git did not list the changed lines within 8 MB and 2 minutes",
    );
  if (read.code !== 0)
    throw new Error("git could not compare the task's change with its target");
  return read.stdout;
}

const SIZE = /^(\d+|-)\t(\d+|-)\t([^]+)$/;

/** The sizes by commit id, those of two commits under an empty id; and how many files there were. */
async function readSizes(git: Git, what: Compared) {
  const text = await diffTree(git, what, ["--numstat", "-z"]);
  let files = new Map<string, { added: number; removed: number }>();
  const all = new Map<string, Sizes>([["", files]]);
  let count = 0;
  for (const field of text.split("\0")) {
    if (field === "") continue;
    const [, added, removed, path] = SIZE.exec(field) ?? [];
    if (path === undefined) {
      files = new Map();
      all.set(field, files);
      continue;
    }
    count += 1;
    // A binary file has `-` for both.
    const size = { added: Number(added) || 0, removed: Number(removed) || 0 };
    if (size.added + size.removed > 0) files.set(path, size);
  }
  return { all, count };
}

/** The size of the task's own change. */
export async function ownSizes(
  git: Git,
  from: string,
  head: string,
): Promise<Sizes> {
  const { all, count } = await readSizes(git, { from, head });
  if (count > MAX_FILES)
    throw new TooLarge(
      `the task changed ${count} files, and at most ${MAX_FILES} are compared`,
    );
  return all.get("") ?? new Map();
}

/** The size of each commit's change in `paths`, by its id; one that touches none is not in it. */
export async function commitSizes(
  git: Git,
  commits: readonly { id: string }[],
  paths: readonly string[],
): Promise<ReadonlyMap<string, Sizes>> {
  return (await readSizes(git, { commits, paths })).all;
}

const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
const COMMIT = /^[0-9a-f]{40,64}$/;
const HEADER = "diff --git ";

/**
 * The path in a file's header, which names it twice, as `a/<path> b/<path>`: without renames both
 * halves are as long. git quotes a path with a control character or a quote in it.
 */
function pathIn(header: string): string {
  const names = header.slice(HEADER.length);
  const first = names.slice(0, (names.length - 1) / 2);
  return first.startsWith('"') ? first.slice(3, -1) : first.slice(2);
}

/** The changed lines by commit id, those of two commits under an empty id. */
async function readChanges(
  git: Git,
  what: Compared,
): Promise<ReadonlyMap<string, Change>> {
  const text = await diffTree(git, what, [
    "--patch",
    "--unified=0",
    "--inter-hunk-context=0",
    "--src-prefix=a/",
    "--dst-prefix=b/",
  ]);
  let files = new Map<string, string[]>();
  const all = new Map<string, Change>([["", files]]);
  let lines: string[] = [];
  // The lines of the hunk still to come: counted, since a changed line can look like a header.
  let left = 0;
  for (const line of text.split("\n")) {
    if (left > 0) {
      // "\ No newline at end of file" is no line of the file.
      if (line.startsWith("\\")) continue;
      lines.push(line);
      left -= 1;
      continue;
    }
    const hunk = HUNK.exec(line);
    if (hunk !== null) {
      left = Number(hunk[1] ?? 1) + Number(hunk[2] ?? 1);
    } else if (COMMIT.test(line)) {
      files = new Map();
      all.set(line, files);
    } else if (line.startsWith(HEADER)) {
      const path = pathIn(line);
      // A file that became a symlink, or was one, comes twice: removed, then added.
      lines = files.get(path) ?? [];
      files.set(path, lines);
    }
  }
  return all;
}

/** The task's own change. */
export async function ownChange(
  git: Git,
  from: string,
  head: string,
): Promise<Change> {
  return (await readChanges(git, { from, head })).get("") ?? new Map();
}

/** The change of each commit against its first parent, by its id: in `paths`, or all of it. */
export function commitChanges(
  git: Git,
  commits: readonly { id: string }[],
  paths: readonly string[] = [],
): Promise<ReadonlyMap<string, Change>> {
  return readChanges(git, { commits, paths });
}
