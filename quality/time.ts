/**
 * The command of the time budget (see time-budget.ts and docs/quality.md, "Time is pinned").
 *
 *   node quality/time.ts report <report.json>              what the files took; fails nothing on time
 *   node quality/time.ts check <suite> <report.json>       warns of a suite or a file over its pin; fails on no report
 *   node quality/time.ts ask <suite> <report.json>         asks for a fix of what is over its pin in the median of ten runs of main (time-ask.ts)
 *   node quality/time.ts lower <suite> <report.json>...    lowers the suite's pins; never raises
 *   node quality/time.ts merge <out.json> <report.json>... the reports of a run's shards as one
 *   node quality/time.ts weights <report.json>             what deals the report's suite to runners
 *   node quality/time.ts jobs                              warns of the jobs of this run that came close to their ceiling (time-jobs.ts)
 *
 * A report is what Vitest's JSON reporter writes. The suites are gate-linux, gate-windows and
 * browser; their pins are measurements of CI's runners, so only CI checks them. The page's tests
 * have weights and no pins.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { plain } from "./fix-issue.ts";
import { askForTime } from "./time-ask.ts";
import {
  type FileSpan,
  fileSpans,
  isSuite,
  LOWER_NEEDS,
  lowerPin,
  measure,
  mergeReports,
  type OverBudget,
  overBudget,
  parsePins,
  parseReport,
  type Report,
  SUITE_NAMES,
  type Suite,
  type SuitePin,
  type TimePins,
  wrongSuite,
  wrongSystem,
} from "./time-budget.ts";
import { lastRuns, reason } from "./time-history.ts";
import { slowestLines } from "./time-issue.ts";
import { CLOSE, closeToCeiling, jobsOfThisRun } from "./time-jobs.ts";
import { RUNS_NEEDED } from "./time-median.ts";

const PIN_FILE = join("quality", "pins", "time.json");
/** The page's tests on each system: dealt to runners by weights, and held to no pin. */
type PageSuite = "app-linux" | "app-windows";
/** Where the weights of each suite are: the times its files took on that suite's runners. */
const WEIGHT_FILES = {
  browser: join("test", "browser", "weights.json"),
  "gate-linux": join("test", "weights", "linux.json"),
  "gate-windows": join("test", "weights", "windows.json"),
  "app-linux": join("test", "weights", "app-linux.json"),
  "app-windows": join("test", "weights", "app-windows.json"),
} satisfies Record<Suite | PageSuite, string>;
const USAGE =
  "usage: node quality/time.ts report <report.json> | check <suite> <report.json> | ask <suite> <report.json> | lower <suite> <report.json>... | merge <out.json> <report.json>... | weights <report.json> | jobs";

function readReport(path: string): Report {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error(`no report at ${path}: the tests wrote none`);
  }
  return parseReport(text);
}

