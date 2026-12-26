/**
 * What the numbers of a factory's reviews need of one task, folded from its events in log order:
 * its reviews with their time, turns, verdict and findings, the time between a review that asked
 * for changes and the next one, and how often the task went back after a review. `reviews.ts` sums
 * them over a range.
 *
 * Whether a task went back is what `sent-back.ts` says; this only asks which review stood then.
 */
import {
  emptyFacts,
  FACT_EVENT_TYPES,
  foldTaskFacts,
  type NumbersEvent,
  type TaskFacts,
} from "./facts.js";
import { highRuleOf, type HighRuleMatch } from "../review/high-rule.js";
import { fieldsOf, finiteOf, textOf, type PayloadFields } from "./payload.js";
import {
  emptyTaskSpend,
  foldTaskSpend,
  SPEND_EVENT_TYPES,
  type TaskSpend,
  type TurnSpend,
} from "./spend.js";

/** Event types `foldTaskReviews` reads. Readers may fetch only these. */
export const REVIEW_EVENT_TYPES: readonly string[] = [
  ...new Set([
    ...FACT_EVENT_TYPES,
    ...SPEND_EVENT_TYPES,
    "risk.computed",
    "review.assigned",
    "review.skipped",
    "gate.opened",
    "gate.answered",
    "edge.chosen",
  ]),
];

/** The category of a finding that names none and did not block. */
const NO_CATEGORY = "no category";

export interface ReviewFinding {
  /** Absent when the log has none. */
  severity?: string;
  category: string;
  /** Absent in a review made before findings said it. */
  blocked?: boolean;
  /** It blocked, in a later round, and no earlier round listed it; absent where the log cannot say. */
  late?: boolean;
}

/** Who reviews; each absent where the log does not say. */
interface Reviewer {
  adapter?: string | undefined;
  model?: string | undefined;
}

/** One visit of a review stage; it is a review of the numbers once it has a `verdict`. */
export interface TaskReview {
  stage: string;
  startedAt: number;
  endedAt?: number;
  /** What the log says before the turns ran; a turn's own model wins over it (`reviewerOf`). */
  assigned: Reviewer;
  tier?: string;
  /** The factory's rules for high risk that matched the change. */
  highRules: HighRuleMatch[];
  /** At high risk: it ran on an `escalation`, or there was none; absent where the log says neither. */
  escalation?: "used" | "missing";
  /** The turns of the stage in this visit, as `spend.ts` folded them (corrections included). */
  turns: TurnSpend[];
  verdict?: { at: number; approved: boolean };
  /** 1 for the task's first review with a verdict. */
  round: number;
  findings: ReviewFinding[];
}

/** The next review of the task started this long after one that had asked for changes. */
interface ReviewWait {
  at: number;
  ms: number;
  review: TaskReview;
}

/** The task went back to a stage before the review. */
interface ReviewReturn {
  at: number;
  review: TaskReview;
  /** An answer at a gate sent it back, and nothing else. */
  byGate: boolean;
}

export interface TaskReviews {
  taskId: string;
  facts: TaskFacts;
  spend: TaskSpend;
  /** Reviews that gave a verdict, in order. */
  reviews: TaskReview[];
  waits: ReviewWait[];
  returns: ReviewReturn[];
  /** The visit the task is in or was in last; it is a review once `assigned` is known. */
  visit?: Pick<TaskReview, "stage" | "startedAt" | "tier" | "highRules">;
  /** The review in progress. */
  current?: TaskReview;
  /** The last review, until the next one starts. */
  asked?: TaskReview;
  /** The last review, until the task went back after it. */
  standing?: TaskReview;
  /** A gate was answered since the task entered its stage. */
  answered: boolean;
  /** The last edge followed an answer that sent the work back. */
  gateSentBack: boolean;
  /** The gates an agent asked for in the middle of its work, as `edge.chosen` names them. */
  requested: Set<string>;
  /** What each finding of the task's reviews is known by. */
  seen: Set<string>;
}

