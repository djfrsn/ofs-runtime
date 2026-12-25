/**
 * The time of the test suites (docs/quality.md, "Time is pinned"): what a Vitest JSON report says
 * each file took, and the ceilings of CI's jobs. Everything here is a pure function over a parsed
 * report or the parsed pins; quality/time.ts reads the files.
 *
 * A file's span is the time from its first test's start to its last test's end, as the JSON
 * reporter gives it. Setup before the first test is outside it, and spans of files that ran
 * side by side overlap, so the sum is work done, not time waited.
 */
import { z } from "zod";
import { plain } from "./fix-issue.ts";

export type Suite = "gate-linux" | "gate-windows" | "browser";

interface ReportKind {
  readonly browser: boolean;
  readonly windows: boolean;
}

/** The suites whose time each run prints, and what a report of each must look like. */
export const SUITES = {
  "gate-linux": { browser: false, windows: false },
  "gate-windows": { browser: false, windows: true },
  browser: { browser: true, windows: false },
} satisfies Record<Suite, ReportKind>;

export const SUITE_NAMES: readonly string[] = Object.keys(SUITES);

export function isSuite(name: string): name is Suite {
  return Object.hasOwn(SUITES, name);
}

const SLOWEST_SHOWN = 10;

const Minutes = z.number().int().positive();

const TimePins = z.strictObject({
  /** `timeout-minutes` of each job, and of the step that runs its tests where it has one. */
  jobs: z.record(
    z.string(),
    z.strictObject({ minutes: Minutes, testsMinutes: Minutes.optional() }),
  ),
});

export type TimePins = z.infer<typeof TimePins>;

/** What is read of one file of a report. */
const ReportFile = z.object({
  name: z.string(),
  startTime: z.number().optional(),
  endTime: z.number().optional(),
  assertionResults: z.array(z.object({ status: z.string() })),
});

const Report = z.object({ testResults: z.array(ReportFile) });

export type Report = z.infer<typeof Report>;

/** A report with everything the reporter wrote of each file, for writing it out again. */
const Whole = z.object({ testResults: z.array(z.unknown()) });

export interface FileSpan {
  /**
   * The file with forward slashes, as a path from the repository's root; its whole path when it
   * cannot be placed in the repository.
   */
  readonly name: string;
  readonly seconds: number;
}

export interface Measured {
  readonly files: number;
  /** The longest span of one file; zero when no file ran. */
  readonly longest: number;
  /** The spans of all files, added up. */
  readonly total: number;
}

