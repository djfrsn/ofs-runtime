/**
 * What the texts that come back from calls hold: the lines of an output and which of them say that
 * something went wrong, why a call failed, what a search found, and the lines of a file. They are
 * read as text. No pattern is made of what an agent wrote.
 */

/** What colours a line in a terminal, which is no text. */
const COLOURS = new RegExp(String.raw`\u001b\[[0-9;?]*[ -/]*[@-~]`, "g");

/** The lines as a terminal leaves them: without colours, and one written over as it was last. */
export function outputLines(text: string): readonly string[] {
  const lines = text
    .replace(COLOURS, "")
    .replace(/\r\n/g, "\n")
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) =>
      line.includes("\r")
        ? (line.split("\r").findLast((one) => one !== "") ?? "")
        : line,
    );
  return lines.length === 1 && lines[0]?.trim() === "" ? [] : lines;
}

const WRONG =
  /\b(?:error|errors|failed|failure|failures|fatal|panic|exception|traceback)\b|\bERR!|\w(?:Error|Exception)\b|\bFAIL\b|^\s*(?:✗|✘|✖|×|not ok\b)/i;
/** `0 errors`, `no failures`: the same words, and nothing is wrong. */
const NONE_WRONG =
  /\b(?:0|no|without)\s+(?:\w+\s+)?(?:errors?|failed|failures?)\b|\b(?:errors?|failed|failures?)\s*[:=]\s*0\b/i;
/** A test that passed, whatever its name speaks of. */
const PASSED = /^\s*(?:✓|✔|√|ok\b|PASS\b)/;
/** Long enough to tell; the rest of a longer line is not looked at. */
const LOOKED_AT = 1000;

/** Whether the line says that something went wrong. */
export function saysWrong(line: string): boolean {
  const start = line.slice(0, LOOKED_AT);
  return WRONG.test(start) && !NONE_WRONG.test(start) && !PASSED.test(start);
}

interface OutputLine {
  /** Its place in the output, from 1. */
  readonly n: number;
  readonly text: string;
  readonly wrong: boolean;
}

/** Lines that are shown, or that stay out of sight between those. */
export interface OutputPart {
  readonly shown: boolean;
  readonly lines: readonly OutputLine[];
}

const FIRST = 8;
const LAST = 8;
/** Around a line that says what went wrong: what it is about comes after it. */
const BEFORE_WRONG = 1;
const AFTER_WRONG = 3;
/** One line out of sight takes no less room than the line. */
const LEAST_HIDDEN = 3;
/** An output with more lines than these that say so shows the first and the last of them. */
const MOST_WRONG = 100;

/**
 * The first and the last lines of an output, with what lies between out of sight. A line that says
 * what went wrong is never out of sight, wherever it is.
 */
export function outputParts(lines: readonly string[]): readonly OutputPart[] {
  const all = lines.map((text, at) => ({
    n: at + 1,
    text,
    wrong: saysWrong(text),
  }));
  const shown = new Set<number>();
  const show = (from: number, to: number) => {
    for (let n = Math.max(1, from); n <= Math.min(all.length, to); n += 1)
      shown.add(n);
  };
  show(1, FIRST);
  show(all.length - LAST + 1, all.length);
  const wrong = all.filter((line) => line.wrong);
  for (const { n } of wrong.length > MOST_WRONG
    ? [...wrong.slice(0, MOST_WRONG / 2), ...wrong.slice(-MOST_WRONG / 2)]
    : wrong)
    show(n - BEFORE_WRONG, n + AFTER_WRONG);
  const parts: { shown: boolean; lines: OutputLine[] }[] = [];
  for (const line of all) {
    const last = parts.at(-1);
    if (last?.shown === shown.has(line.n)) last.lines.push(line);
    else parts.push({ shown: shown.has(line.n), lines: [line] });
  }
  const out: { shown: boolean; lines: OutputLine[] }[] = [];
  for (const part of parts) {
    const seen = part.shown || part.lines.length < LEAST_HIDDEN;
    const last = out.at(-1);
    if (seen && last?.shown === true) last.lines.push(...part.lines);
    else out.push({ shown: seen, lines: [...part.lines] });
  }
  return out;
}

