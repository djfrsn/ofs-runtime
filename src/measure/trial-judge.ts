import { join } from "node:path";
import type { AgentDriver, Json } from "../model/types.js";
import type { Actor } from "../exec/actor.js";
import { shortId } from "../exec/ids.js";
import { AgentLimitError, LimitedDriver } from "../exec/limited-driver.js";
import type { Store } from "../exec/store.js";
import { describeError } from "../harness/errors.js";
import { clip } from "./evidence.js";
import {
  judgePrompt,
  judgeUsage,
  noteJudgeSession,
  noteJudgeTurnStarted,
  recordJudgement,
  runJudge,
} from "./judge.js";
import type { JudgeResult, TrialRecord } from "./report.js";
import { judgeWorker, type ScorerLabel } from "./scorers.js";
import type { BenchSuite, BenchTask } from "./suite.js";
import { failureWithoutAnswer } from "./trust.js";

/** The correctness judge of a benchmark trial: did the change meet the task's success criteria? */

/** What the correctness judge reads of a trial's context. */
interface CorrectnessContext {
  suite: Pick<BenchSuite, "judgeModel">;
  store: Store;
  judgeDriver?: AgentDriver;
  harnessType: string;
  task: Pick<BenchTask, "slug" | "title" | "prompt" | "successCriteria">;
  /** Who runs the benchmark. */
  actor?: Actor | undefined;
}

const CORRECTNESS_LABELS: ScorerLabel[] = [
  {
    value: "pass",
    score: 1,
    description: "The work meets every success criterion.",
  },
  {
    value: "fail",
    score: 0,
    description:
      "The work misses at least one success criterion, or there is no evidence that it meets them.",
  },
];

const CORRECTNESS_RUBRIC = [
  "Decide whether the benchmark trial met the success criteria of its task.",
  "",
  "Judge the change itself (the diff) against each criterion. The agent's own claims are not evidence;",
  "the code checks, when there are any, are. Choose `pass` only when every criterion is met.",
].join("\n");

function lastReply(store: Store, taskId: string): string {
  const turns = store.turns(taskId).filter((t) => t.kind === "stage");
  return turns[turns.length - 1]?.text ?? "";
}

/** The built-in correctness judge of one trial that did work: never validated, so what it said is in the log alone. */
export async function judgeCorrectness(
  ctx: CorrectnessContext,
  /** The agent's change, as a diff. */
  diff: string,
  taskId: string,
  record: TrialRecord,
  result: Json,
): Promise<JudgeResult> {
  const out: JudgeResult = { validated: false };
  if (!ctx.judgeDriver) {
    out.notRun = "no judge driver";
    return out;
  }
  const model = ctx.suite.judgeModel;
  if (model === undefined) {
    out.notRun =
      "no judge model: set correctnessScorer.model on the suite or scorerDefaults.model";
    return out;
  }
  out.model = model;
  const checks =
    record.checks.length === 0
      ? ["(This task has no code checks.)"]
      : record.checks.flatMap((c) => [
          `- \`${c.name}\` (\`${c.command}\`): ${c.passed ? "passed" : `failed, exit ${c.exitCode ?? "none"}${c.timedOut ? ", timed out" : ""}`}`,
          "```text",
          clip(c.outputTail, 3000),
          "```",
        ]);
  const evidence = [
    `### Task: ${ctx.task.title}`,
    "```text",
    ctx.task.prompt.trim(),
    "```",
    "### Success criteria",
    ctx.task.successCriteria.trim(),
    "",
    `### Run status: ${record.runStatus ?? "unknown"}`,
    "### Code checks (run by the runtime after the agent finished)",
    ...checks,
    "",
    "### Change against the starting commit",
    "```diff",
    diff,
    "```",
    "### Result the agent returned",
    "```json",
    clip(JSON.stringify(result, null, 2), 4000),
    "```",
    "### The agent's last reply",
    "```text",
    clip(lastReply(ctx.store, taskId), 4000),
    "```",
  ].join("\n");
  const worker = judgeWorker({
    id: "scorer:correctness",
    model,
    harnessType: ctx.harnessType,
  });
  const sessionKey = `${taskId}:correctness:${shortId("j")}`;
  const context = {
    runId: `${taskId}/judge`,
    worker: worker.id,
    adapter: worker.harness.type,
    model,
  };
  const id = { scorer: "correctness (built-in)", slug: "correctness" };
  const target = { kind: "task" } as const;
  const { actor } = ctx;
  const judged = { taskId, sessionKey, context, id, target, actor };
  let outcome;
  try {
    outcome = await runJudge({
      // One wait for all: a judge at its limit is not asked, and one turn finds out when it is over.
      driver: new LimitedDriver(ctx.judgeDriver, ctx.store),
      worker,
      taskId,
      sessionKey,
      prompt: judgePrompt({
        title: `Correctness of benchmark task ${ctx.task.slug}`,
        rubric: CORRECTNESS_RUBRIC,
        labels: CORRECTNESS_LABELS,
        evidence,
      }),
      labels: CORRECTNESS_LABELS.map((l) => l.value),
      maxAttempts: 2,
      scratchDir: join(ctx.store.paths.dir, "judge"),
      onTurnStarted: noteJudgeTurnStarted(ctx.store, {
        taskId,
        sessionKey,
        context,
      }),
      onSession: noteJudgeSession(ctx.store, { taskId, sessionKey, context }),
      onLost: (lost) =>
        recordJudgement(ctx.store, { ...judged, outcome: lost }),
    });
  } catch (error) {
    out.notRun = `judge error: ${describeError(error)}`;
    if (error instanceof AgentLimitError) out.limitedBy = error.wait.agent;
    record.errors.push(out.notRun);
    return out;
  }
  out.usage = judgeUsage(outcome);
  if (!outcome.ok) {
    recordJudgement(ctx.store, { ...judged, outcome });
    out.notRun = failureWithoutAnswer(outcome.reason);
    return out;
  }
  // The judge accepts only the values of CORRECTNESS_LABELS.
  const label = outcome.verdict.label === "pass" ? "pass" : "fail";
  out.graded = true;
  recordJudgement(ctx.store, {
    ...judged,
    outcome,
    recorded: {
      label,
      score: label === "pass" ? 1 : 0,
      passingScore: 1,
      passed: label === "pass",
      reason: outcome.verdict.reason,
      validated: false,
      rubricDigest: "built-in",
    },
  });
  return out;
}