/** The files git tracks here, as paths from the root. */
function repositoryFiles(): ReadonlySet<string> {
  const listed = execFileSync("git", ["ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return new Set(listed.split("\0").filter((path) => path !== ""));
}

/** What each file took, by its path in this repository wherever the report was written. */
function spansOf(read: Report): FileSpan[] {
  return fileSpans(read, process.cwd(), repositoryFiles());
}

function readPins(): TimePins {
  return parsePins(readFileSync(PIN_FILE, "utf8"));
}

function suiteOf(name: string | undefined): Suite {
  if (name === undefined || !isSuite(name)) {
    throw new Error(
      `unknown suite ${name ?? ""}; the suites are ${SUITE_NAMES.join(", ")}`,
    );
  }
  return name;
}

function pinned(seconds: number | undefined): string {
  return seconds === undefined ? "" : `, pinned ${seconds} s`;
}

function describe(spans: readonly FileSpan[], pin?: SuitePin): string[] {
  const { files, fileSeconds, totalSeconds } = measure(spans);
  return [
    `Files that ran a test: ${files}`,
    `Longest file: ${fileSeconds.toFixed(1)} s${pinned(pin?.fileSeconds)}`,
    `All files added up: ${totalSeconds.toFixed(1)} s${pinned(pin?.totalSeconds)}`,
  ];
}

function fileLine({ name, seconds }: FileSpan, pin: SuitePin): string {
  return `${plain(name)}: ${seconds.toFixed(1)} s, one file is pinned at ${pin.fileSeconds} s`;
}

function print(
  title: string,
  spans: readonly FileSpan[],
  pin?: SuitePin,
): void {
  console.log(title);
  for (const line of describe(spans, pin)) console.log(`  ${line}`);
  console.log("  Slowest files, first test start to last test end:");
  for (const line of slowestLines(spans)) console.log(`  ${line}`);
}

/** Adds the lines to the summary of the job, where there is one. */
function writeSummary(lines: readonly string[]): void {
  const path = process.env["GITHUB_STEP_SUMMARY"];
  if (path === undefined || path === "") return;
  appendFileSync(path, `${lines.join("\n")}\n`);
}

function summarize(
  title: string,
  spans: readonly FileSpan[],
  pin: SuitePin,
  over: OverBudget,
): void {
  writeSummary([
    `## ${title}`,
    "",
    over.total === undefined
      ? "Inside the time budget."
      : "**Over the time budget.**",
    ...over.files.map((file) => `- ${fileLine(file, pin)}`),
    "",
    ...describe(spans, pin).map((line) => `- ${line}`),
    "",
    "Slowest files, first test start to last test end:",
    "",
    "```text",
    ...slowestLines(spans),
    "```",
    "",
  ]);
}

function report(path: string | undefined): number {
  if (path === undefined) throw new Error(USAGE);
  print(`Test time of ${path}`, spansOf(readReport(path)));
  return 0;
}

function suiteReport(suite: Suite, path: string): Report {
  const read = readReport(path);
  const wrong = wrongSuite(suite, read);
  if (wrong !== undefined) {
    throw new Error(`${path} is not a report of ${suite}: ${wrong}`);
  }
  return read;
}

function check(name: string | undefined, path: string | undefined): number {
  const suite = suiteOf(name);
  if (path === undefined) throw new Error(USAGE);
  const pin = readPins().suites[suite];
  const spans = spansOf(suiteReport(suite, path));
  const over = overBudget(spans, pin);
  const title = `Test time, ${suite}`;
  print(title, spans, pin);
  summarize(title, spans, pin, over);
  // Time stops no change: on main, `ask` opens the issue for what is over in the median of ten.
  const alone = `One run opens no issue, only the median of ${RUNS_NEEDED} runs of main does`;
  for (const file of over.files) {
    console.log(`::warning title=${title}::${fileLine(file, pin)}. ${alone}`);
  }
  if (over.total !== undefined) {
    console.log(
      `::warning title=${title}::the suite is over its time budget: ${over.total}. ${alone} (docs/quality.md, "Time is pinned")`,
    );
  }
  return 0;
}

/** What cannot be read, or written on the forge, is named and fails nothing: a later run asks again. */
async function ask(
  name: string | undefined,
  path: string | undefined,
): Promise<number> {
  const suite = suiteOf(name);
  if (path === undefined) throw new Error(USAGE);
  const pin = readPins().suites[suite];
  const read = (file: string) => spansOf(suiteReport(suite, file));
  const title = `Asking for test time, ${suite}`;
  try {
    const began = performance.now();
    const { runs, leftOut } = await lastRuns(suite, read(path), read);
    const seconds = ((performance.now() - began) / 1000).toFixed(1);
    const lines = [
      `Read the reports of ${runs.length} runs of main in ${seconds} s`,
      ...leftOut.map((what) => `Left out: ${what}`),
    ];
    for (const line of lines) console.log(line);
    writeSummary([`## ${title}`, "", ...lines.map((line) => `- ${line}`), ""]);
    askForTime(suite, runs, pin);
  } catch (error) {
    const stopped = `stopped: ${reason(error)}`;
    console.log(`::warning title=${title}::${stopped}`);
    writeSummary([`- ${title}, ${stopped}`, ""]);
  }
  return 0;
}

function lower(name: string | undefined, paths: readonly string[]): number {
  const suite = suiteOf(name);
  if (paths.length < LOWER_NEEDS) {
    throw new Error(
      `lower needs the reports of at least ${LOWER_NEEDS} runs of ${suite} on CI, and got ${paths.length}: one fast run would pin what the next cannot meet`,
    );
  }
  const pins = readPins();
  const before = pins.suites[suite];
  const runs = paths.map((path) => {
    const read = suiteReport(suite, path);
    const wrong = wrongSystem(suite, read);
    if (wrong !== undefined) {
      throw new Error(`${path} cannot lower the pins of ${suite}: ${wrong}`);
    }
    return measure(spansOf(read));
  });
  const after = lowerPin(before, runs);
  const next: TimePins = {
    ...pins,
    suites: { ...pins.suites, [suite]: after },
  };
  writeFileSync(PIN_FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(
    `${suite}: one file ${before.fileSeconds} s -> ${after.fileSeconds} s, all files ${before.totalSeconds} s -> ${after.totalSeconds} s`,
  );
  return 0;
}

/** Writes the reports of a run's shards as one. A shard that wrote none is left out, and named. */
function merge(out: string | undefined, paths: readonly string[]): number {
  if (out === undefined) throw new Error(USAGE);
  const texts: string[] = [];
  for (const path of paths) {
    try {
      texts.push(readFileSync(path, "utf8"));
    } catch {
      console.error(`no report at ${path}`);
    }
  }
  if (texts.length === 0) {
    throw new Error("no report to merge: the shards wrote none");
  }
  writeFileSync(out, `${mergeReports(texts)}\n`);
  console.log(`${out}: the reports of ${texts.length} shards`);
  return 0;
}

/**
 * The suite a report of a whole run is of: the browser suite, or the page's or the root's on its
 * system. `spans` are the report's.
 */
function suiteOfReport(
  read: Report,
  spans: readonly FileSpan[],
): Suite | PageSuite {
  if (wrongSuite("browser", read) === undefined) return "browser";
  const windows = wrongSystem("gate-windows", read) === undefined;
  if (spans.length > 0 && spans.every(({ name }) => name.startsWith("app/")))
    return windows ? "app-windows" : "app-linux";
  return windows ? "gate-windows" : "gate-linux";
}

/**
 * Writes what each file of a suite took, in whole seconds, for dealing the files to CI's runners
 * (test/helpers/shards-by-time.ts). From a report of the whole suite on CI; which suite, the
 * report says. A file that two projects ran weighs what both runs took. A file that this
 * repository does not hold (removed since that run) is left out, and named.
 */
function weights(path: string | undefined): number {
  if (path === undefined) throw new Error(USAGE);
  const read = readReport(path);
  const spans = spansOf(read);
  const suite = suiteOfReport(read, spans);
  if (isSuite(suite)) suiteReport(suite, path);
  const known = repositoryFiles();
  const took = new Map<string, number>();
  for (const { name, seconds } of spans) {
    if (!known.has(name)) {
      console.error(`left out, not a file of this repository: ${plain(name)}`);
      continue;
    }
    took.set(name, (took.get(name) ?? 0) + seconds);
  }
  const seconds: Record<string, number> = {};
  for (const file of [...took.keys()].toSorted((a, b) => a.localeCompare(b))) {
    seconds[file] = Math.ceil(took.get(file) ?? 0);
  }
  const out = WEIGHT_FILES[suite];
  writeFileSync(out, `${JSON.stringify(seconds, null, 2)}\n`);
  console.log(`${out}: ${took.size} files of ${suite}`);
  return 0;
}

/** What came close to its ceiling is a warning of the run and a line of the job's summary. */
function jobs(): number {
  const title = "Jobs close to their ceiling";
  const share = `${CLOSE * 100}%`;
  try {
    const close = closeToCeiling(jobsOfThisRun(), readPins().jobs);
    for (const line of close) console.log(`::warning title=${title}::${line}`);
    const none = `No job that has ended used more than ${share} of its ceiling.`;
    if (close.length === 0) console.log(none);
    const lines = close.length === 0 ? [none] : close.map((job) => `- ${job}`);
    writeSummary([`## ${title}`, "", ...lines, ""]);
  } catch (error) {
    const stopped = `stopped: ${reason(error)}`;
    console.log(`::warning title=${title}::${stopped}`);
    writeSummary([`## ${title}`, "", `- ${stopped}`, ""]);
  }
  return 0;
}

async function main(args: readonly string[]): Promise<number> {
  const [command, first, ...rest] = args;
  try {
    if (command === "report") return report(first);
    if (command === "check") return check(first, rest[0]);
    if (command === "ask") return await ask(first, rest[0]);
    if (command === "lower") return lower(first, rest);
    if (command === "merge") return merge(first, rest);
    if (command === "weights") return weights(first);
    if (command === "jobs") return jobs();
    console.error(USAGE);
    return 2;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

process.exitCode = await main(process.argv.slice(2));
