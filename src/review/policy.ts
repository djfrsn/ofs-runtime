/**
 * The review policy, as the executor uses it at a review stage (`x-ofs.review`):
 *
 * 1. When the stage is entered: compute the risk tier (`risk.computed`). Low: no reviewer turn,
 *    the stage completes with a synthetic result (`review.skipped`). Medium or high: choose the
 *    reviewer (`assign.ts`, `review.assigned`) and build the review prompt.
 * 2. For each turn of the visit: run the turn on the recorded reviewer (read back from the log,
 *    so a turn issued again after a crash goes to the same reviewer), in a new session. When that
 *    reviewer's agent is at its usage limit, another one that is free takes the visit over.
 */
import type {
  EventContext,
  NewEvent,
  OfsEvent,
  PayloadMap,
  RiskTier,
} from "../exec/events.js";
import { newEvent } from "../exec/events.js";
import type { AttendedRule } from "../exec/attended.js";
import { answersForReview } from "../exec/edge-gate.js";
import { workEvents } from "../exec/rounds.js";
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
import {
  assignReviewer,
  takeOver,
  type AssignAsk,
  type DeclaredLevel,
  type LimitInTheWay,
  type ReviewAssignment,
  type TakenOver,
} from "./assign.js";
import { diffStats, renderDiff, taskDiff } from "./diff.js";
import {
  readReviewContext,
  withAnswers,
  withDecisions,
  type LooseEvent,
} from "./evidence.js";
import { criterionIds, judgeReview, type ReviewRules } from "./judge.js";
import { repositoryFiles } from "./place-files.js";
import { reviewPrompt, type ReviewPromptInput } from "./prompt.js";
import { previousReviewHead, repairDiff } from "./repair.js";
import { earlierReviews } from "./rounds.js";
import { computeRisk, riskConfig, type ModelTier } from "./risk.js";
import { deriveFamily, workerRole, type RoleMapping } from "./roles.js";
import { reviewerCandidates, type AuthorModel } from "./select.js";
import type { RuledReviewSettings } from "./rules.js";
import { rawReview } from "./settings.js";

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

/** What the reviewer of a visit is chosen from. */
interface AssignInput {
  factory: EffectiveFactory;
  store: Store;
  taskId: string;
  stage: LeafStage;
  settings: RuledReviewSettings;
  visit: number;
  /** Event context of the stage. */
  context: EventContext;
  /** Which limit is in the way of a reviewer's turn. Without it none is. */
  limitInTheWay?: LimitInTheWay | undefined;
}

type AuthorSetting = Pick<RuledReviewSettings, "author"> &
  Partial<Pick<RuledReviewSettings, "rules">>;

export interface ReviewPlanInput extends AssignInput {
  request: string;
  /** How many times the task may enter the stage (`x-ofs.maxVisits`). */
  maxVisits: number;
  /** What the log says of this entry of the stage: whether the limit counts it, and what let it past. */
  entry?: PayloadMap["visit.counted"] | undefined;
  workspace: PreparedWorkspace;
  /** The result protocol of the stage (output schema and the gates it may ask for). */
  protocol: string;
  /** The task's open recorded decisions, one per line (`exec/decisions.ts`); absent without any. */
  decisions?: string[] | undefined;
}

export type ReviewPlan =
  | { kind: "skip"; outputs: JsonObject; events: NewEvent[] }
  | { kind: "review"; prompt: string; events: NewEvent[] };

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

/** Whether the stage is a review (`x-ofs.review`). */
export function isReview({ ext }: Pick<Stage, "ext">): boolean {
  const value = rawReview(ext);
  return value !== undefined && value !== null && value !== false;
}

function isReviewStage(
  factory: Pick<EffectiveFactory, "blueprint">,
  name: string | undefined,
): boolean {
  if (name === undefined) return false;
  const stage = findStage(factory, name);
  return stage !== undefined && isReview(stage);
}

/**
 * The worker whose stage produced the change under review: `x-ofs.review.author` when set; else
 * the worker of the latest non-review stage with a `workspace.committed` event in the task; else
 * the worker of the latest non-review leaf stage that ended; else the foreman.
 */
