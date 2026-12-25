/**
 * What becomes of a run of the browser suite on main (docs/quality.md, "The browser suite runs after
 * the merge"). .github/workflows/browser.yml calls it at the end of the run.
 *
 *   node quality/browser-red.ts red <report.json>   opens the issue, or comments on the open one
 *   node quality/browser-red.ts green               closes the open issue
 *
 * The report is what Vitest's JSON reporter writes; without a readable one the issue names no test.
 * Its text reaches `gh` as an argument of a program that is started without a shell.
 */
import { readFileSync } from "node:fs";
import type { z } from "zod";
import {
  BROWSER_TITLE,
  BrowserIssue,
  BrowserRun,
  type Colour,
  type Decision,
  decide,
  type Failure,
  failuresOf,
} from "./browser-issue.ts";
import { askForFix, comment, FIX_LABEL, gh, WORKFLOW } from "./fix-issue.ts";

const USAGE = "usage: node quality/browser-red.ts red <report.json> | green";
/** How many runs of main are read to find where a red stretch began. */
const LISTED = 100;

/** The values that `gh api` prints for a `--jq` filter that gives one object a line. */
function listed<T>(schema: z.ZodType<T>, path: string, filter: string): T[] {
  return gh("api", path, "--jq", filter)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => schema.parse(JSON.parse(line)));
}

function runsOfMain(): BrowserRun[] {
  return listed(
    BrowserRun,
    `repos/{owner}/{repo}/actions/workflows/browser.yml/runs?branch=main&per_page=${LISTED}`,
    ".workflow_runs[] | {id, event, conclusion, head_sha, created_at, html_url}",
  );
}

/** CI's own issues with the title: anyone can open one that is called the same. */
function openIssues(): BrowserIssue[] {
  const creator = encodeURIComponent(WORKFLOW);
  return listed(
    BrowserIssue,
    `repos/{owner}/{repo}/issues?state=open&creator=${creator}&sort=created&direction=asc&per_page=100`,
    '.[] | select(.pull_request == null) | {title, body: (.body // ""), url: .html_url, labels: [.labels[].name]}',
  ).filter(({ title }) => title === BROWSER_TITLE);
}

function readFailures(path: string): Failure[] {
  try {
    return failuresOf(readFileSync(path, "utf8"), process.cwd());
  } catch {
    console.log(`No readable report at ${path}`);
    return [];
  }
}

function carryOut(decision: Decision): void {
  if (decision.act === "nothing") {
    console.log(`Nothing to do: ${decision.why}`);
  } else if (decision.act === "open") {
    askForFix(decision.issue, []);
  } else if (decision.act === "comment") {
    const { on, body, rewrite } = decision;
    if (rewrite !== undefined) {
      const change = ["--add-label", FIX_LABEL, "--body", rewrite];
      console.log(gh("issue", "edit", on.url, ...change).trim());
    }
    comment(on, body);
  } else {
    for (const { url } of decision.issues) {
      gh("issue", "close", url, "--comment", decision.body);
      console.log(`Closed ${url}`);
    }
  }
}

function settle(colour: Colour, failures: readonly Failure[]): void {
  const id = process.env["GITHUB_RUN_ID"] ?? "";
  const runs = runsOfMain();
  carryOut(decide({ colour, id, runs, open: openIssues(), failures }));
}

function main([colour, path]: readonly string[]): number {
  if (colour === "red" && path !== undefined) settle("red", readFailures(path));
  else if (colour === "green") settle("green", []);
  else {
    console.error(USAGE);
    return 2;
  }
  return 0;
}

process.exitCode = main(process.argv.slice(2));