/** The text as JSON of the given shape, or an error that says which of the two it is not. */
function readAs<T>(schema: z.ZodType<T>, text: string, what: string): T {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${what} is not JSON`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`${what} is malformed: ${parsed.error.message}`);
  }
  return parsed.data;
}

export function parsePins(text: string): TimePins {
  return readAs(TimePins, text, "the time pin file");
}

/** A Vitest JSON report; anything else is refused, never read as a suite that took no time. */
export function parseReport(text: string): Report {
  return readAs(Report, text, "the report");
}

/**
 * The reports of the shards of one run as one report: every file of every shard, as the reporter
 * wrote it. The time of a suite that CI spreads over several runners is printed once, whole
 * (docs/quality.md, "Time is pinned"). A file that is in two of them is refused: the same shard
 * given twice would count its time twice. One report may
 * hold a file twice: the root suite's two projects both run the server tests, on one runner.
 */
export function mergeReports(texts: readonly string[]): string {
  const testResults: unknown[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    // Read once as a report, for its files' names, and once as it is, to write each file whole.
    const names = parseReport(text).testResults.map(({ name }) => name);
    const whole = readAs(Whole, text, "the report").testResults;
    for (const name of new Set(names)) {
      if (seen.has(name)) throw new Error(`${name} is in two of the reports`);
    }
    for (const name of names) seen.add(name);
    testResults.push(...whole);
  }
  return JSON.stringify({ testResults });
}

function slashes(path: string): string {
  return path.replaceAll("\\", "/");
}

/** The file as a path from `root`, or undefined when it is outside it. */
function fromRoot(file: string, root: string): string | undefined {
  const folder = `${slashes(root).replace(/\/+$/, "")}/`;
  return file.toLowerCase().startsWith(folder.toLowerCase())
    ? file.slice(folder.length)
    : undefined;
}

/** Each way to cut a path in two at a slash: the folder before it, and the rest. */
function cuts(file: string): { folder: string; rest: string }[] {
  return [...file.matchAll(/\//g)].map(({ index }) => ({
    folder: file.slice(0, index),
    rest: file.slice(index + 1),
  }));
}

/**
 * How many of `names` each folder places when it is taken for a checkout of the repository: the
 * names whose rest after it is one of the repository's `files`. A folder named as a top-level
 * folder of the repository is left out: `<checkout>/app` is not a checkout, though
 * `app/test/x.test.ts` would read as `test/x.test.ts` from there.
 */
function checkouts(
  names: Iterable<string>,
  files: ReadonlySet<string>,
): Map<string, number> {
  const inside = new Set(
    [...files]
      .filter((file) => file.includes("/"))
      .map((file) => file.slice(0, file.indexOf("/"))),
  );
  const placed = new Map<string, number>();
  for (const name of names) {
    for (const { folder, rest } of cuts(name)) {
      if (!files.has(rest)) continue;
      if (inside.has(folder.slice(folder.lastIndexOf("/") + 1))) continue;
      placed.set(folder, (placed.get(folder) ?? 0) + 1);
    }
  }
  return placed;
}

/**
 * Names the files of a report by their paths in the repository. A file under `root`, the checkout
 * this runs in, is the path from there. Any other was written in another checkout, on this system
 * or another. The report does not say where that was, but its files do: of the folders above a
 * file, it is the one that places the most files of the report. A file whose rest after it is none
 * of `files`, or that two folders place equally well, keeps its whole path.
 */
export function namer(
  report: { readonly testResults: readonly { readonly name: string }[] },
  root: string,
  files: ReadonlySet<string>,
): (name: string) => string {
  const elsewhere = new Set(
    report.testResults
      .map(({ name }) => slashes(name))
      .filter((file) => fromRoot(file, root) === undefined),
  );
  const placed = checkouts(elsewhere, files);
  return (name) => {
    const file = slashes(name);
    const here = fromRoot(file, root);
    if (here !== undefined) return here;
    const [best, second] = cuts(file)
      .map(({ folder, rest }) => ({ rest, count: placed.get(folder) ?? 0 }))
      .toSorted((a, b) => b.count - a.count);
    if (best === undefined || best.count === (second?.count ?? 0)) return file;
    return files.has(best.rest) ? best.rest : file;
  };
}

/**
 * One span for each file that ran a test. A file of the root suite that two projects run is in
 * the report twice and gives two spans. A file whose tests were all skipped gives none.
 * `files` are the paths of the repository's files, to name the files of a report that was written
 * in another checkout than the one at `root`; without them those keep their whole paths.
 */
export function fileSpans(
  report: Report,
  root: string,
  files: ReadonlySet<string> = new Set(),
): FileSpan[] {
  const nameOf = namer(report, root, files);
  const spans: FileSpan[] = [];
  for (const result of report.testResults) {
    const { startTime, endTime } = result;
    if (startTime === undefined || endTime === undefined) continue;
    const ran = result.assertionResults.some(
      ({ status }) => status === "passed" || status === "failed",
    );
    const milliseconds = endTime - startTime;
    if (!ran || !Number.isFinite(milliseconds) || milliseconds <= 0) continue;
    spans.push({
      name: nameOf(result.name),
      seconds: milliseconds / 1000,
    });
  }
  return spans;
}

export function measure(spans: readonly FileSpan[]): Measured {
  let longest = 0;
  let total = 0;
  for (const { seconds } of spans) {
    longest = Math.max(longest, seconds);
    total += seconds;
  }
  return { files: spans.length, longest, total };
}

/** The slowest files first; files of the same span by name, so that the list is the same twice. */
export function slowest(
  spans: readonly FileSpan[],
  count: number = SLOWEST_SHOWN,
): FileSpan[] {
  return spans
    .toSorted((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name))
    .slice(0, count);
}

/** The slowest files, one line each. */
export function slowestLines(spans: readonly FileSpan[]): string[] {
  return slowest(spans).map(
    ({ name, seconds }) =>
      `${seconds.toFixed(1).padStart(7)} s  ${plain(name)}`,
  );
}

/**
 * Why this report cannot be the named suite's, or undefined when it can: the time of another suite
 * is not to be printed as this one's.
 */
export function wrongSuite(suite: Suite, report: Report): string | undefined {
  const names = report.testResults.map(({ name }) => name);
  if (fileSpans(report, "").length === 0) return "no file in it ran a test";
  const browser = names.filter((name) =>
    slashes(name).includes("/test/browser/"),
  ).length;
  if (SUITES[suite].browser && browser < names.length) {
    return "it holds files outside test/browser";
  }
  if (!SUITES[suite].browser && browser > 0) {
    return "it holds files of test/browser";
  }
  return undefined;
}

/**
 * Why this report was not written on the suite's system, or undefined when it was. It cannot tell
 * a CI runner from another machine of the same system.
 */
export function wrongSystem(suite: Suite, report: Report): string | undefined {
  const windows = report.testResults.some(({ name }) =>
    /^[A-Za-z]:[\\/]/.test(name),
  );
  if (SUITES[suite].windows && !windows) return "it was not written on Windows";
  if (!SUITES[suite].windows && windows) return "it was written on Windows";
  return undefined;
}