function findAuthor(
  events: readonly OfsEvent[],
  factory: EffectiveFactory,
  settings: AuthorSetting,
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

/**
 * What a stage's turn goes on with (`stepTurn`): for a review stage the outputs with the derived
 * verdict, or the reason to ask again; for any other stage the outputs as they came. Here and not
 * in `judge.ts`, which commands that review nothing load for the result shape: this reads the log.
 */
export async function acceptReviewOutputs(input: {
  /** What a review stage's reviews are judged by; undefined for any other stage. */
  rules: ReviewRules | undefined;
  outputs: JsonObject;
  events: () => readonly LooseEvent[];
  request: string;
  /** Where the task's repositories are: a review names files of them. */
  workspace: PreparedWorkspace;
}): Promise<{ outputs: JsonObject; reject?: undefined } | { reject: string }> {
  if (!input.rules) return { outputs: input.outputs };
  const expected = criterionIds(
    readReviewContext(input.events(), input.request),
  );
  const judged = judgeReview(
    input.outputs,
    expected,
    input.rules,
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

  /** The review worker as each reviewer of its role that is not for high risk alone. */
  reviewersOf(worker: EffectiveWorker): EffectiveWorker[] {
    const { harness } = worker;
    return reviewerCandidates(
      this.mappingOf(worker),
      harness,
      "medium",
      this.attended?.mayRun,
    ).map(({ adapter, model }) => ({
      ...worker,
      harness: { ...harness, type: adapter, model },
    }));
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
    const events = workEvents(store, taskId);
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

    out.push(...assignReviewer(this.askFor(input, events, risk.tier)));

    const earlier = earlierReviews(events, stage.name, visit);
    const ask: ReviewPromptInput = {
      title: `stage \`${stage.name}\``,
      context: withAnswers(
        withDecisions(
          readReviewContext(events, input.request),
          input.decisions,
        ),
        answersForReview(events),
      ),
      diff: renderDiff(diff, settings.maxDiffBytes),
      rules: settings.rules,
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

  /** What the choice of a visit's reviewer is made from. */
  private askFor(
    input: Omit<AssignInput, "settings"> & { settings: AuthorSetting },
    events: readonly OfsEvent[],
    tier: RiskTier,
  ): AssignAsk {
    const { factory, store, taskId, stage, settings, visit, context } = input;
    const reviewWorker = factory.workers[stage.worker];
    if (!reviewWorker)
      throw new Error(
        `stage ${stage.name} is staffed by unknown worker ${stage.worker}`,
      );
    const author = findAuthor(events, factory, settings);
    return {
      store,
      taskId,
      events,
      stage: stage.name,
      visit,
      tier,
      context,
      reviewWorker,
      mapping: this.mappingOf(reviewWorker),
      rule: this.attended,
      author,
      authorModel: this.authorModel(asItRan(events, author, factory)),
      rules: settings.rules?.digest,
      declared: this.declaredLevel,
      limitInTheWay: input.limitInTheWay,
    };
  }

  /**
   * Who checks a merged change in a QA task, as its `qa.assigned`: chosen as a reviewer of high
   * risk is, with the reviewers of the checked task (`checked` is its log) left out while another
   * candidate is there.
   */
  checker(
    input: Omit<AssignInput, "settings"> & { checked: readonly OfsEvent[] },
  ): NewEvent[] {
    const { checked, store, taskId } = input;
    const reviews = checked.flatMap((e) =>
      e.type === "review.assigned" ? [e.payload] : [],
    );
    const settings: AuthorSetting = {};
    const last = reviews.at(-1);
    if (last !== undefined) settings.author = last.author;
    const ask = this.askFor({ ...input, settings }, checked, "high");
    return assignReviewer({
      ...ask,
      events: workEvents(store, taskId),
      check: {
        reviewers: reviews,
        mappings: reviews.map(({ role }) => this.roles[role]),
      },
    });
  }

  /**
   * For a visit whose reviewer's agent is at its usage limit: the events that give it to another
   * one, or which other agents the task waits for beside its own. Undefined without a reviewer.
   */
  takeOver(input: AssignInput): TakenOver | undefined {
    const { store, taskId, stage, visit } = input;
    const current = this.assigned(store, taskId, stage.name, visit);
    if (current === undefined) return undefined;
    const events = workEvents(store, taskId);
    const risk = events.findLast(
      (e) => e.type === "risk.computed" && e.stage === stage.name,
    );
    const tier = risk?.type === "risk.computed" ? risk.payload.tier : "medium";
    return takeOver(this.askFor(input, events, tier), current);
  }

  /** The reviewer recorded last for a visit of a review stage, read from the log. */
  assigned(
    store: Store,
    taskId: string,
    stage: string,
    visit: number,
  ): ReviewAssignment | undefined {
    const events = workEvents(store, taskId);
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
    assigned: Pick<ReviewAssignment, "adapter" | "model" | "reasoningLevel">,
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
