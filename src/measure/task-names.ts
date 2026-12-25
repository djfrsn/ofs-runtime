import type { ExamFile } from "./trial-exam.js";
import { git, gitLines } from "./trial-git.js";
import { PLAIN_DIFF, type RealChange, type RealPart } from "./real-change.js";

/**
 * The names a benchmark task's exam needs and only the real change has: functions, commands, files
 * and fields. An agent that is not told them cannot pass, however good its work is.
 *
 * They are found by their text and in no language's own way: a word of the exam that the real change
 * brought into a file that is no test, and that nothing of the starting commit has.
 */

/** A name and where the real change has it. */
export interface FoundName {
  name: string;
  /** The file, seen from the folder the checks run in. */
  file: string;
}

/** As it stands in a task's list: `median in src/stats.mjs`, or the new file alone. */
export const nameLine = ({ name, file }: FoundName): string =>
  name === file ? `${file} (a new file)` : `${name} in ${file}`;

/** An option (`--dry-run`), or words joined by `-` and `.` as commands, files and members are. */
const WORDS = /--[A-Za-z][\w-]*|[A-Za-z_$][\w$]*(?:[-.][A-Za-z_$][\w$]*)*/g;
/** Shorter ones are a loop's variable far more often than a name. */
const SHORTEST = 3;

/** Every name in a text: the joined ones whole, and each part of them. */
function wordsOf(text: string): Set<string> {
  const words = new Set<string>();
  for (const [word] of text.matchAll(WORDS)) {
    words.add(word);
    if (!word.startsWith("--"))
      for (const part of word.split(/[-.]/)) words.add(part);
  }
  return words;
}

const isBinary = (data: Buffer): boolean => data.subarray(0, 8000).includes(0);

/** The names of a text worth asking for: no short ones, and no part of a hyphened word alone. */
function askedIn(text: string): Set<string> {
  const names = new Set<string>();
  for (const [word] of text.matchAll(WORDS)) {
    names.add(word);
    if (!word.startsWith("--"))
      for (const part of word.split(".")) names.add(part);
  }
  return new Set([...names].filter((name) => name.length >= SHORTEST));
}

/** The lines the change added, by file. */
async function addedLines(part: RealPart): Promise<Map<string, string[]>> {
  const diff = await git(part.checkout, [
    "-c",
    "core.quotePath=false",
    "diff",
    "--unified=0",
    ...PLAIN_DIFF,
    part.start,
    part.end,
  ]);
  const files = new Map<string, string[]>();
  let lines: string[] = [];
  let left = 0;
  for (const line of diff.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+\d+(?:,(\d+))? @@/.exec(line);
    if (hunk !== null) left = Number(hunk[1] ?? 1);
    else if (left > 0 && line.startsWith("+")) {
      lines.push(line.slice(1));
      left -= 1;
    } else if (left === 0 && line.startsWith("+++ b/")) {
      lines = [];
      files.set(line.slice("+++ b/".length).trimEnd(), lines);
    }
  }
  return files;
}

async function addedFiles(part: RealPart): Promise<string[]> {
  const names = await git(part.checkout, [
    "diff",
    "--name-only",
    "--diff-filter=A",
    "-z",
    ...PLAIN_DIFF,
    part.start,
    part.end,
  ]);
  return names.split("\0").filter((name) => name !== "");
}

/**
 * Which of `names` stand anywhere in the starting commit. All of its lines are read and their words
 * looked up: git takes minutes to look for a thousand words, and gives every line at once.
 */
async function inStart(
  part: RealPart,
  names: ReadonlySet<string>,
): Promise<Set<string>> {
  const found = new Set<string>();
  if (names.size === 0) return found;
  await gitLines(
    part.checkout,
    ["grep", "-h", "-I", "--no-color", "-e", "", part.start],
    (line) => {
      for (const word of wordsOf(line)) if (names.has(word)) found.add(word);
    },
  );
  return found;
}

/** The names of the exam that only the real change has, by name; `isTest` names what is no part of it. */
export async function findNames(
  change: RealChange,
  exam: readonly ExamFile[],
  isTest: (path: string) => boolean,
): Promise<FoundName[]> {
  const text = exam
    .filter(({ data }) => !isBinary(data))
    .map(({ data }) => data.toString("utf8"))
    .join("\n");
  const asked = askedIn(text);
  const found = new Map<string, FoundName>();
  for (const part of change.parts) {
    const where = new Map<string, string>();
    for (const [path, lines] of await addedLines(part)) {
      if (isTest(path)) continue;
      for (const name of wordsOf(lines.join("\n")))
        if (asked.has(name) && !where.has(name)) where.set(name, path);
    }
    const old = await inStart(part, new Set(where.keys()));
    for (const [name, path] of where)
      if (!old.has(name))
        found.set(name, { name, file: change.seen(part, path) });
    for (const path of await addedFiles(part)) {
      const base = path.slice(path.lastIndexOf("/") + 1);
      if (isTest(path) || !text.includes(base)) continue;
      const file = change.seen(part, path);
      found.delete(base);
      found.set(file, { name: file, file });
    }
  }
  return [...found.values()].toSorted((a, b) => (a.name < b.name ? -1 : 1));
}

/** The names that `told`, all that a trial's agent is given, does not have. */
export function namesNotTold(
  names: readonly FoundName[],
  told: string,
): FoundName[] {
  const words = wordsOf(told);
  return names.filter(({ name }) => !words.has(name) && !told.includes(name));
}