export function emptyTaskReviews(taskId: string): TaskReviews {
  return {
    taskId,
    facts: emptyFacts(taskId),
    spend: emptyTaskSpend(taskId),
    reviews: [],
    waits: [],
    returns: [],
    answered: false,
    gateSentBack: false,
    requested: new Set(),
    seen: new Set(),
  };
}

/** A string that is not empty. */
const text = (value: unknown): string | undefined => textOf(value) || undefined;

type Fold = (
  t: TaskReviews,
  event: NumbersEvent,
  payload: PayloadFields,
  at: number,
) => void;

/** `review.assigned`: the visit is a review, and the wait since the one before is over. */
function foldAssigned(
  t: TaskReviews,
  event: NumbersEvent,
  payload: PayloadFields,
): void {
  const { visit, asked } = t;
  if (visit === undefined || visit.stage !== event.stage) return;
  const assigned: Reviewer = {};
  for (const key of ["adapter", "model"] as const) {
    const value = text(payload[key]);
    if (value !== undefined) assigned[key] = value;
  }
  // Another reviewer took the visit over: what the one before it spent is of the same review.
  const turns = t.current?.turns ?? [];
  t.current = { ...visit, assigned, turns, round: 0, findings: [] };
  if (payload["escalated"] === true) t.current.escalation = "used";
  else if (payload["escalationMissing"] === true)
    t.current.escalation = "missing";
  delete t.asked;
  if (asked?.verdict?.approved !== false || asked.endedAt === undefined) return;
  t.waits.push({
    at: visit.startedAt,
    ms: Math.max(0, visit.startedAt - asked.endedAt),
    review: asked,
  });
}

/** What the log holds of a finding's identity (decision 312); nothing without a file. */
function identityOf(finding: PayloadFields): string | undefined {
  const file = text(finding["file"]);
  return file === undefined
    ? undefined
    : JSON.stringify([file, finiteOf(finding["line"]), finding["severity"]]);
}

/** Whether a finding blocked and is new in a later round; undefined where the log cannot say. */
function isLate(
  t: TaskReviews,
  round: number,
  id: string | undefined,
  blocked: boolean | undefined,
): boolean | undefined {
  if (round === 1 || blocked === false) return false;
  if (id !== undefined && t.seen.has(id)) return false;
  return id === undefined ? undefined : blocked;
}

function findingOf(
  t: TaskReviews,
  round: number,
  finding: PayloadFields,
): ReviewFinding {
  const blocks = text(finding["blocks"]);
  const kind = blocks === "none" ? undefined : blocks;
  const blocked = blocks === undefined ? undefined : kind !== undefined;
  const late = isLate(t, round, identityOf(finding), blocked);
  const out: ReviewFinding = {
    category: text(finding["category"]) ?? kind ?? NO_CATEGORY,
  };
  const severity = text(finding["severity"]);
  if (severity !== undefined) out.severity = severity;
  if (blocked !== undefined) out.blocked = blocked;
  if (late !== undefined) out.late = late;
  return out;
}

/** `output.accepted` of the review in progress: its verdict and its findings. */
function foldVerdict(
  t: TaskReviews,
  event: NumbersEvent,
  payload: PayloadFields,
  at: number,
): void {
  const review = t.current;
  if (review === undefined || review.stage !== event.stage) return;
  const outputs = fieldsOf(payload["outputs"]);
  const { verdict } = outputs;
  if (verdict !== "approved" && verdict !== "changes_requested") return;
  // A visit has one accepted output; were there two, the last is the one the task went on with.
  if (review.verdict === undefined) t.reviews.push(review);
  review.verdict = { at, approved: verdict === "approved" };
  review.round = t.reviews.length;
  const listed = Array.isArray(outputs["findings"]) ? outputs["findings"] : [];
  const findings = listed.map(fieldsOf);
  review.findings = findings.map((one) => findingOf(t, review.round, one));
  for (const id of findings.map(identityOf))
    if (id !== undefined) t.seen.add(id);
  t.asked = review;
  t.standing = review;
  t.answered = false;
}

