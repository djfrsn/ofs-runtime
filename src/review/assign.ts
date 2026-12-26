/**
 * Giving a visit of a review stage its reviewer: the choice (`select.ts`) among the reviewers the
 * task may have (`eligible.ts`), as the events that record it; and another one when the reviewer's
 * agent is at its usage limit.
 */
import { passedOverEvent, type AttendedRule } from "../exec/attended.js";
import { effortLevel, taskEffort } from "../exec/effort.js";
import type {
  EventContext,
  NewEvent,
  OfsEvent,
  PayloadMap,
  RiskTier,
} from "../exec/events.js";
import { newEvent } from "../exec/events.js";
import type { LimitWait } from "../exec/agent-limits.js";
import type { Store } from "../exec/store.js";
import type { EffectiveWorker } from "../model/types.js";
import {
  eligibleCheckers,
  eligibleReviewers,
  type Reviewed,
} from "./eligible.js";
import { workerRole, type RoleMapping } from "./roles.js";
import {
  chooseReviewer,
  reviewerCandidates,
  type AuthorModel,
  type ReviewerCandidate,
} from "./select.js";
import {
  choiceRecord,
  isAmong,
  reviewerStanding,
  type LimitOfReviewer,
} from "./turns.js";

export type ReviewAssignment = PayloadMap["review.assigned"];

/** The other agents a waiting review goes on with, as `turn.limited` names them. */
type OtherAgents = NonNullable<PayloadMap["turn.limited"]["others"]>;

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

/** The limit in the way of a worker's turn for the task; undefined while its agent may be asked. */
export type LimitInTheWay = (worker: EffectiveWorker) => LimitWait | undefined;

export interface AssignAsk {
  store: Store;
  taskId: string;
  /** The task's log. */
  events: readonly OfsEvent[];
  stage: string;
  visit: number;
  tier: RiskTier;
  /** Event context of the stage. */
  context: EventContext;
  reviewWorker: EffectiveWorker;
  /** What this machine maps the review worker's role to. */
  mapping: RoleMapping | undefined;
  /** For a task nobody attends: which agents may review it. */
  rule: AttendedRule | undefined;
  /** The worker that wrote the change, and the model it did so on. */
  author: string;
  authorModel: AuthorModel;
  declared: DeclaredLevel | undefined;
  /** The digest of the rules the review is judged by; absent for the check of a merged change. */
  rules?: string | undefined;
  limitInTheWay: LimitInTheWay | undefined;
  /** Set for the check of a merged change: who had reviewed it, and what their role maps to. */
  check?: Reviewed;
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
function reviewerLevel(
  { events, reviewWorker, declared }: AssignAsk,
  candidate: ReviewerCandidate,
): string | undefined {
  return (
    effortLevel(taskEffort(events), workerRole(reviewWorker)) ??
    candidate.reasoningLevel ??
    declared?.(reviewWorker.id, candidate.adapter)
  );
}

const limitOfReviewer =
  ({ reviewWorker, limitInTheWay }: AssignAsk): LimitOfReviewer =>
  ({ adapter, model }) =>
    limitInTheWay?.({ ...reviewWorker, harness: { type: adapter, model } });

/** Chooses the reviewer, or who checks a merged change; throws `NoAgentError` when none may work on the task. */
export function assignReviewer(ask: AssignAsk): NewEvent[] {
  const { store, taskId, reviewWorker, mapping, tier, authorModel } = ask;
  const out: NewEvent[] = [];
  const { check, rule } = ask;
  const type = check === undefined ? "review.assigned" : "qa.assigned";
  const { candidates, passing } =
    check === undefined
      ? eligibleReviewers(reviewWorker, mapping, tier, rule)
      : eligibleCheckers(reviewWorker, mapping, rule, check);
  const limitOf = limitOfReviewer(ask);
  // With one reviewer there is nothing to choose, to read or to say.
  const standing =
    candidates.length > 1
      ? reviewerStanding({ ...ask, limitOf, type })
      : undefined;
  const choice = chooseReviewer(candidates, authorModel, standing);
  const c = choice.candidate;
  const context = { ...ask.context, adapter: c.adapter, model: c.model };
  if (passing !== undefined) {
    passing.takes = { harness: c.adapter, model: c.model };
    out.push(passedOverEvent(store, taskId, passing, context));
  }
  const assigned: ReviewAssignment = {
    visit: ask.visit,
    role: workerRole(reviewWorker) ?? "(none)",
    adapter: c.adapter,
    model: c.model,
    author: ask.author,
    authorAdapter: authorModel.adapter,
    authorModel: authorModel.model,
    independence: choice.independence,
    escalated: c.escalated,
    escalationMissing: c.escalationMissing,
  };
  const level = reviewerLevel(ask, c);
  if (level !== undefined) assigned.reasoningLevel = level;
  if (ask.rules !== undefined) assigned.rules = ask.rules;
  if (standing !== undefined) {
    const { lastReviewAt } = standing;
    const read = { lastReviewAt, limitOf };
    Object.assign(
      assigned,
      choiceRecord(candidates, authorModel, choice, read),
    );
  }
  out.push(
    check === undefined
      ? newEvent("review.assigned", assigned, context)
      : newEvent(
          "qa.assigned",
          { ...assigned, reviewed: isAmong(check.reviewers, c) },
          context,
        ),
  );
  return out;
}

/** The events that give the review to another reviewer, or who else the task waits for. */
export type TakenOver =
  | { events: NewEvent[]; others?: undefined }
  | { others: OtherAgents; events?: undefined };

/** For a visit whose reviewer's agent is at its limit: another one, when an agent is free. */
export function takeOver(
  ask: AssignAsk,
  { adapter, model }: ReviewAssignment,
): TakenOver {
  const { reviewWorker, mapping, tier, rule } = ask;
  const limitOf = limitOfReviewer(ask);
  const rest = reviewerCandidates(
    mapping,
    reviewWorker.harness,
    tier,
    rule?.mayRun,
  ).filter((c) => c.adapter !== adapter || c.model !== model);
  const waits = rest.flatMap((c) => limitOf(c) ?? []);
  if (waits.length < rest.length) return { events: assignReviewer(ask) };
  const own = limitOf({ adapter, model })?.agent;
  const others = new Map<string, OtherAgents[number]>();
  for (const c of rest) {
    const wait = limitOf(c);
    if (wait === undefined || wait.agent === own) continue;
    const { agent, what } = wait;
    others.set(agent, { harness: c.adapter, agent, what });
  }
  return { others: [...others.values()] };
}
