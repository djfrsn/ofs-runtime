/**
 * The issues that ask for a fix of a test file, or of a suite, over its time pin. Time does not stop
 * a change (docs/quality.md, "Time is pinned"), so something else has to come of it: the issue has
 * the label this repository's factory polls, and its text is a request with acceptance criteria.
 */
import type { FileSpan, Suite, SuitePin } from "./time-budget.ts";

/** The label the factory polls (factory/poll/issues.mjs). */
export const FIX_LABEL = "factory";

export interface FixIssue {
  title: string;
  body: string;
}

/** The title is the same for every run that finds the file slow, so that it is asked for once. */
export function fixIssue(
  suite: Suite,
  { name, seconds }: FileSpan,
  pin: SuitePin,
  run: string,
): FixIssue {
  return {
    title: `Make ${name} fit its time limit (${suite})`,
    body: `The test file \`${name}\` took ${seconds.toFixed(1)} s in the suite \`${suite}\`, and one file may take ${pin.fileSeconds} s (docs/quality.md, "Time is pinned"). Seen in ${run}.

Find what the time goes to and remove it: setup that is repeated, programs started more often than the cases need, waiting. Where the cases need the time, split the file.

## Acceptance criteria

1. Given every case that was in \`${name}\` before the change, when the tests run, then each still runs and passes, in that file or in one split from it, with none skipped and no assertion weakened.
2. Given one machine, when the file as it was and each file that now holds its cases are run alone, then the longest of them takes at most three quarters of the time the old file took.
3. Given \`quality/pins/time.json\`, then no number in it is higher than before.
`,
  };
}

/** For all files of a suite together. `total` says what they took, `slow` is one line a file. */
export function suiteIssue(
  suite: Suite,
  total: string,
  slow: readonly string[],
  pin: SuitePin,
  run: string,
): FixIssue {
  return {
    title: `Make the suite ${suite} fit its time budget`,
    body: `The files of the suite \`${suite}\` took more time together than they may: ${total} (docs/quality.md, "Time is pinned"). Seen in ${run}.

The slowest files of that run, from the first test's start to the last test's end:

\`\`\`text
${slow.join("\n")}
\`\`\`

Find what the time of the slowest files goes to and remove it: setup that is repeated, programs started more often than the cases need, waiting. Where a lower level can hold a case, move it there. Splitting a file does not help here: the sum stays as it is.

## Acceptance criteria

1. Given every case that was in a changed test file before the change, when the tests run, then what it checked is still checked, in that file or at a lower level, with none skipped and no assertion weakened.
2. Given one machine, when each changed file is run alone before and after the change, then together they save at least a tenth of the suite's budget of ${pin.totalSeconds} s.
3. Given \`quality/pins/time.json\`, then no number in it is higher than before.
`,
  };
}

/** Whether an open issue already asks for this. */
export function alreadyAsked(
  issue: FixIssue,
  open: readonly { title: string }[],
): boolean {
  return open.some(({ title }) => title === issue.title);
}
