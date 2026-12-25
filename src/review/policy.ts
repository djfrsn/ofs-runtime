/**
 * The review policy, as the executor uses it at a review stage (`x-ofs.review`):
 *
 * 1. When the stage is entered: compute the risk tier (`risk.computed`). Low: no reviewer turn,
 *    the stage completes with a synthetic result (`review.skipped`). Medium or high: choose the
 *    most independent reviewer (`review.assigned`) and build the review prompt.
 * 2. For each turn of the visit: run the turn on the recorded reviewer (read back from the log,
 *    so a turn issued again after a crash goes to the same reviewer), in a new session.
 */
import type {
  EventContext,
  NewEvent,
  OfsEvent,
  PayloadMap,
  RiskTier,
} from "../exec/events.js";
import { newEvent } from "../exec/events.js";
import { passedOverEvent, type AttendedRule } from "../exec/attended.js";
import { askedAnswers } from "../exec/edge-gate.js";
import { effortLevel, taskEffort, type TaskEffort } from "../exec/effort.js";
import type { Store } from "../exec/store.js";
import type { PreparedWorkspace } from "../exec/workspace.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { syncedTarget } from "../deliver/state.js";
import type {
  EffectiveFactory,
  EffectiveWorker,
  JsonObject,
  LeafStage,
  Scope,
  Stage,
} from "../model/types.js";
import type { AdapterConfig } from "../harness/adapters.js";
import { diffStats, renderDiff, taskDiff } from "./diff.js";
import { eligibleReviewers } from "./eligible.js";
import {
  readReviewContext,
  withAnswers,
  withDecisions,
  type LooseEvent,
} from "./evidence.js";
import { criterionIds, judgeReview } from "./judge.js";
import { repositoryFiles } from "./place-files.js";
import { reviewPrompt, type ReviewPromptInput } from "./prompt.js";
import { previousReviewHead, repairDiff } from "./repair.js";
import { earlierReviews } from "./rounds.js";
import { computeRisk, riskConfig, type ModelTier } from "./risk.js";
import { deriveFamily, workerRole, type RoleMapping } from "./roles.js";
import {
  chooseReviewer,
  type AuthorModel,
  type ReviewerCandidate,
} from "./select.js";
import { rawReview, type ReviewSettings } from "./settings.js";

/**
 * The reasoning level a worker declares in the **factory files** (its own `harness`, `model` or
 * `workerDefaults`), before this machine's roles replaced its harness, and only when the given
 * adapter can select a level at all — the same condition `mappedHarness` keeps it under. The
 * runtime answers it, because only it holds the factory as its files resolve and the adapters.
 */
export type DeclaredLevel = (
  workerId: string,
  adapter: string,
) => string | undefined;

export interface ReviewPolicyOptions {
  /** The machine config's `roles`. Without them a review stage reviews with its worker's own harness. */
  roles?: Readonly<Record<string, RoleMapping>>;
  /** The level a worker declares in the factory files (above). Without it there is no fallback. */
  declaredLevel?: DeclaredLevel;
  /** For the tasks nobody attends: which agents may review them. Without it every agent may. */
  attended?: AttendedRule | undefined;
}

/**
 * The review policy of one factory on this machine: the roles it maps, and the reasoning level
 * each worker declares in the factory's own files — read from the factory as its files resolve
 * (before `applyRoles` replaced any harness), and only for an adapter that can select a level,
 * the condition `mappedHarness` keeps such a level under.
 */
export function reviewPolicyFor(
  roles: Readonly<Record<string, RoleMapping>>,
  factory: Pick<EffectiveFactory, "workers">,
  adapters: Readonly<Record<string, AdapterConfig>>,
  attended?: AttendedRule,
): ReviewPolicy {
  return new ReviewPolicy({
    roles,
    attended,
    declaredLevel: (workerId, adapter) => {
      const level = factory.workers[workerId]?.harness.reasoningLevel;
      const selectable =
        adapters[adapter]?.capabilities.reasoningLevel === true;
      return level !== undefined && selectable ? level : undefined;
    },
  });
}

