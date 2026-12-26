/**
 * Asks for a fix when the nightly run of generated task histories found one that breaks a rule
 * (.github/workflows/histories.yml, docs/quality.md): opens an issue, or comments on the open one.
 *
 *   node quality/history-red.ts <report.json>
 *
 * The report is what Vitest's JSON reporter writes. One that cannot be read, or that names no
 * failed test, asks for nothing and fails: there is no history to give.
 */
import { readFileSync } from "node:fs";
import { askForFix, comment, openIssues, thisRun } from "./fix-issue.ts";
import { historyFound, historyIssue, isHistoryIssue } from "./history-issue.ts";
import { failuresOf } from "./report-failures.ts";

function main([path]: readonly string[]): number {
  if (path === undefined) {
    console.error("usage: node quality/history-red.ts <report.json>");
    return 2;
  }
  const failures = failuresOf(readFileSync(path, "utf8"), process.cwd());
  const failure = failures.find(({ test }) => test !== undefined);
  if (failure === undefined) {
    console.error(`${path} names no failed test`);
    return 1;
  }
  const run = thisRun();
  const open = openIssues().find(isHistoryIssue);
  if (open === undefined) askForFix(historyIssue(failure, run), []);
  else comment(open, historyFound(failure, run));
  return 0;
}

process.exitCode = main(process.argv.slice(2));
