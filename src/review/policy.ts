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
import { effortLevel, taskEffort, type TaskEffort } from "../exec/effort.js";
import type { Store } from "../exec/store.js";
import type { PreparedWorkspace } from "../exec/workspace.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type {
  EffectiveFactory,
  EffectiveWorker,
  JsonObject,
  LeafStage,
  Scope,
  Stage,
} from "../model/types.js";
import { diffStats, renderDiff, taskDiff } from "./diff.js";
import { readReviewContext } from "./evidence.js";
import { reviewPrompt } from "./prompt.js";
import { earlierReviews } from "./rounds.js";
import { computeRisk, riskConfig, type ModelTier } from "./risk.js";
import { deriveFamily, workerRole, type RoleMapping } from "./roles.js";
import {
  chooseReviewer,
  reviewerCandidates,
  type AuthorModel,
  type ReviewerCandidate,
} from "./select.js";
import { rawReview, type ReviewSettings } from "./settings.js";

export interface ReviewPolicyOptions {
  /** The machine config's `roles`. Without them a review stage reviews with its worker's own harness. */
  roles?: Readonly<Record<string, RoleMapping>>;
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
  workspace: PreparedWorkspace;
  /** The result protocol of the stage (output schema and the gates it may ask for). */
  protocol: string;
  /** Event context of the stage. */
  context: EventContext;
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
 * The reasoning level the reviewer runs at, highest first (docs/review.md, decision D-run-3):
 *
 * 1. the level the task asked for for this role (`ofs run --effort`);
 * 2. the `reasoningLevel` of the entry the reviewer came from (its `escalation`'s at high risk);
 * 3. the level the review worker itself runs at, but only when the chosen reviewer **is** that
 *    worker as this machine mapped it — the same adapter and the same model. That level is the
 *    role mapping's, or the factory worker's where the mapping names none (`mappedHarness`), and
 *    it was settled for that one model: another entry's model inherits nothing from it and keeps
 *    the agent's default, as it did before a level was resolved here at all.
 *
 * It is resolved here, so `review.assigned.reasoningLevel` is the level the turns of that visit
 * really use: the reviewer's harness is built from the assignment and from nothing else.
 */
function reviewerLevel(
  candidate: ReviewerCandidate,
  reviewWorker: EffectiveWorker,
  effort: TaskEffort,
  role: string | undefined,
): string | undefined {
  const harness = reviewWorker.harness;
  const asMapped =
    candidate.adapter === harness.type && candidate.model === harness.model;
  return (
    effortLevel(effort, role) ??
    candidate.reasoningLevel ??
    (asMapped ? harness.reasoningLevel : undefined)
  );
}

export class ReviewPolicy {
  private readonly roles: Readonly<Record<string, RoleMapping>>;

  constructor(options: ReviewPolicyOptions = {}) {
    this.roles = options.roles ?? {};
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
    const family =
      mapping?.family !== undefined &&
      mapping.adapter === adapter &&
      mapping.model === model
        ? mapping.family
        : deriveFamily(adapter, model);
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
    const authorModel = this.authorModel(factory.workers[author]);
    const tier: RiskTier = risk.tier;
    const choice = chooseReviewer(
      reviewerCandidates(
        this.mappingOf(reviewWorker),
        reviewWorker.harness,
        tier,
      ),
      authorModel,
    );
    const c = choice.candidate;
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
    const level = reviewerLevel(c, reviewWorker, taskEffort(events), role);
    if (level !== undefined) assigned.reasoningLevel = level;
    out.push(
      newEvent("review.assigned", assigned, {
        ...input.context,
        adapter: c.adapter,
        model: c.model,
      }),
    );

    const prompt = reviewPrompt({
      title: `stage \`${stage.name}\``,
      context: readReviewContext(events, input.request),
      diff: renderDiff(diff, settings.maxDiffBytes),
      instructions: stage.prompt,
      standing: {
        visit,
        maxVisits: input.maxVisits,
        earlier: earlierReviews(events, stage.name, visit),
      },
      protocol: input.protocol,
    });
    return { kind: "review", prompt, events: out };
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
