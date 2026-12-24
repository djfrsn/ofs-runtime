/**
 * What `node quality/time.ts ask` does with the last runs of a suite on main: asks the factory for
 * a fix of what is over its pin. An issue starts a task, so a slow machine must open none: what is
 * held against the pin is the median of ten runs. And one slow file must not start a task for each
 * suite it is slow in (docs/quality.md, "Time is pinned").
 */
import {
  askForFix,
  type ClosedIssue,
  closedIssues,
  comment,
  type OpenIssue,
  openIssues,
  ownComments,
  plain,
  thisRun,
} from "./fix-issue.ts";
import { atLimit, type Suite, type SuitePin } from "./time-budget.ts";
import {
  alsoOver,
  fixIssue,
  issuesFor,
  type SlowFile,
  saysSuite,
  slowestLines,
  suiteIssue,
  suiteMarker,
  suiteTitle,
  type WorkedOn,
} from "./time-issue.ts";
import {
  fileTimes,
  judge,
  type MainRun,
  RUNS_NEEDED,
  type Spread,
  spreadText,
  suiteTimes,
} from "./time-median.ts";

/** The files of the present run, each once. A file that is gone from it is not asked for. */
function presentFiles(runs: readonly MainRun[]): string[] {
  return [...new Set((runs[0]?.spans ?? []).map(({ name }) => name))];
}

/** The files that an open issue asks to make faster. */
function workedOn(
  files: readonly string[],
  open: readonly OpenIssue[],
): WorkedOn[] {
  return files
    .map((name) => ({
      name,
      urls: issuesFor(name, open).map(({ url }) => url),
    }))
    .filter(({ urls }) => urls.length > 0);
}

/** Whether the file's open issues, or what CI wrote under them, say it is over in this suite. */
function alreadySaid(
  file: string,
  suite: Suite,
  issues: readonly OpenIssue[],
): boolean {
  if (issues.some((issue) => saysSuite(issue, file, suite))) return true;
  const line = suiteMarker(file, suite);
  return issues.some((issue) =>
    ownComments(issue).some((text) => text.includes(line)),
  );
}

/**
 * For each file over its pin that has an open issue: a comment there, once for this suite. For the
 * slowest file, when it has none: an issue. Gives the issues that are open after that.
 */
function askForFiles(
  suite: Suite,
  over: readonly SlowFile[],
  pin: SuitePin,
  before: readonly OpenIssue[],
): readonly OpenIssue[] {
  let open = before;
  for (const file of over) {
    const issues = issuesFor(file.name, open);
    const [issue] = issues;
    if (issue === undefined) {
      if (file === over[0]) {
        open = askForFix(fixIssue(suite, file, pin, thisRun()), open);
      }
    } else if (alreadySaid(file.name, suite, issues)) {
      console.log(`Already asked: ${file.name} in ${suite}, ${issue.url}`);
    } else {
      comment(issue, alsoOver(suite, file, pin, thisRun()));
    }
  }
  return open;
}

function sayTooFew(subject: string, count: number): void {
  console.log(
    `No issue for ${subject}: ${count} runs of main count, and it takes ${RUNS_NEEDED}`,
  );
}

/** The files whose median is over the limit for one file, the slowest first. */
function filesOver(
  runs: readonly MainRun[],
  pin: SuitePin,
  closed: readonly ClosedIssue[],
): SlowFile[] {
  const slow: SlowFile[] = [];
  for (const name of presentFiles(runs)) {
    const times = fileTimes(name, runs);
    const asked = issuesFor(name, closed).map(({ closed_at }) => closed_at);
    const { count, over, spread } = judge(times, asked, pin.fileSeconds);
    if (over && spread !== undefined) {
      slow.push({ name, took: spread });
    } else if (
      count < RUNS_NEEDED &&
      (times[0]?.seconds ?? 0) > pin.fileSeconds
    ) {
      sayTooFew(`${name}, over its limit in this run`, count);
    }
  }
  return slow.toSorted(
    (a, b) => b.took.median - a.took.median || a.name.localeCompare(b.name),
  );
}

/** The files of a run whose own issue was closed after it started: the run is from before the fix. */
function fixedSince(
  { started, spans }: MainRun,
  closed: readonly ClosedIssue[],
): string[] {
  const later = closed.filter(
    ({ closed_at }) => Date.parse(closed_at) >= Date.parse(started),
  );
  return spans
    .map(({ name }) => name)
    .filter((name) => issuesFor(name, later).length > 0);
}

/**
 * For a suite over its whole time: an issue, unless files with issues of their own account for it.
 * Those are the files with an open issue, and in each run the ones that were fixed after it.
 */
function askForSuite(
  suite: Suite,
  took: Spread,
  runs: readonly MainRun[],
  pin: SuitePin,
  issues: { open: readonly OpenIssue[]; closed: readonly ClosedIssue[] },
): void {
  const files = presentFiles(runs);
  const worked = workedOn(files, issues.open);
  const names = new Set(worked.map(({ name }) => name));
  const held = new Set(names);
  const without = runs.map((run) => {
    const limited = new Set([...names, ...fixedSince(run, issues.closed)]);
    for (const name of limited) held.add(name);
    return { ...run, spans: atLimit(run.spans, limited, pin) };
  });
  if (!judge(suiteTimes(without), [], pin.totalSeconds).over) {
    console.log(
      `No issue for the suite ${suite} (${spreadText(took)}, pinned ${pin.totalSeconds} s): it is inside its budget with the files that have an open issue, or had one closed after a run, at their limit: ${[...held].join(", ")}`,
    );
    return;
  }
  const others = files
    .filter((name) => !names.has(name))
    .map((name) => {
      const { spread } = judge(fileTimes(name, runs), [], pin.fileSeconds);
      return { name, seconds: spread?.median ?? 0 };
    });
  const slow = slowestLines(others);
  const issue = suiteIssue(suite, took, { slow, worked }, pin, thisRun());
  askForFix(issue, issues.open);
}

/** `measured` are the last runs of main that measured the suite, the present one first. */
export function askForTime(
  suite: Suite,
  measured: readonly MainRun[],
  pin: SuitePin,
): void {
  const runs = measured.map((run) => ({
    ...run,
    spans: run.spans.map((span) => ({ ...span, name: plain(span.name) })),
  }));
  const [oldest] = runs.map(({ started }) => started).toSorted();
  // An issue closed before the oldest of the runs leaves every one of them to count.
  const closed = oldest === undefined ? [] : closedIssues(oldest);
  const asked = closed
    .filter(({ title }) => title === suiteTitle(suite))
    .map(({ closed_at }) => closed_at);
  const total = judge(suiteTimes(runs), asked, pin.totalSeconds);
  if (total.spread !== undefined) {
    console.log(
      `The suite ${suite} took ${spreadText(total.spread)}, pinned ${pin.totalSeconds} s`,
    );
  }
  if (total.count < RUNS_NEEDED) {
    sayTooFew(`the suite ${suite}`, total.count);
  }
  const files = filesOver(runs, pin, closed);
  if (files.length === 0 && !total.over) return;
  const open = askForFiles(suite, files, pin, openIssues());
  if (total.over && total.spread !== undefined) {
    askForSuite(suite, total.spread, runs, pin, { open, closed });
  }
}
