/**
 * What the nightly run of generated task histories asks for when one breaks a rule
 * (docs/quality.md, "A generated test"): an issue with the label this repository's factory polls,
 * so its text is a request with acceptance criteria. Pure functions; quality/history-red.ts reads
 * the forge and writes to it.
 */
import { type FixIssue, plain } from "./fix-issue.ts";
import type { Failure } from "./report-failures.ts";

const TITLE = "Mend the rule that a generated task history broke";
/** The line by which CI finds its own issue again. The forge does not show it. */
const MARK = "<!-- a generated task history broke a rule -->";
const AGAIN = /^Play it again: (.+)$/m;

export const isHistoryIssue = ({ title, body }: FixIssue): boolean =>
  body.includes(MARK) || title === TITLE;

/** What was found, each line marked as text whatever it looks like, and how to play it again. */
export function historyFound({ message }: Failure, run: string): string {
  const [told = ""] = message.split(/\n\s+at /);
  const again = AGAIN.exec(told)?.[1];
  const lines = told
    .split("\n")
    .filter((line) => !AGAIN.test(line))
    .map((line) => `| ${plain(line)}`);
  const parts = [`Seen in ${run}:`, ["```text", ...lines, "```"].join("\n")];
  if (again !== undefined)
    parts.push(
      "Play exactly that one again:",
      ["```sh", plain(again), "```"].join("\n"),
    );
  return parts.join("\n\n");
}

export function historyIssue(failure: Failure, run: string): FixIssue {
  return {
    title: TITLE,
    body: `${MARK}
Every night new histories of a task are made up and played against the runtime (docs/quality.md, "A generated test"). One broke a rule that must always hold. The run is not a required check, so changes go on landing meanwhile.

${historyFound(failure, run)}

Find the cause in the runtime and mend it there. Loosen no rule in \`test/exec/task-history.ts\` or \`task-history-data.ts\` and take nothing out of what is made up. Write the history out as a plain test beside the others in \`test/exec/task-history.test.ts\`, from the line "As data", and see it fail without the change. A comment on this issue is another night's find, which may have another cause.

## Acceptance criteria

1. Given the history above, when it is played on the change, then every rule holds from its first step to its last.
2. Given a later change that brings the fault back, when it is checked before it lands, then it is refused.
3. Given everything a generated history is held to, when the change lands, then each rule is as strict as before.
`,
  };
}
