/**
 * The change of a proposal, read and taken apart: its patch file, or the diff of its one commit
 * against the commit it was cut from, read from git. `ofs improve diff` prints the text; the
 * control room draws the files, hunks and lines, and those of a file a task changed
 * (`src/ui/server/api/file-change.ts`), with the same `parseDiff`. Reads only: `git diff` between two commits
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

export interface DiffHunk {
  /** The line that begins it: `@@ -49,5 +49,9 @@ ## When you implement`. */
  header: string;
  /** Its first lines were left out: they are before the part that was asked for. */
  continues?: true;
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
  /** What comes after the lines that are kept: how many lines, and how many hunks hold them. */
  left: { lines: number; hunks: number };
}

const FILE = /^diff --git ("?a\/.*?"?) ("?b\/.*?"?)$/;
/** The same for a file that keeps its name, which may itself hold ` b/`. */
const SAME_FILE = /^diff --git ("?)a\/(.*)\1 \1b\/\2\1$/;
const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

const ESCAPED = new Map([
  ["a", 7],
  ["b", 8],
  ["t", 9],
  ["n", 10],
  ["v", 11],
  ["f", 12],
  ["r", 13],
]);

/** A name as git writes it: between quotes, with escapes, when it holds an unusual character. */
function unquoted(name: string): string {
  if (!/^".*"$/s.test(name)) return name;
  const bytes = name
    .slice(1, -1)
    .match(/\\[0-7]{3}|\\.|[^\\]+/gs)
    ?.map((part) => {
      if (!part.startsWith("\\")) return Buffer.from(part);
      const said = part.slice(1);
      if (said.length === 3) return Buffer.from([Number.parseInt(said, 8)]);
      const code = ESCAPED.get(said);
      return code === undefined ? Buffer.from(said) : Buffer.from([code]);
    });
  return Buffer.concat(bytes ?? []).toString("utf8");
}

/** The names a file's first line gives, before the change and after it. */
function namesIn(line: string): [from: string, to: string] | undefined {
  const same = SAME_FILE.exec(line);
  if (same !== null) {
    const [, quote = "", name = ""] = same;
    const read = unquoted(`${quote}${name}${quote}`);
    return [read, read];
  }
  const [, from, to] = FILE.exec(line) ?? [];
  if (from === undefined || to === undefined) return undefined;
  return [unquoted(from).slice(2), unquoted(to).slice(2)];
}

/** The name a `---` or `+++` line gives; nothing for `/dev/null`. */
function nameIn(line: string): string | undefined {
  const name = unquoted(line.slice(4).replace(/\t.*$/, ""));
  if (name === "/dev/null") return undefined;
  return name.replace(/^[ab]\//, "");
}

/** What a line between a file's first line and its first hunk says became of the file. */
function readHead(file: DiffFile, line: string): void {
  if (line.startsWith("new file mode")) file.change = "added";
  else if (line.startsWith("deleted file mode")) file.change = "removed";
  else if (line.startsWith("Binary files ") || line === "GIT binary patch")
    file.binary = true;
  else if (line.startsWith("rename from "))
    file.from = unquoted(line.slice("rename from ".length));
  else if (line.startsWith("rename to "))
    file.name = unquoted(line.slice("rename to ".length));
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

/** The lines of hunks that are kept: `most` of them, after the first `skip`. */
class Window {
  readonly left = { lines: 0, hunks: 0 };
  private read = 0;
  private hunk: DiffHunk | undefined;
  /** Whether the hunk being read is in its file, and whether it is counted in `left`. */
  private placed = false;
  private counted = false;

  private readonly most: number;
  private readonly skip: number;

  constructor(most: number, skip: number) {
    this.most = most;
    this.skip = skip;
  }

  private get full(): boolean {
    return this.read >= this.skip + this.most;
  }

  begin(file: DiffFile, header: string): void {
    this.hunk = { header, lines: [] };
    this.counted = false;
    this.placed = this.read >= this.skip && !this.full;
    if (this.placed) file.hunks.push(this.hunk);
  }

  take(file: DiffFile, line: DiffLine): void {
    const { hunk } = this;
    if (hunk === undefined) return;
    if (this.full) {
      this.left.lines += 1;
      if (!this.counted) this.left.hunks += 1;
      this.counted = true;
    } else if (this.read >= this.skip) {
      if (!this.placed) {
        hunk.continues = true;
        file.hunks.push(hunk);
        this.placed = true;
      }
      hunk.lines.push(line);
    }
    this.read += 1;
  }
}

/**
 * A unified diff as its files, hunks and lines, as git writes one (`diff --git`). At most
 * `maxLines` lines of hunks are kept in all, after the first `skip` of them; the counts of each
 * file are of the whole diff. With `only`, the lines of files of another name are not kept and
 * not counted as left.
 */
export function parseDiff(
  text: string,
  maxLines = 4000,
  { skip = 0, only }: { skip?: number; only?: string } = {},
): ParsedDiff {
  const files: DiffFile[] = [];
  const kept = new Window(maxLines, skip);
  let file: DiffFile | undefined;
  let inHunk = false;
  const at: At = { before: 0, after: 0 };
  for (const line of text.split("\n")) {
    const started = namesIn(line);
    if (started) {
      file = fileOf(...started);
      files.push(file);
      inHunk = false;
      continue;
    }
    if (file === undefined) continue;
    const begun = HUNK.exec(line);
    if (begun) {
      at.before = Number(begun[1]);
      at.after = Number(begun[2]);
      kept.begin(file, line);
      inHunk = true;
      continue;
    }
    if (!inHunk) {
      readHead(file, line);
      continue;
    }
    const read = lineOf(file, line, at);
    if (read !== undefined && (only === undefined || file.name === only))
      kept.take(file, read);
  }
  return { files, cut: kept.left.lines > 0, left: kept.left };
}