export interface ReviewPlanInput {
  factory: EffectiveFactory;
  store: Store;
  taskId: string;
  request: string;
  stage: LeafStage;
  settings: ReviewSettings;
  visit: number;
  /** How many times the task may enter the stage (`x-ofs.maxVisits`). */
  maxVisits: number;
  /** What the log says of this entry of the stage: whether the limit counts it, and what let it past. */
  entry?: PayloadMap["visit.counted"] | undefined;
  workspace: PreparedWorkspace;
  /** The result protocol of the stage (output schema and the gates it may ask for). */
  protocol: string;
  /** Event context of the stage. */
  context: EventContext;
  /** The task's open recorded decisions, one per line (`exec/decisions.ts`); absent without any. */
  decisions?: string[] | undefined;
}

export type ReviewPlan =
  | { kind: "skip"; outputs: JsonObject; events: NewEvent[] }
  | { kind: "review"; prompt: string; events: NewEvent[] };

export type ReviewAssignment = PayloadMap["review.assigned"];

/** A stage of the blueprint by name, at any depth. */
function findStage(
  factory: Pick<EffectiveFactory, "blueprint">,
  name: string,
): Stage | undefined {
  const walk = (scope: Scope): Stage | undefined => {
    for (const stage of Object.values(scope.stages)) {
      if (stage.name === name) return stage;
      if (stage.kind === "scope") {
        const inner = walk(stage.scope);
        if (inner) return inner;
      }
    }
    return undefined;
  };
  return factory.blueprint ? walk(factory.blueprint.root) : undefined;
}

function isReviewStage(
  factory: Pick<EffectiveFactory, "blueprint">,
  name: string | undefined,
): boolean {
  if (name === undefined) return false;
  const stage = findStage(factory, name);
  const value = stage ? rawReview(stage.ext) : undefined;
  return value !== undefined && value !== null && value !== false;
}

/**
 * The worker whose stage produced the change under review: `x-ofs.review.author` when set; else
 * the worker of the latest non-review stage with a `workspace.committed` event in the task; else
 * the worker of the latest non-review leaf stage that ended; else the foreman.
 */
function findAuthor(
  events: readonly OfsEvent[],
  factory: EffectiveFactory,
  settings: ReviewSettings,
): string {
  if (settings.author !== undefined) return settings.author;
  const pick = (type: OfsEvent["type"]): string | undefined => {
    for (const e of events.toReversed()) {
      if (
        e.type !== type ||
        e.worker === undefined ||
        isReviewStage(factory, e.stage)
      )
        continue;
      if (
        type === "stage.ended" &&
        findStage(factory, e.stage ?? "")?.kind !== "leaf"
      )
        continue;
      return e.worker;
    }
    return undefined;
  };
  return pick("workspace.committed") ?? pick("stage.ended") ?? factory.foreman;
}

/**
 * The author with the adapter and model that wrote the change: those of the last stage turn
 * before its latest commit, in the stage that committed; without a commit, of its last stage
 * turn. The machine's mapping of its role may have been edited since, and a later turn of the
 * same worker may have run on another model and changed nothing.
 */
function asItRan(
  events: readonly OfsEvent[],
  author: string,
  factory: EffectiveFactory,
): EffectiveWorker | undefined {
  const worker = factory.workers[author];
  const own = events.filter(
    (e) => e.worker === author && !isReviewStage(factory, e.stage),
  );
  const wrote = own.findLast((e) => e.type === "workspace.committed");
  const ran = own.findLast(
    (e) =>
      e.type === "turn.started" &&
      e.payload.kind === "stage" &&
      (wrote === undefined || (e.stage === wrote.stage && e.seq < wrote.seq)),
  );
  if (!worker || ran?.adapter === undefined || ran.model === undefined)
    return worker;
  return {
    ...worker,
    harness: { ...worker.harness, type: ran.adapter, model: ran.model },
  };
}

/** Every `x-risk` a model wrote in the task's accepted outputs, in log order. */
function modelTiers(events: readonly OfsEvent[]): ModelTier[] {
  const out: ModelTier[] = [];
  for (const e of events) {
    if (e.type !== "output.accepted") continue;
    const outputs = e.payload.outputs;
    if (
      typeof outputs !== "object" ||
      outputs === null ||
      Array.isArray(outputs) ||
      !("x-risk" in outputs)
    )
      continue;
    const value = outputs["x-risk"];
    out.push({
      stage: e.stage ?? "?",
      value: typeof value === "string" ? value : JSON.stringify(value),
    });
  }
  return out;
}