/** The task entered a stage; `back` when that sent it back. */
function foldEntry(
  t: TaskReviews,
  stage: string,
  back: boolean,
  at: number,
): void {
  const review = t.standing;
  const { entered } = t.facts.sendBacks;
  if (review !== undefined) {
    const before = entered.indexOf(stage) < entered.indexOf(review.stage);
    if (back && before) {
      t.returns.push({ at, review, byGate: t.gateSentBack });
      delete t.standing;
    } else if (!back && t.answered && review.verdict?.approved === false) {
      // A person let the task go on past the changes the review asked for: what sends it back
      // from there is not the review.
      delete t.standing;
    }
  }
  t.answered = false;
  t.gateSentBack = false;
}

/** `edge.chosen`: a kickback after no gate but one an agent asked for is the stage's own doing. */
function foldEdge(t: TaskReviews, payload: PayloadFields): void {
  const gates = Array.isArray(payload["afterGates"])
    ? payload["afterGates"]
    : [];
  t.gateSentBack =
    payload["kickback"] === true &&
    (gates.length === 0 ||
      !gates.every((gate) => t.requested.has(textOf(gate) ?? "")));
}

const FOLDS = new Map<string, Fold>([
  [
    "stage.started",
    (t, { stage }, _payload, at) => {
      delete t.current;
      if (stage !== undefined)
        t.visit = { stage, startedAt: at, highRules: [] };
    },
  ],
  [
    "risk.computed",
    (t, { stage }, payload) => {
      if (t.visit === undefined || t.visit.stage !== stage) return;
      const tier = text(payload["tier"]);
      if (tier !== undefined) t.visit.tier = tier;
      const reasons = Array.isArray(payload["reasons"])
        ? payload["reasons"]
        : [];
      t.visit.highRules = reasons.flatMap(
        (reason) => highRuleOf(textOf(reason) ?? "") ?? [],
      );
    },
  ],
  ["review.assigned", foldAssigned],
  [
    "review.skipped",
    (t) => {
      // The round ended without a reviewer: a later review does not end its wait.
      delete t.asked;
    },
  ],
  ["output.accepted", foldVerdict],
  [
    "stage.ended",
    (t, { stage }, _payload, at) => {
      if (t.current === undefined || t.current.stage !== stage) return;
      t.current.endedAt = at;
      delete t.current;
    },
  ],
  [
    "gate.opened",
    (t, { stage }, payload) => {
      const name = `${stage ?? ""}/${textOf(payload["gate"]) ?? ""}`;
      if (payload["mode"] === "requested") t.requested.add(name);
      else t.requested.delete(name);
    },
  ],
  [
    "gate.answered",
    (t) => {
      t.answered = true;
    },
  ],
  ["edge.chosen", (t, _event, payload) => foldEdge(t, payload)],
]);

/** Folds one event into `t` (mutates and returns it). Events must come in log order. */
export function foldTaskReviews(
  t: TaskReviews,
  event: NumbersEvent,
): TaskReviews {
  const at = Date.parse(event.time);
  if (Number.isNaN(at)) return t;
  const turns = t.spend.turns.length;
  const sentBack = t.facts.sendBacks.count;
  foldTaskFacts(t.facts, event);
  foldTaskSpend(t.spend, event);
  const turn = t.spend.turns[turns];
  if (turn?.kind === "stage" && turn.stage === t.current?.stage)
    t.current?.turns.push(turn);
  if (event.type === "visit.counted" && event.stage !== undefined)
    foldEntry(t, event.stage, t.facts.sendBacks.count > sentBack, at);
  FOLDS.get(event.type)?.(t, event, fieldsOf(event.payload), at);
  return t;
}

/** The reviews of one task from its events. */
export function taskReviews(
  taskId: string,
  events: readonly NumbersEvent[],
): TaskReviews {
  const t = emptyTaskReviews(taskId);
  for (const event of events) foldTaskReviews(t, event);
  return t;
}

/** Who ran the review: the adapter and model of its last turn that names one, else who was assigned. */
export function reviewerOf({ turns, assigned }: TaskReview): Reviewer {
  const ran = turns.findLast(({ model }) => text(model) !== undefined);
  if (ran?.model === undefined) return assigned;
  return { adapter: ran.adapter ?? assigned.adapter, model: ran.model };
}
