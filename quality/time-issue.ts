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

Find what the time goes to and remove it: setup that is repeated, programs started more often than the cases need, waiting. Where the cases need the time, split the file.

## Acceptance criteria

1. Given every case that was in \`${name}\` before the change, when the tests run, then each still runs and passes, in that file or in one split from it, with none skipped and no assertion weakened.
2. Given one machine, when the file as it was and each file that now holds its cases are run alone, then the longest of them takes at most three quarters of the time the old file took.
3. Given \`quality/pins/time.json\`, then no number in it is higher than before.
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
Find what the time of the slowest files goes to and remove it: setup that is repeated, programs started more often than the cases need, waiting. Where a lower level can hold a case, move it there. Splitting a file does not help here: the sum stays as it is.

## Acceptance criteria

1. Given every case that was in a changed test file before the change, when the tests run, then what it checked is still checked, in that file or at a lower level, with none skipped and no assertion weakened.
2. Given one machine, when each changed file is run alone before and after the change, then together they save at least a tenth of the suite's budget of ${pin.totalSeconds} s.
3. Given \`quality/pins/time.json\`, then no number in it is higher than before.
`,
  };
}
