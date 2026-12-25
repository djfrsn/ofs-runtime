/**
 * The jobs of a run of CI that came close to their ceiling (docs/quality.md, "Time is pinned"): a
 * job that reaches it is ended and turns main red with nothing broken, so the run says it before.
 */
import { z } from "zod";
import { gh, plain } from "./fix-issue.ts";
import type { TimePins } from "./time-budget.ts";

/** The part of its ceiling above which a job is close to it. */
export const CLOSE = 0.8;

const Job = z.object({
  /** As the forge names it: a job of a matrix has its shard behind the name, `linux-tests (1)`. */
  name: z.string(),
  conclusion: z.string().nullable(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
});

export type Job = z.infer<typeof Job>;

/** The jobs of this run as the forge has them now, each by its latest attempt. */
export function jobsOfThisRun(): Job[] {
  const run = process.env["GITHUB_RUN_ID"];
  if (run === undefined || run === "") throw new Error("this is no run of CI");
  const path = `repos/{owner}/{repo}/actions/runs/${run}/jobs?per_page=100`;
  const lines = ".jobs[] | {name, conclusion, started_at, completed_at}";
  return gh("api", "--paginate", path, "--jq", lines)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => Job.parse(JSON.parse(line)));
}

/** What a job took, in seconds; undefined for one that was skipped or has not ended. */
function secondsOf({ conclusion, started_at, completed_at }: Job) {
  if (conclusion === null || conclusion === "skipped") return undefined;
  if (started_at === null || completed_at === null) return undefined;
  return (Date.parse(completed_at) - Date.parse(started_at)) / 1000;
}

/**
 * A line for each job that used more than `CLOSE` of the ceiling the pin file gives it, the closest
 * first: its name, its time and its ceiling.
 */
export function closeToCeiling(
  jobs: readonly Job[],
  ceilings: TimePins["jobs"],
): string[] {
  const close: { line: string; used: number }[] = [];
  for (const job of jobs) {
    const seconds = secondsOf(job);
    const ceiling = ceilings[job.name.replace(/ \(.*\)$/, "")];
    if (seconds === undefined || ceiling === undefined) continue;
    const used = seconds / (ceiling.minutes * 60);
    if (used <= CLOSE) continue;
    const line = `${plain(job.name)}: ${seconds} s of its ceiling of ${ceiling.minutes * 60} s (${Math.round(used * 100)}%)`;
    close.push({ line, used });
  }
  return close.toSorted((a, b) => b.used - a.used).map(({ line }) => line);
}