/** What `reviewerLevel` resolves the level of one visit's reviewer from. */
interface ReviewerLevelAsk {
  candidate: ReviewerCandidate;
  reviewWorker: EffectiveWorker;
  effort: TaskEffort;
  role: string | undefined;
  /** `ReviewPolicyOptions.declaredLevel`, or nothing when the caller gave none. */
  declared: DeclaredLevel | undefined;
}

/**
 * The reasoning level the reviewer runs at, highest first (docs/review.md, decision 398):
 *
 * 1. the level the task asked for for this role (`ofs run --effort`);
 * 2. the `reasoningLevel` of the entry the reviewer came from — the role's own mapping, one of
 *    its `candidates`, or the `escalation` of either at high risk;
 * 3. the level the review worker declares in the factory files, which belongs to the worker and
 *    not to any one entry, so whichever model reviews keeps it (`declaredLevel`, which the
 *    runtime answers only for an adapter that can select a level);
 * 4. else nothing, and the agent's own default stands.
 *
 * The already-mapped harness is deliberately not read: its level is the primary mapping's where
 * the mapping names one, and lending that to another entry's model would raise a review nobody
 * asked to raise.
 *
 * It is resolved here, so `review.assigned.reasoningLevel` is the level the turns of that visit
 * really use: the reviewer's harness is built from the assignment and from nothing else.
 */
function reviewerLevel(ask: ReviewerLevelAsk): string | undefined {
  const { candidate } = ask;
  return (
    effortLevel(ask.effort, ask.role) ??
    candidate.reasoningLevel ??
    ask.declared?.(ask.reviewWorker.id, candidate.adapter)
  );
}

/**
 * What a stage's turn goes on with (`stepTurn`): for a review stage the outputs with the derived
 * verdict, or the reason to ask again; for any other stage the outputs as they came. Here and not
 * in `judge.ts`, which commands that review nothing load for the result shape: this reads the log.
 */
export async function acceptReviewOutputs(input: {
  review: boolean;
  outputs: JsonObject;
  events: () => readonly LooseEvent[];
  request: string;
  /** Where the task's repositories are: a review names files of them. */
  workspace: PreparedWorkspace;
}): Promise<{ outputs: JsonObject; reject?: undefined } | { reject: string }> {
  if (!input.review) return { outputs: input.outputs };
  const expected = criterionIds(
    readReviewContext(input.events(), input.request),
  );
  const judged = judgeReview(
    input.outputs,
    expected,
    await repositoryFiles(input.workspace),
  );
  return judged.ok
    ? { outputs: judged.value.outputs }
    : { reject: judged.error };
}

export class ReviewPolicy {
  private readonly roles: Readonly<Record<string, RoleMapping>>;
  private readonly declaredLevel: DeclaredLevel | undefined;
  private readonly attended: AttendedRule | undefined;

  constructor(options: ReviewPolicyOptions = {}) {
    this.roles = options.roles ?? {};
    this.declaredLevel = options.declaredLevel;
    this.attended = options.attended;
  }

  private mappingOf(
    worker: EffectiveWorker | undefined,
  ): RoleMapping | undefined {
    const role = worker ? workerRole(worker) : undefined;
    return role !== undefined ? this.roles[role] : undefined;
  }

  /** The author's adapter, model and family (a role mapping's `family` overrides the derived one). */
  authorModel(worker: EffectiveWorker | undefined): AuthorModel {
    if (!worker)
      return { adapter: "unknown", model: "unknown", family: "unknown" };
    const { type: adapter, model } = worker.harness;
    const mapping = this.mappingOf(worker);
    // A candidate of the role may have done the work (`src/exec/attended.ts`).
    const ran = [mapping, ...(mapping?.candidates ?? [])].find(
      (entry) => entry?.adapter === adapter && entry.model === model,
    );
    const family = ran?.family ?? deriveFamily(adapter, model);
    return { adapter, model, family };
  }