/** How a runner of tests sums up: each gives how many failed, and of how many. */
const SUMS: readonly RegExp[] = [
  // vitest, jest: `Tests  1 failed | 213 passed (214)`, `Tests: 1 failed, 213 passed, 214 total`.
  /^\s*Tests:?\s+(?<failed>\d+) failed\b(?:.*?(?:\((?<of>\d+)\)|(?<total>\d+) total))?/,
  // cargo: `test result: FAILED. 213 passed; 1 failed;`
  /^test result: FAILED\. (?<passed>\d+) passed; (?<failed>\d+) failed/,
  // pytest: `=== 1 failed, 213 passed in 3.2s ===`
  /^=+ (?<failed>\d+) failed(?:, (?<passed>\d+) passed)?.* in /,
  // node --test: `# fail 1`, after `# pass 213`.
  /^[#ℹ] fail (?<failed>[1-9]\d*)$/,
  // mocha: `  1 failing`
  /^\s*(?<failed>\d+) failing$/,
];

function testsFailed(lines: readonly string[]): string | undefined {
  for (const pattern of SUMS) {
    const found = lines.findLast((line) =>
      pattern.test(line.slice(0, LOOKED_AT)),
    );
    const said = pattern.exec(found?.slice(0, LOOKED_AT) ?? "")?.groups;
    if (said === undefined) continue;
    const failed = Number(said["failed"]);
    const passed = Number(said["passed"] ?? Number.NaN);
    const of = Number(said["of"] ?? said["total"] ?? failed + passed);
    if (failed === 0) continue;
    return Number.isNaN(of) ? `${failed} failed` : `${failed} of ${of} failed`;
  }
  return undefined;
}

const LONGEST_WHY = 120;

function shortened(line: string): string {
  const words = line.trim().replace(/\s+/g, " ");
  return words.length > LONGEST_WHY ? `${words.slice(0, LONGEST_WHY)}…` : words;
}

/** Why a call failed, in a few words of what came back; undefined where it says nothing. */
export function whyFailed(text: string): string | undefined {
  const lines = outputLines(text.replace(/<\/?tool_use_error>/g, "")).filter(
    (line) => line.trim() !== "" && !/^Exit code \d+$/.test(line),
  );
  const said =
    testsFailed(lines) ?? lines.find((line) => saysWrong(line)) ?? lines.at(-1);
  return said === undefined ? undefined : shortened(said);
}

/** What an agent adds under the numbered lines of a file it did not give whole. */
const UNDER_FILE = /^\[.*\]$/;

export interface FileText {
  readonly start: number;
  readonly lines: readonly string[];
  readonly note?: string;
}

/**
 * A file's text without the numbers some agents put before its lines, the number of its first, and
 * what the agent said under them.
 */
export function fileLines(text: string, from = 1): FileText {
  const lines = text.replace(/\r?\n$/, "").split(/\r?\n/);
  const last = lines.at(-1) ?? "";
  const noted = lines.length > 1 && UNDER_FILE.test(last);
  const end = lines.findLastIndex(
    (line, at) => at < lines.length - 1 && line !== "",
  );
  const own = noted ? lines.slice(0, end + 1) : lines;
  const numbered = own.map((line) => /^\s*(\d+)(?:\t|→)(.*)$/.exec(line));
  const start = Number(numbered[0]?.[1]);
  const inOrder = numbered.every(
    (one, at) => one !== null && Number(one[1]) === start + at,
  );
  // Without numbers the last line may be the file's own.
  if (!inOrder || own.length === 0) return { start: from, lines };
  return {
    start,
    lines: numbered.map((one) => one?.[2] ?? ""),
    ...(noted && { note: last }),
  };
}

/**
 * What a line that came back is: one that was found, one around it, what the search says of itself,
 * or one that names neither its file nor its number, which may be any of these.
 */
type HitIs = "found" | "around" | "remark" | "unclear";

interface Hit {
  /** Its place among the lines that came back. */
  readonly id: number;
  /** The number of the line in its file, where it is said. */
  readonly line: number | undefined;
  readonly text: string;
  readonly is: HitIs;
}
export interface HitFile {
  /** Empty where the search did not say which file. */
  readonly path: string;
  readonly hits: readonly Hit[];
}

/** What a search says beside what it found: `Found 3 files`, `No files found`. */
const REMARK =
  /^(?:Found \d+ (?:files?|match(?:es)?|lines?|total occurrences?)\b.*|No (?:files|matches|results)(?: were)? found\.?|\[Showing results .*\]|\(Results are truncated.*\))$/i;
/** `src/a.ts:12:text`. */
const MATCH = /^(?<path>(?:[A-Za-z]:)?[^:]+):(?<line>\d+):(?<text>.*)$/;
/** `12:text`, where one file was searched, and `13-text` for a line around a match. */
const IN_ONE = /^(?<line>\d+)(?<by>[:-])(?<text>.*)$/;
/** A line that is a path and nothing else: a name without spaces that has a folder or an ending. */
const ONLY_PATH = /^(?:[^\s:]*\/[^\s:]*|[^\s:]*\.\w+)$/;
/** Under this each line is the path of a file, whatever its name: `Makefile`. */
const LISTS_FILES = /^Found \d+ files?\b/;

interface Placed {
  readonly path: string;
  readonly line: number;
  readonly text: string;
  readonly is: HitIs;
}

/**
 * `src/a.ts-13-text`, a line around a match of `src/a.ts`. A name may hold a number between dashes
 * itself, so the file is one of `matched`, those that have a match.
 */
function around(line: string, matched: ReadonlySet<string>) {
  for (const { index, 0: mark, 1: number } of line.matchAll(/-(\d+)(?=-)/g)) {
    const path = line.slice(0, index);
    if (matched.has(path))
      return {
        path,
        line: Number(number),
        text: line.slice(index + mark.length + 1),
        is: "around",
      } satisfies Placed;
  }
  return undefined;
}

/** Reads the lines of one search: whether they name their files is seen from all of them. */
function placer(lines: readonly string[], only: string | undefined) {
  const oneFile = lines.some((line) => /^\d+:/.test(line));
  const matched = new Set(
    lines.map((line) => MATCH.exec(line)?.groups?.["path"] ?? ""),
  );
  return (line: string): Placed | undefined => {
    const inOne = oneFile ? IN_ONE.exec(line)?.groups : undefined;
    const near = oneFile ? undefined : around(line, matched);
    if (near !== undefined) return near;
    const said = oneFile ? inOne : MATCH.exec(line)?.groups;
    return (
      said && {
        path: said["path"] ?? only ?? "",
        line: Number(said["line"]),
        text: said["text"] ?? "",
        is: said["by"] === "-" ? "around" : "found",
      }
    );
  };
}

/** What a search found, by file, in the order it came. `only` is the one file that was searched. */
export function searchHits(text: string, only?: string): readonly HitFile[] {
  const files = new Map<string, Hit[]>();
  const put = (path: string, hit?: Hit) => {
    const hits = files.get(path) ?? [];
    files.set(path, hits);
    if (hit !== undefined) hits.push(hit);
  };
  const lines = outputLines(text);
  const placeOf = placer(lines, only);
  const listsFiles = LISTS_FILES.test(lines[0] ?? "");
  for (const [id, line] of lines.entries()) {
    if (line.trim() === "" || line === "--") continue;
    const { path, ...placed } = placeOf(line) ?? {};
    if (path !== undefined && "is" in placed) put(path, { id, ...placed });
    else if (REMARK.test(line))
      put("", { id, line: undefined, text: line, is: "remark" });
    else if (listsFiles || ONLY_PATH.test(line)) put(line);
    else put(only ?? "", { id, line: undefined, text: line, is: "unclear" });
  }
  return [...files].map(([path, hits]) => ({ path, hits }));
}

/** How many lines a search found and in how many files; undefined where its lines do not say. */
export function foundIn(
  text: string,
): { readonly lines: number; readonly files: number } | undefined {
  const found = searchHits(text);
  const hits = found.flatMap((file) => file.hits);
  if (hits.some(({ is }) => is === "unclear")) return undefined;
  return {
    lines: hits.filter(({ is }) => is === "found").length,
    files: found.filter(
      (file) =>
        file.hits.length === 0 || file.hits.some(({ is }) => is === "found"),
    ).length,
  };
}

/** A stretch of a line, and whether it is what was searched for. */
export interface HitPiece {
  readonly from: number;
  readonly text: string;
  readonly hit: boolean;
}

/** What has a meaning of its own in a pattern, and is no word of the text. */
const MEANS = new Set("|()[]{}^$.*+?");

/** The words a search looks for, taken from its pattern: what stands in it as it is. */
export function searchedWords(pattern: string): readonly string[] {
  const words = [""];
  const put = (one: string) => words.push(`${words.pop() ?? ""}${one}`);
  let closing = "";
  for (let at = 0; at < pattern.length; at += 1) {
    const one = pattern.charAt(at);
    const next = pattern.charAt(at + 1);
    if (closing !== "") {
      // Within `[a-z]` or `{2,}`.
      if (one === "\\") at += 1;
      else if (one === closing) closing = "";
    } else if (one === "\\") {
      if (/\w/.test(next)) words.push("");
      else put(next);
      at += 1;
    } else if (!MEANS.has(one)) put(one);
    else {
      // `colou?r`: the letter before it may not be there.
      if ("*?".includes(one)) words.push((words.pop() ?? "").slice(0, -1));
      if (one === "[") closing = "]";
      if (one === "{") closing = "}";
      words.push("");
    }
  }
  return [...new Set(words.map((word) => word.trim()))]
    .filter((word) => word.length > 1)
    .toSorted((a, b) => b.length - a.length);
}

/** The line in pieces: where one of the words stands in it, whatever its case, is a hit. */
export function hitPieces(
  line: string,
  words: readonly string[],
): readonly HitPiece[] {
  const lower = line.toLowerCase();
  // A letter whose small one is two would move every place after it.
  const low = lower.length === line.length ? lower : line;
  const looked = words.map((word) => word.toLowerCase());
  const pieces: HitPiece[] = [];
  let from = 0;
  while (from < line.length) {
    let at = -1;
    let long = 0;
    for (const word of looked) {
      const found = low.indexOf(word, from);
      if (found >= 0 && (at < 0 || found < at)) {
        at = found;
        long = word.length;
      }
    }
    const next = at < 0 ? line.length : at;
    if (next > from)
      pieces.push({ from, text: line.slice(from, next), hit: false });
    if (at >= 0)
      pieces.push({ from: at, text: line.slice(at, at + long), hit: true });
    from = next + long;
  }
  return pieces;
}
