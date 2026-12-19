import { join } from "node:path";
import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import type { ScoreTarget } from "../exec/events.js";
import { shortId } from "../exec/ids.js";
import type { Store } from "../exec/store.js";
import { DEFAULT_HARNESS_TYPE } from "../resolve/effective.js";
import { scorerValidation, type ValidationStatus } from "./agreement.js";
import { buildEvidence, targetApplies } from "./evidence.js";
import {
  judgePrompt,
  noteJudgeTurnStarted,
  recordJudgement,
  runJudge,
} from "./judge.js";
import {
  effectiveScorers,
  findScorer,
  isSampled,
  judgeWorker,
  labelScore,
  MeasureError,
  type EffectiveScorer,
} from "./scorers.js";

/** Scoring a finished task with the factory's scorers (SPEC §5.7). */

export interface ScoreTaskOptions {
  factory: EffectiveFactory;
  /** The factory's store (the task's log; the score events are appended there). */
  store: Store;
  taskId: string;
  driver: AgentDriver;
  /** Only this scorer (slug or name). A scorer named here is not sampled: naming it is not automatic scoring. */
  scorer?: string;
  /** Score even tasks that `samplingRate` leaves out. */
  ignoreSampling?: boolean;
  /** Score again a target already scored under the current rubric. */
  force?: boolean;
  /** Harness type that a scorer's `model` selects. Default `claude-code`. */
  defaultHarnessType?: string;
}

export type ScoreStatus =
  | "scored"
  | "failed"
  | "not-sampled"
  | "already-scored"
  | "no-model";

export interface ScoreResult {
  scorer: string;
  slug: string;
  target: ScoreTarget;
  status: ScoreStatus;
  label?: string;
  score?: number;
  passingScore: number;
  passed?: boolean;
  reason?: string;
  /** Recorded with the score: false until the scorer has an agreement record that passes. */
  validated: boolean;
  validation: ValidationStatus;
}

function targetsOf(scorer: EffectiveScorer): ScoreTarget[] {
  switch (scorer.target.kind) {
    case "workers":
      return scorer.target.workers.map((name) => ({ kind: "worker", name }));
    case "stages":
      return scorer.target.stages.map((name) => ({ kind: "stage", name }));
    case "task":
      return [{ kind: "task" }];
  }
}

export function targetLabel(target: ScoreTarget): string {
  return target.name !== undefined ? `${target.kind} ${target.name}` : "task";
}

/** Scores a completed (or failed) task with every scorer whose target it matches, or with one scorer. */
export async function scoreTask(
  options: ScoreTaskOptions,
): Promise<ScoreResult[]> {
  const { factory, store, taskId } = options;
  const task = store.getTask(taskId);
  if (!task) throw new MeasureError(`no task ${taskId} in this factory`);
  if (task.status !== "completed" && task.status !== "failed") {
    throw new MeasureError(
      `task ${taskId} is ${task.status}; a task is scored once it has completed or failed`,
    );
  }
  const scorers =
    options.scorer !== undefined
      ? [findScorer(factory, options.scorer)]
      : effectiveScorers(factory);
  const harnessType = options.defaultHarnessType ?? DEFAULT_HARNESS_TYPE;
  const results: ScoreResult[] = [];
  for (const scorer of scorers) {
    const events = store.events(taskId);
    const validation = scorerValidation(store.paths, scorer);
    const base = {
      scorer: scorer.name,
      slug: scorer.slug,
      passingScore: scorer.passingScore,
      validated: validation.validated,
      validation,
    };
    for (const target of targetsOf(scorer)) {
      if (!targetApplies(factory, events, target)) continue;
      const sampleApplies =
        options.scorer === undefined && !options.ignoreSampling;
      if (
        sampleApplies &&
        !isSampled(scorer.slug, taskId, scorer.samplingRate)
      ) {
        results.push({
          ...base,
          target,
          status: "not-sampled",
          reason: `samplingRate ${scorer.samplingRate}% leaves this task out`,
        });
        continue;
      }
      const earlier = [...events]
        .reverse()
        .find(
          (e) =>
            e.type === "score.recorded" &&
            e.payload.slug === scorer.slug &&
            e.payload.rubricDigest === scorer.rubricDigest &&
            e.payload.target.kind === target.kind &&
            e.payload.target.name === target.name,
        );
      if (earlier && earlier.type === "score.recorded" && !options.force) {
        const p = earlier.payload;
        results.push({
          ...base,
          target,
          status: "already-scored",
          label: p.label,
          score: p.score,
          passed: p.passed,
          reason: p.reason,
          validated: p.validated,
        });
        continue;
      }
      if (scorer.model === undefined) {
        results.push({
          ...base,
          target,
          status: "no-model",
          reason:
            "no judge model: set `model` on the scorer or `scorerDefaults.model` in factory.yaml",
        });
        continue;
      }
      results.push(
        await judgeTarget({ options, scorer, target, harnessType, base }),
      );
    }
  }
  return results;
}

async function judgeTarget(input: {
  options: ScoreTaskOptions;
  scorer: EffectiveScorer;
  target: ScoreTarget;
  harnessType: string;
  base: Omit<ScoreResult, "target" | "status">;
}): Promise<ScoreResult> {
  const { options, scorer, target, base } = input;
  const { store, taskId } = options;
  const task = store.getTask(taskId);
  if (!task) throw new MeasureError(`no task ${taskId}`);
  const worker = judgeWorker({
    id: `scorer:${scorer.slug}`,
    model: scorer.model as string,
    harnessType: input.harnessType,
    secrets: scorer.secrets,
    mcpServers: scorer.mcpServers,
    ...(scorer.runner !== undefined ? { runner: scorer.runner } : {}),
  });
  const sessionKey = `${taskId}:score:${scorer.slug}:${target.name ?? "task"}:${shortId("j")}`;
  const evidence = buildEvidence({
    factory: options.factory,
    store,
    task,
    target,
  });
  const context = {
    runId: `${taskId}/score`,
    worker: worker.id,
    adapter: worker.harness.type,
    model: worker.harness.model,
  };
  const outcome = await runJudge({
    driver: options.driver,
    worker,
    taskId,
    sessionKey,
    prompt: judgePrompt({
      title: `Score: ${scorer.name} (${targetLabel(target)})`,
      rubric: scorer.rubric,
      labels: scorer.labels,
      evidence,
    }),
    labels: scorer.labels.map((l) => l.value),
    maxAttempts: scorer.maxAttempts,
    scratchDir: join(store.paths.dir, "judge"),
    onTurnStarted: noteJudgeTurnStarted(store, { taskId, sessionKey, context }),
  });
  const id = { scorer: scorer.name, slug: scorer.slug };
  if (!outcome.ok) {
    recordJudgement(store, {
      taskId,
      sessionKey,
      context,
      id,
      target,
      outcome,
    });
    return { ...base, target, status: "failed", reason: outcome.reason };
  }
  const score = labelScore(scorer, outcome.verdict.label) as number;
  const passed = score >= scorer.passingScore;
  recordJudgement(store, {
    taskId,
    sessionKey,
    context,
    id,
    target,
    outcome,
    recorded: {
      label: outcome.verdict.label,
      score,
      passingScore: scorer.passingScore,
      passed,
      reason: outcome.verdict.reason,
      validated: base.validated,
      rubricDigest: scorer.rubricDigest,
    },
  });
  return {
    ...base,
    target,
    status: "scored",
    label: outcome.verdict.label,
    score,
    passed,
    reason: outcome.verdict.reason,
  };
}
