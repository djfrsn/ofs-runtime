import { join } from "node:path";
import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import type { Actor } from "../exec/actor.js";
import type {
  EventOf,
  OfsEvent,
  ReviewIndependence,
  ScoredCode,
  ScoreTarget,
} from "../exec/events.js";
import { shortId } from "../exec/ids.js";
import type { Store } from "../exec/store.js";
import { DEFAULT_HARNESS_TYPE } from "../resolve/effective.js";
import { scorerValidation, type ValidationStatus } from "./agreement.js";
import { openCode, type JudgeCode } from "./code.js";
import { buildEvidence, doneBy, targetApplies } from "./evidence.js";
import {
  chooseJudge,
  type ChosenJudge,
  type JudgeCandidate,
} from "./judge-model.js";
import {
  judgePrompt,
  noteJudgeSession,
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
  SCORER_SYSTEM_PROMPT,
  type EffectiveScorer,
  type JudgeWorkerInput,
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
  /** The models that may judge for a scorer that names none; the one that did the work always may. */
  judges?: readonly JudgeCandidate[];
  /** `owner/name` -> local checkout: where the commits are once a task's worktree is removed. */
  checkouts?: Readonly<Record<string, string>>;
  /** Who asked for the score, for the events that record it. */
  actor?: Actor | undefined;
}

type ScoreStatus = "scored" | "failed" | "not-sampled" | "already-scored";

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
  /** Who judged, and how far from the model that did the work; absent when a score does not say. */
  judge?: { adapter: string; model: string; independence: ReviewIndependence };
  /** Whether the judge was given the change and the code; absent when a score does not say. */
  code?: ScoredCode;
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
      const p = earlierScore(events, scorer, target);
      if (p !== undefined && !options.force) {
        results.push({ ...base, ...asScored(p), target });
        continue;
      }
      results.push(
        await judgeTarget({
          options,
          scorer,
          target,
          harnessType,
          base,
        }),
      );
    }
  }
  return results;
}

/** What an earlier score says, as a result. */
function asScored(e: EventOf<"score.recorded">) {
  const { label, score, passed, reason, validated } = e.payload;
  const { independence, code } = e.payload;
  const { adapter, model } = e;
  const status = "already-scored" as const;
  const out: Pick<ScoreResult, "judge" | "code"> = {};
  if (independence && adapter !== undefined && model !== undefined)
    out.judge = { adapter, model, independence };
  if (code !== undefined) out.code = code;
  return { status, label, score, passed, reason, validated, ...out };
}

/** The latest score of this scorer and target under the scorer's current rubric. */
function earlierScore(
  events: readonly OfsEvent[],
  scorer: EffectiveScorer,
  target: ScoreTarget,
): EventOf<"score.recorded"> | undefined {
  const earlier = events.findLast(
    (e) =>
      e.type === "score.recorded" &&
      e.payload.slug === scorer.slug &&
      e.payload.rubricDigest === scorer.rubricDigest &&
      e.payload.target.kind === target.kind &&
      e.payload.target.name === target.name,
  );
  return earlier?.type === "score.recorded" ? earlier : undefined;
}

/** The judge of one target: the model the scorer names, else the most independent the machine has. */
function judgeOf(
  { factory, store, taskId, judges = [] }: ScoreTaskOptions,
  scorer: EffectiveScorer,
  target: ScoreTarget,
  harnessType: string,
): ChosenJudge {
  // Where no agent took a turn in the target, the factory's own worker stands for who did the work.
  const worker =
    factory.workers[target.kind === "worker" ? (target.name ?? "") : ""] ??
    factory.workers[factory.foreman];
  const { type: adapter = harnessType, model = "" } = worker?.harness ?? {};
  return chooseJudge({
    named:
      scorer.model === undefined
        ? undefined
        : { adapter: harnessType, model: scorer.model },
    candidates: judges,
    doneBy: doneBy(factory, store.events(taskId), target) ?? { adapter, model },
  });
}

interface Judging {
  options: ScoreTaskOptions;
  scorer: EffectiveScorer;
  target: ScoreTarget;
  harnessType: string;
  base: Omit<ScoreResult, "target" | "status">;
}

/** Judges one target with a copy of the task's code, which is removed whatever the judge does. */
async function judgeTarget(input: Judging): Promise<ScoreResult> {
  const { store, taskId, checkouts = {} } = input.options;
  const events = store.events(taskId);
  const code = await openCode(
    { paths: store.paths, taskId, events, checkouts },
    join(store.paths.dir, "judge"),
  );
  try {
    return await judgeWith(input, code);
  } finally {
    code.remove();
  }
}

async function judgeWith(
  input: Judging,
  code: JudgeCode,
): Promise<ScoreResult> {
  const { options, scorer, target, base } = input;
  const { store, taskId } = options;
  const task = store.getTask(taskId);
  if (!task) throw new MeasureError(`no task ${taskId}`);
  const chosen = judgeOf(options, scorer, target, input.harnessType);
  const { adapter, model, independence, reasoningLevel } = chosen;
  const workerInput: JudgeWorkerInput = {
    id: `scorer:${scorer.slug}`,
    model,
    harnessType: adapter,
    reasoningLevel,
    prompt: SCORER_SYSTEM_PROMPT,
    secrets: scorer.secrets,
    mcpServers: scorer.mcpServers,
  };
  if (scorer.runner !== undefined) workerInput.runner = scorer.runner;
  const worker = judgeWorker(workerInput);
  const sessionKey = `${taskId}:score:${scorer.slug}:${target.name ?? "task"}:${shortId("j")}`;
  const evidence = buildEvidence({
    factory: options.factory,
    store,
    task,
    target,
    change: code.text,
  });
  const context = {
    runId: `${taskId}/score`,
    worker: worker.id,
    adapter,
    model,
  };
  const id = { scorer: scorer.name, slug: scorer.slug };
  const { actor } = options;
  const judged = { taskId, sessionKey, context, id, target, actor };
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
    cwd: code.cwd,
    onTurnStarted: noteJudgeTurnStarted(store, { taskId, sessionKey, context }),
    onSession: noteJudgeSession(store, { taskId, sessionKey, context }),
    onLost: (lost) => recordJudgement(store, { ...judged, outcome: lost }),
  });
  if (!outcome.ok) {
    recordJudgement(store, { ...judged, outcome });
    return { ...base, target, status: "failed", reason: outcome.reason };
  }
  const score = labelScore(scorer, outcome.verdict.label);
  // The judge accepts only the scorer's own labels.
  if (score === undefined)
    throw new MeasureError(
      `the judge returned ${outcome.verdict.label}, which scorer ${scorer.name} does not define`,
    );
  const passed = score >= scorer.passingScore;
  recordJudgement(store, {
    ...judged,
    outcome,
    recorded: {
      label: outcome.verdict.label,
      score,
      passingScore: scorer.passingScore,
      passed,
      reason: outcome.verdict.reason,
      validated: base.validated,
      rubricDigest: scorer.rubricDigest,
      independence,
      code: code.scored,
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
    judge: { adapter, model, independence },
    code: code.scored,
  };
}
