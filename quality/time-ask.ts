/**
 * What `node quality/time.ts ask` does with a suite's report: asks the factory for a fix of what is
 * over its pin. An issue starts a task, so a run on a slow machine must not open ten, and one slow
 * file must not start a task for each suite it is slow in (docs/quality.md, "Time is pinned").
 */
import {
  askForFix,
  comment,
  type OpenIssue,
  openIssues,
  ownComments,
  plain,
  thisRun,
} from "./fix-issue.ts";
import {
  atLimit,
  type FileSpan,
  overBudget,
  type Suite,
  type SuitePin,
} from "./time-budget.ts";
import {
  alsoOver,
  fixIssue,
  issuesFor,
  saysSuite,
  slowestLines,
  suiteIssue,
  suiteMarker,
  type WorkedOn,
} from "./time-issue.ts";

/** The files of the report that an open issue asks to make faster, each once. */
function workedOn(
  spans: readonly FileSpan[],
  open: readonly OpenIssue[],
): WorkedOn[] {
  return [...new Set(spans.map(({ name }) => name))]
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
  over: readonly FileSpan[],
  pin: SuitePin,
  before: readonly OpenIssue[],
): readonly OpenIssue[] {
  let open = before;
  const seen = new Set<string>();
  for (const file of over) {
    // A file that two projects ran is in the report twice; its slower run comes first.
    if (seen.has(file.name)) continue;
    seen.add(file.name);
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

/** For a suite over its whole time: an issue, unless its files with open issues account for it. */
function askForSuite(
  suite: Suite,
  total: string,
  spans: readonly FileSpan[],
  pin: SuitePin,
  open: readonly OpenIssue[],
): void {
  const worked = workedOn(spans, open);
  const names = new Set(worked.map(({ name }) => name));
  if (overBudget(atLimit(spans, names, pin), pin).total === undefined) {
    console.log(
      `No issue for the suite ${suite} (${total}): it is inside its budget with the files that have an open issue at their limit: ${[...names].join(", ")}`,
    );
    return;
  }
  const slow = slowestLines(spans.filter(({ name }) => !names.has(name)));
  askForFix(suiteIssue(suite, total, { slow, worked }, pin, thisRun()), open);
}

export function askForTime(
  suite: Suite,
  report: readonly FileSpan[],
  pin: SuitePin,
): void {
  const spans = report.map((span) => ({ ...span, name: plain(span.name) }));
  const over = overBudget(spans, pin);
  if (over.files.length === 0 && over.total === undefined) return;
  const open = askForFiles(suite, over.files, pin, openIssues());
  if (over.total !== undefined) {
    askForSuite(suite, over.total, spans, pin, open);
  }
}
