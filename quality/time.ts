/**
 * The command of the time budget (see time-budget.ts and docs/quality.md, "Time is pinned").
 *
 *   node quality/time.ts report <report.json>              what the files took; fails nothing on time
 *   node quality/time.ts check <suite> <report.json>       warns of a suite or a file over its pin; fails on no report
 *   node quality/time.ts ask <suite> <report.json>         opens an issue for the slowest file, and for the suite, over its pin
 *   node quality/time.ts lower <suite> <report.json>...    lowers the suite's pins; never raises
 *   node quality/time.ts merge <out.json> <report.json>... the reports of a run's shards as one
 *   node quality/time.ts weights <report.json>             what deals the report's suite to runners
 *
 * A report is what Vitest's JSON reporter writes. The suites are gate-linux, gate-windows and
 * browser; their pins are measurements of CI's runners, so only CI checks them.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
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
  slowest,
  type TimePins,
  wrongSuite,
  wrongSystem,
} from "./time-budget.ts";
import {
  alreadyAsked,
  FIX_LABEL,
  type FixIssue,
  fixIssue,
  suiteIssue,
} from "./time-issue.ts";

const PIN_FILE = join("quality", "pins", "time.json");
/** Where the weights of each suite are: the times its files took on that suite's runners. */
const WEIGHT_FILES = {
  browser: join("test", "browser", "weights.json"),
  "gate-linux": join("test", "weights", "linux.json"),
  "gate-windows": join("test", "weights", "windows.json"),
} satisfies Record<Suite, string>;
const USAGE =
  "usage: node quality/time.ts report <report.json> | check <suite> <report.json> | ask <suite> <report.json> | lower <suite> <report.json>... | merge <out.json> <report.json>... | weights <report.json>";

const titlesSchema = z.array(z.object({ title: z.string() }));

function readReport(path: string): Report {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error(`no report at ${path}: the tests wrote none`);
  }
  return parseReport(text);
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

/** A file name as text for a log line or a Markdown code span: no control character, no backtick. */
function plain(name: string): string {
  return [...name]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
      return control || character === "`" ? " " : character;
    })
    .join("");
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

function slowestLines(spans: readonly FileSpan[]): string[] {
  return slowest(spans).map(
    ({ name, seconds }) =>
      `${seconds.toFixed(1).padStart(7)} s  ${plain(name)}`,
  );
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

function summarize(
  title: string,
  spans: readonly FileSpan[],
  pin: SuitePin,
  over: OverBudget,
): void {
  const path = process.env["GITHUB_STEP_SUMMARY"];
  if (path === undefined || path === "") return;
  const lines = [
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
  ];
  appendFileSync(path, `${lines.join("\n")}\n`);
}

function report(path: string | undefined): number {
  if (path === undefined) throw new Error(USAGE);
  print(`Test time of ${path}`, fileSpans(readReport(path), process.cwd()));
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
  const spans = fileSpans(suiteReport(suite, path), process.cwd());
  const over = overBudget(spans, pin);
  const title = `Test time, ${suite}`;
  print(title, spans, pin);
  summarize(title, spans, pin, over);
  // Time stops no change: `ask` opens the issue for what is over where a change is landing.
  for (const file of over.files) {
    console.log(`::warning title=${title}::${fileLine(file, pin)}`);
  }
  if (over.total !== undefined) {
    console.log(
      `::warning title=${title}::the suite is over its time budget: ${over.total} (docs/quality.md, "Time is pinned")`,
    );
  }
  return 0;
}

function gh(...args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf8" });
}

/**
 * Asks for a fix of the slowest file over its pin, and of the suite when all its files together
 * are: at most one issue of each a run, and none while one is open for the same. An issue starts a
 * task, so a run on a slow machine must not open ten.
 */
function ask(name: string | undefined, path: string | undefined): number {
  const suite = suiteOf(name);
  if (path === undefined) throw new Error(USAGE);
  const pin = readPins().suites[suite];
  const spans = fileSpans(suiteReport(suite, path), process.cwd());
  const over = overBudget(spans, pin);
  const run = process.env["RUN_URL"] ?? "a run of CI";
  const issues: FixIssue[] = [];
  const [slow] = over.files;
  if (slow !== undefined) {
    const file = { ...slow, name: plain(slow.name) };
    issues.push(fixIssue(suite, file, pin, run));
  }
  if (over.total !== undefined) {
    issues.push(suiteIssue(suite, over.total, slowestLines(spans), pin, run));
  }
  if (issues.length === 0) return 0;
  const query = `issue list --state open --label ${FIX_LABEL} --limit 200 --json title`;
  const listed = gh(...query.split(" "));
  const open = titlesSchema.parse(JSON.parse(listed));
  for (const issue of issues) {
    if (alreadyAsked(issue, open)) {
      console.log(`Already asked: ${issue.title}`);
      continue;
    }
    const args = ["--title", issue.title, "--body", issue.body];
    console.log(gh("issue", "create", "--label", FIX_LABEL, ...args).trim());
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
    return measure(fileSpans(read, process.cwd()));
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

/** The suite a report of a whole run is of: the browser suite, or the root suite on its system. */
function suiteOfReport(read: Report): Suite {
  if (wrongSuite("browser", read) === undefined) return "browser";
  return wrongSystem("gate-windows", read) === undefined
    ? "gate-windows"
    : "gate-linux";
}

/**
 * Writes what each file of a suite took, in whole seconds, for dealing the files to CI's runners
 * (test/helpers/shards-by-time.ts). From a report of the whole suite on CI; which suite, the
 * report says. A file that two projects ran weighs what both runs took.
 */
function weights(path: string | undefined): number {
  if (path === undefined) throw new Error(USAGE);
  const read = readReport(path);
  const suite = suiteOfReport(read);
  const spans = fileSpans(suiteReport(suite, path), process.cwd());
  const took = new Map<string, number>();
  for (const { name, seconds } of spans) {
    const file = name.replace(/^.*?\/(?=test\/)/, "");
    took.set(file, (took.get(file) ?? 0) + seconds);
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

function main(args: readonly string[]): number {
  const [command, first, ...rest] = args;
  try {
    if (command === "report") return report(first);
    if (command === "check") return check(first, rest[0]);
    if (command === "ask") return ask(first, rest[0]);
    if (command === "lower") return lower(first, rest);
    if (command === "merge") return merge(first, rest);
    if (command === "weights") return weights(first);
    console.error(USAGE);
    return 2;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
