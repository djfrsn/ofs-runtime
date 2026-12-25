/**
 * The issues that ask for a fix of a test file, or of a suite, over its time pin. Time does not stop
 * a change (docs/quality.md, "Time is pinned"), so something else has to come of it: the issue has
 * the label this repository's factory polls, and its text is a request with acceptance criteria.
 */
import { type FixIssue, plain } from "./fix-issue.ts";
import {
  type FileSpan,
  type Suite,
  SUITE_NAMES,
  type SuitePin,
  slowest,
} from "./time-budget.ts";
import { type Spread, spreadText } from "./time-median.ts";

/**
 * The line by which CI finds its own issue or comment for a file in a suite. It is a comment of
 * Markdown, which the forge does not show, so that changing the title or the text leaves it alone.
 */
export function suiteMarker(file: string, suite: string): string {
  return `<!-- over its time limit: ${file} (${suite}) -->`;
}

function fileTitle(file: string, suite: string): string {
  return `Make ${file} fit its time limit (${suite})`;
}

/** Whether the issue is for the file in this suite: it has CI's line for it, or CI's exact title. */
export function saysSuite(
  { title, body }: FixIssue,
  file: string,
  suite: string,
): boolean {
  return (
    body.includes(suiteMarker(file, suite)) || title === fileTitle(file, suite)
  );
}

/** Those of the issues that are for a file, whichever suite each was opened for. */
export function issuesFor<Issue extends FixIssue>(
  file: string,
  issues: readonly Issue[],
): Issue[] {
  return issues.filter((issue) =>
    SUITE_NAMES.some((suite) => saysSuite(issue, file, suite)),
  );
}

/** Where the forge says what a suite took on a change: a pull request runs all but the browser suite. */
function reportOf(suite: Suite): string {
  const summary = `The forge reports the time under "Test time, ${suite}" in the summary of the run`;
  return suite === "browser"
    ? `${summary} of the workflow \`browser\`. A pull request does not start that workflow; once the branch is on the forge, \`gh workflow run browser.yml --ref <branch>\` does.`
    : `${summary} of the workflow \`ci\`, which each push to the pull request starts.`;
}

/** What every one of these issues says of measuring while the work goes on. */
const WHILE_WORKING =
  "While working, compare on one machine: run a file alone as it was and as it is now";

/** A test file, and what it took in the runs that count. */
export interface SlowFile {
  readonly name: string;
  readonly took: Spread;
}

/** The runs a median stands on, one line each. */
function runList({ runs }: Spread): string {
  return runs
    .map(
      ({ url, started, seconds }) =>
        `- ${started}: ${seconds.toFixed(1)} s, ${url}`,
    )
    .join("\n");
}

/** What is written on a file's open issue when the file is over in another suite too. */
export function alsoOver(
  suite: Suite,
  { name, took }: SlowFile,
  pin: SuitePin,
  run: string,
): string {
  return `${suiteMarker(name, suite)}
The test file \`${name}\` is over its limit in the suite \`${suite}\` too: it took ${spreadText(took)}, and one file may take ${pin.fileSeconds} s there. Seen in ${run}. Measure the change for this suite as well.
`;
}

export function fixIssue(
  suite: Suite,
  { name, took }: SlowFile,
  pin: SuitePin,
  run: string,
): FixIssue {
  return {
    title: fileTitle(name, suite),
    body: `${suiteMarker(name, suite)}
In the suite \`${suite}\` the test file \`${name}\` took ${spreadText(took)}, and one file may take ${pin.fileSeconds} s (docs/quality.md, "Time is pinned"). Seen in ${run}. When CI finds the file over its limit in another suite too, it says so in a comment on this issue, with the numbers.

The runs:

${runList(took)}

Find what the time goes to and remove it: setup that is repeated, programs started more often than the cases need, waiting. Where the cases need the time, split the file. The cases stay in that file or in one split from it. Raise no number in \`quality/pins/time.json\`.

${WHILE_WORKING}. Aim for at most three quarters of the old time for the longest file that holds its cases, so that a slow runner does not put it over the limit again. ${reportOf(suite)}

## Acceptance criteria

1. Given the change, when the forge reports the time of the suite, then no file that holds these cases takes longer than the ${pin.fileSeconds} s one file may take.
2. Given every case the slow file held before, when the suite runs on the change, then each still runs, passes and checks what it checked, with none skipped.
3. Given the time limits of this project, when the change lands, then none is higher than before.
`,
  };
}

/** The slowest files, one line each. */
export function slowestLines(spans: readonly FileSpan[]): string[] {
  return slowest(spans).map(
    ({ name, seconds }) =>
      `${seconds.toFixed(1).padStart(7)} s  ${plain(name)}`,
  );
}

/** A file that an open issue asks to make faster, and the addresses of the issues that do. */
export interface WorkedOn {
  readonly name: string;
  readonly urls: readonly string[];
}

function notHere(worked: readonly WorkedOn[]): string {
  if (worked.length === 0) return "";
  const files = worked.map(
    ({ name, urls }) => `- \`${name}\`: ${urls.join(", ")}`,
  );
  return `
These files of the suite are being worked on in open issues of their own, and are not in the list above. Leave them as they are: the suite is over its budget also with none of them over the limit for one file, so the time has to come from the others.

${files.join("\n")}
`;
}

/** The files a suite's issue names. */
export interface SuiteFiles {
  /** The slowest that are this issue's business, one line a file. */
  readonly slow: readonly string[];
  /** The ones that other issues ask to make faster. */
  readonly worked: readonly WorkedOn[];
}

export function suiteTitle(suite: Suite): string {
  return `Make the suite ${suite} fit its time budget`;
}

/** For all files of a suite together. `took` is what they took, added up, in the runs that count. */
export function suiteIssue(
  suite: Suite,
  took: Spread,
  { slow, worked }: SuiteFiles,
  pin: SuitePin,
  run: string,
): FixIssue {
  return {
    title: suiteTitle(suite),
    body: `The files of the suite \`${suite}\` took more time together than they may: ${spreadText(took)}, pinned ${pin.totalSeconds} s (docs/quality.md, "Time is pinned"). Seen in ${run}.

The runs:

${runList(took)}

The slowest files by their median over these runs, from the first test's start to the last test's end:

\`\`\`text
${slow.join("\n")}
\`\`\`
${notHere(worked)}
Find what the time of the slowest files goes to and remove it: setup that is repeated, programs started more often than the cases need, waiting. Where a lower level can hold a case, move it there. Splitting a file does not help here: the sum stays as it is. Raise no number in \`quality/pins/time.json\`.

${WHILE_WORKING}, for each file you change. Aim to save at least a tenth of the budget together, because the forge's runs of the same files differ. ${reportOf(suite)}

## Acceptance criteria

1. Given the change, when the forge reports the time of the suite, then its files added up take no longer than the budget of ${pin.totalSeconds} s.
2. Given everything the suite checked before, when the forge checks the change, then all of it is still checked, in this suite or at a lower level, and passes with nothing skipped.
3. Given the time limits of this project, when the change lands, then none is higher than before.
`,
  };
}
