/**
 * The test plan of a description: built by the runtime from its own log and from nothing an agent
 * says (docs/delivery.md, decision 251).
 *
 * One line for each check the runtime ran on the delivered commit, and one for each criterion of
 * the approved proof plan with how it was proven. A box is ticked only where the log holds a
 * passing result on that commit; a criterion that is unproven, failed or left for a person keeps
 * an empty box and says which of the three it is, so whoever merges sees what is still theirs.
 */
import { z } from "zod";
import { proofSummary, type CriterionSummary } from "../proof/summary.js";
import { codeSpan, escapeAsLine } from "./escape.js";
import { DELIVER_SUMMARY_MAX } from "./settings.js";
import { syncPlanLines } from "./sync-log.js";

/** The fields of an event this module reads; `OfsEvent` and a pending event both fit it. */
export interface LogEvent {
  type: string;
  stage?: string;
  payload: unknown;
}

/** One line of the test plan: a box and what it says. */
export interface PlanLine {
  /** Ticked: the log holds a passing result for it on the delivered commit. */
  done: boolean;
  text: string;
}

const CheckRan = z.object({
  checkedCommit: z.string().optional(),
  visit: z.number(),
  name: z.string(),
  command: z.string(),
  passed: z.boolean(),
  exitCode: z.number().nullable(),
  timedOut: z.boolean(),
});
const Committed = z.object({ visit: z.number(), commit: z.string() });

type CheckRun = z.infer<typeof CheckRan> & { stage: string; commit?: string };

/** A commit the runtime made, with the stage and visit it belongs to and its place in the log. */
interface Commit {
  at: number;
  stage: string;
  visit: number;
  commit: string;
}

/**
 * The commit a check ran on: a check runs on the worktree, and the commit that holds what it saw
 * is the one the runtime made for that stage visit afterwards. A stage that commits nothing (a
 * review, a delivering stage) leaves the worktree at the last commit before the check.
 */
function commitOfCheck(
  check: { stage: string; visit: number },
  at: number,
  commits: readonly Commit[],
): string | undefined {
  const after = commits.find(
    (c) => c.at > at && c.stage === check.stage && c.visit === check.visit,
  );
  if (after !== undefined) return after.commit;
  return commits.filter((c) => c.at < at).at(-1)?.commit;
}

/** Every check the log holds, with the commit it ran on (log order). */
function checkRuns(events: readonly LogEvent[]): CheckRun[] {
  const commits: Commit[] = [];
  const runs: Array<{ at: number; run: CheckRun }> = [];
  events.forEach((event, at) => {
    if (event.type === "workspace.committed") {
      const parsed = Committed.safeParse(event.payload);
      if (parsed.success)
        commits.push({ at, stage: event.stage ?? "", ...parsed.data });
      return;
    }
    if (event.type !== "check.ran") return;
    const parsed = CheckRan.safeParse(event.payload);
    if (parsed.success)
      runs.push({ at, run: { ...parsed.data, stage: event.stage ?? "" } });
  });
  return runs.map(({ at, run }) => {
    const commit = run.checkedCommit ?? commitOfCheck(run, at, commits);
    return commit === undefined ? run : { ...run, commit };
  });
}

/** How a check ended, in the words the line carries. */
function checkResult(run: CheckRun): string {
  if (run.timedOut) return "timed out";
  if (run.passed) return "passed, exit 0";
  return `failed, exit ${run.exitCode ?? "none"}`;
}

/**
 * One line per check the runtime ran on the delivered commit, latest result of each check first
 * seen first. A check that ran on another commit is not a check of what is delivered and gets no
 * line at all.
 */
function checkLines(
  events: readonly LogEvent[],
  deliveredCommit: string,
): PlanLine[] {
  const latest = new Map<string, CheckRun>();
  for (const run of checkRuns(events))
    if (run.commit === deliveredCommit)
      latest.set(`${run.stage}/${run.visit}/${run.name}`, run);
  return [...latest.values()].map((run) => ({
    done: run.passed,
    text: `check ${run.name}: ${codeSpan(run.command)} — ${checkResult(run)}`,
  }));
}

/** How a criterion was proven: the command of its head run, else its proof type. */
function provenBy(criterion: CriterionSummary): string {
  const head = criterion.evidence?.runs.find((r) => r.label === "head");
  if (head !== undefined) return `proven by ${codeSpan(head.command)}`;
  return criterion.type === null
    ? "proven by the runtime"
    : `proven by the runtime (${criterion.type})`;
}

/**
 * What a criterion the runtime did not prove on the delivered commit keeps its box empty for:
 * failed, left for a person, or unproven. A criterion proven on an earlier commit says so too —
 * it is not a proof of what is delivered.
 */
function notProven(
  criterion: CriterionSummary,
  deliveredCommit: string,
): string {
  const reason = escapeAsLine(criterion.reason, DELIVER_SUMMARY_MAX);
  switch (criterion.status) {
    case "failed":
      return `failed: ${reason}`;
    case "needs_human":
      return `left for a person${reason === "" ? "" : `: ${reason}`}`;
    case "unproven":
      return `unproven: ${reason}`;
    case "not_collected":
      return "unproven: the runtime collected no evidence for it";
    case "passed":
      return `unproven on the delivered commit: it was proven on ${criterion.evidence?.headCommit?.slice(0, 12) ?? "another commit"}, and the delivered commit is ${deliveredCommit.slice(0, 12)}`;
  }
}

/** One line per criterion of the approved proof plan, in the plan's order. */
function criterionLines(
  events: readonly LogEvent[],
  deliveredCommit: string,
): PlanLine[] {
  const summary = proofSummary(events);
  if (summary.plan === null || !summary.plan.approved) return [];
  return summary.criteria.map((criterion) => {
    const done =
      criterion.status === "passed" &&
      criterion.evidence?.headCommit === deliveredCommit;
    const what = `${criterion.id} ${escapeAsLine(criterion.text, DELIVER_SUMMARY_MAX)}`;
    return {
      done,
      text: `${what} — ${done ? provenBy(criterion) : notProven(criterion, deliveredCommit)}`,
    };
  });
}

/**
 * The test plan of the delivered commit: the checks the runtime ran on it and the criteria of the
 * approved proof plan. A factory without a proof plan gets the lines of its checks only.
 */
export function testPlan(
  events: readonly LogEvent[],
  deliveredCommit: string,
  /** The runtime's merges the delivered commit holds, as git found them (`runtimeMerges`). */
  held: ReadonlySet<string> = new Set(),
): PlanLine[] {
  // The sync of the delivered commit with its target, when the stage syncs (docs/delivery.md).
  return [
    ...checkLines(events, deliveredCommit),
    ...syncPlanLines(events, deliveredCommit, held),
    ...criterionLines(events, deliveredCommit),
  ];
}