  /** Computes the risk and, unless it is low, chooses the reviewer and builds the review prompt. */
  async plan(input: ReviewPlanInput): Promise<ReviewPlan> {
    const { factory, store, taskId, stage, visit, settings } = input;
    const events = store.events(taskId);
    const created = events.find((e) => e.type === "task.created");
    const declared =
      created?.type === "task.created" ? created.payload.risk : undefined;
    const diff = await taskDiff(
      input.workspace,
      store.paths,
      taskId,
      workspaceRecord(events),
      syncedTarget(events),
    );
    const risk = computeRisk({
      config: riskConfig(factory),
      diff: diffStats(diff),
      declared,
      model: modelTiers(events),
    });
    const out: NewEvent[] = [
      newEvent("risk.computed", { visit, ...risk }, input.context),
    ];

    if (risk.tier === "low") {
      const reason = "risk tier low: machine checks only, no reviewer turn";
      out.push(
        newEvent(
          "review.skipped",
          { visit, tier: risk.tier, reason },
          input.context,
        ),
      );
      return {
        kind: "skip",
        outputs: { verdict: "approved", findings: [], skipped: true, reason },
        events: out,
      };
    }

    const reviewWorker = factory.workers[stage.worker];
    if (!reviewWorker)
      throw new Error(
        `stage ${stage.name} is staffed by unknown worker ${stage.worker}`,
      );
    const author = findAuthor(events, factory, settings);
    const authorModel = this.authorModel(asItRan(events, author, factory));
    const tier: RiskTier = risk.tier;
    const { candidates, passing } = eligibleReviewers(
      reviewWorker,
      this.mappingOf(reviewWorker),
      tier,
      this.attended,
    );
    const choice = chooseReviewer(candidates, authorModel);
    const c = choice.candidate;
    const reviewerContext: EventContext = {
      ...input.context,
      adapter: c.adapter,
      model: c.model,
    };
    if (passing !== undefined) {
      passing.takes = { harness: c.adapter, model: c.model };
      out.push(passedOverEvent(store, taskId, passing, reviewerContext));
    }
    const role = workerRole(reviewWorker);
    const assigned: ReviewAssignment = {
      visit,
      role: role ?? "(none)",
      adapter: c.adapter,
      model: c.model,
      author,
      authorAdapter: authorModel.adapter,
      authorModel: authorModel.model,
      independence: choice.independence,
      escalated: c.escalated,
      escalationMissing: c.escalationMissing,
    };
    const level = reviewerLevel({
      candidate: c,
      reviewWorker,
      effort: taskEffort(events),
      role,
      declared: this.declaredLevel,
    });
    if (level !== undefined) assigned.reasoningLevel = level;
    out.push(newEvent("review.assigned", assigned, reviewerContext));

    const earlier = earlierReviews(events, stage.name, visit);
    const ask: ReviewPromptInput = {
      title: `stage \`${stage.name}\``,
      context: withAnswers(
        withDecisions(
          readReviewContext(events, input.request),
          input.decisions,
        ),
        askedAnswers(events),
      ),
      diff: renderDiff(diff, settings.maxDiffBytes),
      instructions: stage.prompt,
      standing: { ...input.entry, visit, maxVisits: input.maxVisits, earlier },
      protocol: input.protocol,
    };
    // From the second review on, the thing under review is the repair (docs/review.md).
    if (earlier.length > 0)
      ask.repair = await repairDiff({
        workspace: input.workspace,
        diff,
        since: previousReviewHead(events, stage.name, visit),
        review: earlier.length,
        maxBytes: settings.maxDiffBytes,
      });
    return { kind: "review", prompt: reviewPrompt(ask), events: out };
  }

  /** The reviewer recorded for a visit of a review stage, read from the log. */
  assigned(
    store: Store,
    taskId: string,
    stage: string,
    visit: number,
  ): ReviewAssignment | undefined {
    const events = store.events(taskId);
    for (const e of events.toReversed()) {
      if (
        e.type === "review.assigned" &&
        e.stage === stage &&
        e.payload.visit === visit
      )
        return e.payload;
    }
    return undefined;
  }

  /** The review worker with the chosen reviewer's harness. Its own system prompt stays. */
  reviewer(
    worker: EffectiveWorker,
    assigned: ReviewAssignment,
  ): EffectiveWorker {
    const harness: EffectiveWorker["harness"] = {
      type: assigned.adapter,
      model: assigned.model,
    };
    if (assigned.reasoningLevel !== undefined)
      harness.reasoningLevel = assigned.reasoningLevel;
    if (worker.harness.auth !== undefined) harness.auth = worker.harness.auth;
    return { ...worker, harness };
  }
}
