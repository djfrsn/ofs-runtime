/** The lines `ofs bench` and `ofs improve compare` print of a queued benchmark run. */
import type { BenchEstimate } from "../measure/bench-estimate-types.js";
import type { BenchRunState } from "../measure/bench-run.js";
import { leftOutLines } from "../measure/left-out.js";
import type { BenchRunDetail } from "../runtime/bench-read.js";

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** `1.5 h`, `12 min`. */
function agentTime(ms: number): string {
  const minutes = ms / 60_000;
  return minutes < 90
    ? `${Math.max(1, Math.round(minutes))} min`
    : `${(minutes / 60).toFixed(1)} h`;
}

/** What is left of a run, and which configuration comes on top because it never ran. */
function estimateLines(estimate: BenchEstimate): string {
  const known = [
    estimate.costUsd === null ? undefined : `$${estimate.costUsd.toFixed(2)}`,
    estimate.durationMs === null
      ? undefined
      : `${agentTime(estimate.durationMs)} of agent time`,
  ].filter((part) => part !== undefined);
  const lines = [
    `estimate of what is left: ${known.length === 0 ? "no earlier trial to go by" : `${known.join(" and ")}, by earlier trials`}`,
  ];
  for (const c of estimate.configurations) {
    if (estimate.onTop.includes(c.configuration))
      lines.push(
        `  ${c.configuration}: comes on top; ${c.earlier === 0 ? "it never ran on this suite" : "its earlier trials reported no cost"}`,
      );
    else if (c.costUsd !== null && c.left > 0)
      lines.push(
        `  ${c.configuration}: $${c.costUsd.toFixed(2)} for ${counted(c.left, "trial")}`,
      );
  }
  return `${lines.join("\n")}\n`;
}

/** `sonnet, haiku`: the plan of a run in one line, less its name. */
function planLine({ plan }: BenchRunState): string {
  const { suite, configurations, tasks, trials, kind } = plan;
  const size = `${counted(configurations.length, "configuration")} x ${counted(tasks.length, "task")} x ${counted(trials, "trial")}`;
  return `${kind === "try-out" ? "try-out, which compares nothing" : "comparison"} of suite ${suite.slug}: ${size}`;
}

const commitText = ({ plan }: BenchRunState): string =>
  `factory at commit ${plan.factory.commit.slice(0, 12)}${plan.factory.branch === undefined ? "" : ` (${plan.factory.branch})`}`;

function progress({ trials, attempts }: BenchRunState): string {
  const count = (state: string) =>
    trials.filter((trial) => trial.state === state).length;
  const cut = attempts.filter(({ ended }) => ended?.cut === true).length;
  const unjudged = attempts.filter((a) => a.judgeWaitsFor !== undefined).length;
  return [
    `${count("ended")} of ${counted(trials.length, "trial")} ended`,
    `${count("running")} running`,
    ...(cut > 0 ? [`${cut} cut`] : []),
    ...(unjudged > 0 ? [`${unjudged} without a verdict yet`] : []),
  ].join(", ");
}

/** One line for each run, for `ofs bench list`. */
export function runLine(run: BenchRunState): string {
  return `${run.runId}  ${run.status}  ${run.plan.name}  (${planLine(run)}; ${progress(run)})\n`;
}

/** What a person is told of one run: when it was queued, and by `ofs bench show`. */
export function runText({ run, estimate }: BenchRunDetail): string {
  const lines = [
    `benchmark run ${run.runId} "${run.plan.name}": ${run.status}${run.reason === undefined ? "" : ` (${run.reason})`}`,
    `  ${planLine(run)}`,
    `  ${commitText(run)}`,
    `  ${progress(run)}${run.costUsd === null ? "" : `; $${run.costUsd.toFixed(2)} so far`}`,
  ];
  if (run.plan.leftOut !== undefined)
    lines.push(
      "  left out, because they had not passed every check of a task:",
      ...leftOutLines(run.plan.leftOut).map((line) => `    ${line}`),
    );
  if (run.costUnknown > 0)
    lines.push(
      `  cost not known: ${counted(run.costUnknown, "trial")} ran in a runner that was killed; what ${run.costUnknown === 1 ? "it" : "they"} cost comes on top`,
    );
  if (run.now && run.endedAt === undefined)
    lines.push("  goes ahead of the tasks that wait");
  if (run.waiting !== undefined) lines.push(`  waits: ${run.waiting.reason}`);
  const text = `${lines.join("\n")}\n`;
  return run.endedAt === undefined ? text + estimateLines(estimate) : text;
}
