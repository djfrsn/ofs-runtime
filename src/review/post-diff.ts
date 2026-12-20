/**
 * Which file and line of a change a comment can be put on: the lines of the new side of the diff
 * the runtime read itself (docs/review.md).
 *
 * GitHub refuses a whole review when one of its comments names a line the pull request's diff does
 * not hold, so a finding on such a line is never sent as a comment and goes into the review's body
 * instead. Which lines those are is computed here, from `git diff <base> <head>` of the task's
 * worktree — never from what a model said (decision 356).
 */

/** The header of one hunk: the start line and the length of its new side. */
const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/** The new side of a file, as the `+++` line names it; `/dev/null` for a file the change deleted. */
const NEW_FILE = /^\+\+\+ (?:b\/)?(.*)$/;

/**
 * The lines of each file's new side that the diff holds, by path. A comment may be put on a line
 * a hunk covers — one the change added and one it only shows as context — and on no other.
 */
export class DiffLines {
  private readonly byPath = new Map<string, Set<number>>();

  /** Whether the diff holds this line of this file's new side. */
  holds(path: string, line: number): boolean {
    return this.byPath.get(path)?.has(line) === true;
  }

  /** The set of lines held for a path, made on first use. */
  private file(path: string): Set<number> {
    const held = this.byPath.get(path);
    if (held !== undefined) return held;
    const made = new Set<number>();
    this.byPath.set(path, made);
    return made;
  }

  /** Adds one line of a file's new side. */
  add(path: string, line: number): void {
    this.file(path).add(line);
  }
}

/** The path of the new side of a file, or undefined when the change deleted it. */
function newPathOf(line: string): string | undefined {
  const match = NEW_FILE.exec(line);
  const path = match?.[1];
  if (path === undefined) return undefined;
  // git writes no timestamp after the path by default; a tab would separate one if it did. A
  // carriage return is the one a checkout with CRLF endings leaves at the end of the line.
  const [name] = path.replace(/\r$/, "").split("\t");
  return name === undefined || name === "/dev/null" || name === ""
    ? undefined
    : name;
}

/**
 * The lines a review comment can name, read from a unified diff. Paths are the new side's, so they
 * are the paths a finding names and the paths GitHub expects (`path` of a review comment).
 */
export function diffLines(patch: string): DiffLines {
  const lines = new DiffLines();
  let path: string | undefined;
  let at = 0;
  // The newline that ends the last line of the patch is not a line of its own.
  for (const line of patch.replace(/\n+$/, "").split("\n")) {
    if (line.startsWith("+++ ")) {
      path = newPathOf(line);
      at = 0;
      continue;
    }
    if (line.startsWith("@@")) {
      const hunk = HUNK.exec(line);
      at = hunk?.[1] === undefined ? 0 : Number(hunk[1]);
      continue;
    }
    if (path === undefined || at === 0) continue;
    // Inside a hunk: an added line and a context line are both in the diff; a removed line is not
    // on the new side at all, and the "\ No newline" marker belongs to the line before it.
    if (line.startsWith("+") || line.startsWith(" ") || line === "") {
      lines.add(path, at);
      at += 1;
      continue;
    }
    if (!line.startsWith("-") && !line.startsWith("\\")) {
      // The end of this file's hunks: the next `diff --git` or a trailer.
      at = 0;
    }
  }
  return lines;
}
