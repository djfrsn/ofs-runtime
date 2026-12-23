/**
 * The change of a proposal, read and taken apart: its patch file, or the diff of its one commit
 * against the commit it was cut from, read from git. `ofs improve diff` prints the text; the
 * control room draws the files, hunks and lines. Reads only: `git diff` between two commits
 * touches neither the index nor the working tree.
 */
import { existsSync, readFileSync } from "node:fs";
import { git } from "../registry/git.js";
import type { ProposalRecord } from "./records.js";

/** Why a change cannot be read; `ofs improve diff` prints it as any other error of the loop. */
export class NoDiffError extends Error {}

/** What of a record says where its change is. */
type Kept = Pick<ProposalRecord, "id" | "git" | "patch">;

/**
 * The change of a proposal as the text of a unified diff. `plain` asks git for its own diff
 * whatever the repository's configuration says: no external diff program and no text conversion
 * is run, so a reader that is not a person's terminal starts no program a repository names.
 */
export async function proposalDiff(
  proposal: Kept,
  options: { plain?: boolean } = {},
): Promise<string> {
  if (proposal.patch !== undefined && existsSync(proposal.patch.file))
    return readFileSync(proposal.patch.file, "utf8");
  const where = proposal.git;
  if (where?.commit === undefined)
    throw new NoDiffError(
      `proposal ${proposal.id} kept no change to show (it was refused, or its patch file is gone)`,
    );
  const plain = options.plain
    ? ["--no-ext-diff", "--no-textconv", "--no-color"]
    : [];
  const diff = await git(where.repository, [
    "diff",
    ...plain,
    where.base,
    where.commit,
  ]);
  if (diff.code !== 0)
    throw new NoDiffError(
      `could not read the diff of proposal ${proposal.id} in ${where.repository}: ${diff.stderr.trim() || `git diff exit ${diff.code}`}`,
    );
  return diff.stdout;
}

/** One line of a hunk: as it was and is (`same`), taken away, or put in; with its line numbers. */
export interface DiffLine {
  kind: "same" | "removed" | "added";
  /** Its number in the file before; absent for a line that was put in. */
  before?: number;
  /** Its number in the file after; absent for a line that was taken away. */
  after?: number;
  text: string;
}

export interface DiffHunk {
  /** The line that begins it: `@@ -49,5 +49,9 @@ ## When you implement`. */
  header: string;
  lines: DiffLine[];
}

export interface DiffFile {
  /** The file's name after the change; before it, for one that was removed. */
  name: string;
  /** Its name before, when the change renamed it. */
  from?: string;
  change: "changed" | "added" | "removed" | "renamed";
  added: number;
  removed: number;
  /** True for a file git does not show as lines. */
  binary: boolean;
  hunks: DiffHunk[];
}

export interface ParsedDiff {
  files: DiffFile[];
  /** True when lines were left out because the diff has more than the most that is kept. */
  cut: boolean;
}

const FILE = /^diff --git (?:"?a\/(.*?)"?) (?:"?b\/(.*?)"?)$/;
const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** The name a `---` or `+++` line gives; nothing for `/dev/null`. */
function nameIn(line: string): string | undefined {
  const name = line.slice(4).replace(/\t.*$/, "").replace(/^"|"$/g, "");
  if (name === "/dev/null") return undefined;
  return name.replace(/^[ab]\//, "");
}

/**
 * A unified diff as its files, hunks and lines, as git writes one (`diff --git`). At most
 * `maxLines` lines of hunks are kept in all; the counts of each file are of the whole diff.
 */
export function parseDiff(text: string, maxLines = 4000): ParsedDiff {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let hunk: DiffHunk | undefined;
  let before = 0;
  let after = 0;
  let kept = 0;
  let cut = false;
  const keep = (line: DiffLine) => {
    if (kept >= maxLines) {
      cut = true;
      return;
    }
    kept += 1;
    hunk?.lines.push(line);
  };
  for (const line of text.split("\n")) {
    const started = FILE.exec(line);
    if (started) {
      const [, from = "", to = ""] = started;
      file = {
        name: to,
        change: "changed",
        added: 0,
        removed: 0,
        binary: false,
        hunks: [],
      };
      if (from !== to) {
        file.from = from;
        file.change = "renamed";
      }
      files.push(file);
      hunk = undefined;
      continue;
    }
    if (file === undefined) continue;
    const at = HUNK.exec(line);
    if (at) {
      before = Number(at[1]);
      after = Number(at[2]);
      hunk = { header: line, lines: [] };
      if (kept < maxLines) file.hunks.push(hunk);
      else cut = true;
      continue;
    }
    if (hunk === undefined) {
      // The lines between the file's first line and its first hunk say what became of it.
      if (line.startsWith("new file mode")) file.change = "added";
      else if (line.startsWith("deleted file mode")) file.change = "removed";
      else if (line.startsWith("Binary files ")) file.binary = true;
      else if (line.startsWith("--- ")) {
        if (nameIn(line) === undefined) file.change = "added";
      } else if (line.startsWith("+++ ")) {
        if (nameIn(line) === undefined) file.change = "removed";
      }
      continue;
    }
    if (line.startsWith("+")) {
      file.added += 1;
      keep({ kind: "added", after, text: line.slice(1) });
      after += 1;
    } else if (line.startsWith("-")) {
      file.removed += 1;
      keep({ kind: "removed", before, text: line.slice(1) });
      before += 1;
    } else if (line.startsWith(" ")) {
      keep({ kind: "same", before, after, text: line.slice(1) });
      before += 1;
      after += 1;
    }
    // `\ No newline at end of file`, and the empty line after the last: no line of a file.
  }
  return { files, cut };
}
