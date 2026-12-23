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
interface DiffLine {
  kind: "same" | "removed" | "added";
  /** Its number in the file before; absent for a line that was put in. */
  before?: number;
  /** Its number in the file after; absent for a line that was taken away. */
  after?: number;
  text: string;
}

interface DiffHunk {
  /** The line that begins it: `@@ -49,5 +49,9 @@ ## When you implement`. */
  header: string;
  lines: DiffLine[];
}

interface DiffFile {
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

/** What a line between a file's first line and its first hunk says became of the file. */
function readHead(file: DiffFile, line: string): void {
  if (line.startsWith("new file mode")) file.change = "added";
  else if (line.startsWith("deleted file mode")) file.change = "removed";
  else if (line.startsWith("Binary files ")) file.binary = true;
  else if (line.startsWith("--- ") && nameIn(line) === undefined)
    file.change = "added";
  else if (line.startsWith("+++ ") && nameIn(line) === undefined)
    file.change = "removed";
}

/** The file a `diff --git` line begins. */
function fileOf(from: string, to: string): DiffFile {
  const file: DiffFile = {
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
  return file;
}

/** Where a hunk is: the number of its next line before and after the change. */
interface At {
  before: number;
  after: number;
}

/**
 * A line of a hunk, counted on its file, and where the next one is. Nothing for
 * `\ No newline at end of file` and for the empty line after the last: no line of a file.
 */
function lineOf(file: DiffFile, line: string, at: At): DiffLine | undefined {
  const text = line.slice(1);
  if (line.startsWith("+")) {
    file.added += 1;
    at.after += 1;
    return { kind: "added", after: at.after - 1, text };
  }
  if (line.startsWith("-")) {
    file.removed += 1;
    at.before += 1;
    return { kind: "removed", before: at.before - 1, text };
  }
  if (!line.startsWith(" ")) return undefined;
  at.before += 1;
  at.after += 1;
  return { kind: "same", before: at.before - 1, after: at.after - 1, text };
}

/**
 * A unified diff as its files, hunks and lines, as git writes one (`diff --git`). At most
 * `maxLines` lines of hunks are kept in all; the counts of each file are of the whole diff.
 */
export function parseDiff(text: string, maxLines = 4000): ParsedDiff {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let hunk: DiffHunk | undefined;
  const at: At = { before: 0, after: 0 };
  let kept = 0;
  let cut = false;
  for (const line of text.split("\n")) {
    const started = FILE.exec(line);
    if (started) {
      file = fileOf(started[1] ?? "", started[2] ?? "");
      files.push(file);
      hunk = undefined;
      continue;
    }
    if (file === undefined) continue;
    const begun = HUNK.exec(line);
    if (begun) {
      at.before = Number(begun[1]);
      at.after = Number(begun[2]);
      hunk = { header: line, lines: [] };
      if (kept < maxLines) file.hunks.push(hunk);
      else cut = true;
      continue;
    }
    if (hunk === undefined) {
      readHead(file, line);
      continue;
    }
    const read = lineOf(file, line, at);
    if (read === undefined) continue;
    if (kept < maxLines) {
      kept += 1;
      hunk.lines.push(read);
    } else cut = true;
  }
  return { files, cut };
}
