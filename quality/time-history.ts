/**
 * The last runs of main that measured a suite, read from the reports those runs kept on the forge
 * (the artifacts `vitest-report-<suite>`). What cannot be read is left out and named, and an
 * older run is read in its place. All of it has one time limit, because the job that asks has a
 * ceiling of two minutes, and at its ceiling it is not a success.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { plain } from "./fix-issue.ts";
import { type FileSpan, SUITES, type Suite } from "./time-budget.ts";
import { type MainRun, RUNS_NEEDED } from "./time-median.ts";

const execute = promisify(execFile);

/** How many runs of main are looked at for the ones that kept a report. */
const LISTED = 30;
/** For everything that is read here, in milliseconds. */
const LIMIT = 45_000;
const REPORT = "vitest-report.json";

const ListedRun = z.object({
  id: z.number(),
  event: z.string(),
  status: z.string(),
  created_at: z.string(),
  html_url: z.string(),
});
type ListedRun = z.infer<typeof ListedRun>;

export interface History {
  /** The present run first, then finished ones, newest first. Empty when there is no telling. */
  readonly runs: readonly MainRun[];
  /** What could not be read, one line each. */
  readonly leftOut: readonly string[];
}

/** The first line of what went wrong. */
export function reason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return plain(text.split("\n", 1)[0] ?? "").slice(0, 200);
}

/** What `gh` said went wrong, or that it said nothing in time. */
function ghReason(error: unknown, signal: AbortSignal): string {
  if (signal.aborted) return "the forge did not answer in time";
  const said = z.object({ stderr: z.string().min(1) }).safeParse(error);
  return reason(said.success ? said.data.stderr.trim() : error);
}

async function listRuns(
  suite: Suite,
  signal: AbortSignal,
): Promise<ListedRun[]> {
  const workflow = SUITES[suite].browser ? "browser.yml" : "ci.yml";
  const path = `repos/{owner}/{repo}/actions/workflows/${workflow}/runs?branch=main&per_page=${LISTED}`;
  const lines = ".workflow_runs[] | {id, event, status, created_at, html_url}";
  const { stdout } = await execute("gh", ["api", path, "--jq", lines], {
    signal,
  });
  const runs = stdout
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => ListedRun.parse(JSON.parse(line)));
  // The branch of a pull request may be called main too, in a fork.
  return runs.filter(({ event }) => event !== "pull_request");
}

/**
 * The present run and the finished runs of main nearest to now, ten together where there are as
 * many. The reports that are needed are fetched at the same time. `read` gives the spans of a
 * report's file, and throws for one that is not the suite's.
 */
export async function lastRuns(
  suite: Suite,
  present: readonly FileSpan[],
  read: (path: string) => FileSpan[],
  limit: number = LIMIT,
): Promise<History> {
  const signal = AbortSignal.timeout(limit);
  const leftOut: string[] = [];
  let listed: ListedRun[];
  try {
    listed = await listRuns(suite, signal);
  } catch (error) {
    leftOut.push(`the list of runs of main: ${ghReason(error, signal)}`);
    return { runs: [], leftOut };
  }
  const id = process.env["GITHUB_RUN_ID"];
  const own = listed.find((run) => String(run.id) === id);
  if (own === undefined) {
    leftOut.push(`this run: it is not one of the last ${LISTED} of main`);
    return { runs: [], leftOut };
  }

  const artifact = `vitest-report-${suite}`;
  const folder = mkdtempSync(join(tmpdir(), "time-history-"));
  const fetchOne = async (run: ListedRun): Promise<MainRun[]> => {
    const into = join(folder, String(run.id));
    const args = ["run", "download", String(run.id), "--name", artifact];
    try {
      await execute("gh", [...args, "--dir", into], { signal });
    } catch (error) {
      leftOut.push(
        `${artifact} of ${run.html_url}: ${ghReason(error, signal)}`,
      );
      return [];
    }
    try {
      const spans = read(join(into, REPORT));
      return [{ url: run.html_url, started: run.created_at, spans }];
    } catch (error) {
      leftOut.push(`${artifact} of ${run.html_url}: ${reason(error)}`);
      return [];
    }
  };
  /** Fetches as many of `rest` as are missing, and again for those that gave nothing. */
  const fill = async (
    found: readonly MainRun[],
    rest: readonly ListedRun[],
  ): Promise<readonly MainRun[]> => {
    const missing = RUNS_NEEDED - found.length;
    if (missing === 0 || rest.length === 0 || signal.aborted) return found;
    const got = await Promise.all(rest.slice(0, missing).map(fetchOne));
    return fill([...found, ...got.flat()], rest.slice(missing));
  };
  const finished = listed.filter(
    (run) => run !== own && run.status === "completed",
  );
  try {
    const { html_url: url, created_at: started } = own;
    const runs = await fill([{ url, started, spans: present }], finished);
    return { runs, leftOut };
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}
