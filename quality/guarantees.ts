/**
 * What becomes of a run of this repository's guarantees (docs/stress.md).
 *
 *   node quality/guarantees.ts summary <report.json>   writes the findings to the summary of the job
 *   node quality/guarantees.ts ask <report.json>       opens an issue for each broken guarantee
 *
 * A report is what `node guarantees/check.mjs --json` printed. A guarantee that could not be
 * measured gets no issue: it says nothing about the runtime, and it fails the run.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { askForFixes, plain, thisRun } from "./fix-issue.ts";
import {
  guaranteeIssue,
  type GuaranteeReport,
  parseGuaranteeReport,
} from "./guarantee-issue.ts";

const USAGE = "usage: node quality/guarantees.ts summary|ask <report.json>";

function summary({ findings, errors }: GuaranteeReport): void {
  const lines = [
    "## Guarantees",
    "",
    ...errors.map((error) => `- ${plain(error)}`),
    ...findings.map(
      ({ id, status, message }) =>
        `- **${status}** ${id}: \`${plain(message)}\``,
    ),
    "",
  ].join("\n");
  console.log(lines);
  const path = process.env["GITHUB_STEP_SUMMARY"];
  if (path !== undefined && path !== "") appendFileSync(path, `${lines}\n`);
}

function ask({ findings }: GuaranteeReport): void {
  const run = thisRun();
  askForFixes(
    findings
      .filter(({ status }) => status === "broken")
      .map((finding) => guaranteeIssue(finding, run)),
  );
}

function main([command, path]: readonly string[]): number {
  const act = { summary, ask }[command ?? ""];
  if (act === undefined || path === undefined) {
    console.error(USAGE);
    return 2;
  }
  act(parseGuaranteeReport(readFileSync(path, "utf8")));
  return 0;
}

process.exitCode = main(process.argv.slice(2));
