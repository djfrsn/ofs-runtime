/**
 * The pure folds of the visit routes (`visit.ts`): which events begin and end the visits of a
 * task, the kind of an event, and one visit in depth from the events of its range (its checks,
 * its permissions, the runtime's commits, its turns). No store and no clock.
 *
 * A visit is named by `n`, its place among the task's `stage.started` events counted from 1
 * (`course-types.ts`). Its range runs from its `stage.started` to the next one of the task.
 */
import type { ToolCallRecord } from "../../../model/types.js";
import { z } from "zod";
import {
  addTurnCost,
  emptyCost,
  type VisitEvent,
} from "../../../numbers/index.js";
import {
  fieldsOf,
  finiteOf,
  flagOf,
  textOf,
  type PayloadFields,
} from "../../../numbers/payload.js";
import { startsVisit } from "./course.js";
import { setIf, textsOf } from "./lenient-fields.js";
import type {
  TaskVisitResponse,
  VisitCheckRunView,
  VisitCheckView,
  VisitCommitView,
  VisitEventKind,
  VisitPermissionView,
  VisitTurnView,
} from "./visit-types.js";

// ---------------------------------------------------------------------------
// The kind of an event
// ---------------------------------------------------------------------------

export const VISIT_KINDS: readonly VisitEventKind[] = [
  "turns",
  "checks",
  "permissions",
  "commits",
  "gates",
  "errors",
  "runtime",
  "other",
];

const KIND_OF_TYPE = new Map<string, VisitEventKind>([
  ["error", "errors"],
  ["visit.limit", "errors"],
  ["check.ran", "checks"],
  ["permission.decided", "permissions"],
  ["workspace.committed", "commits"],
  ["step.committed", "runtime"],
  ["work.stopped", "runtime"],
  ["slot.waited", "runtime"],
  ["queue.started", "runtime"],
  ["visit.counted", "runtime"],
  ["turn.corrected", "runtime"],
  ["workspace.prepared", "runtime"],
  ["workspace.lock_removed", "runtime"],
]);

const KIND_OF_PREFIX: readonly [string, VisitEventKind][] = [
  ["turn.", "turns"],
  ["command.", "checks"],
  ["gate.", "gates"],
  ["runner.", "runtime"],
  ["scope.", "runtime"],
  ["session.", "runtime"],
];

/**
 * The kind an event is counted and asked for by, from its type alone. Something that failed or
 * was rejected is an error whatever it is of; a type this version does not know is `other`.
 */
export function kindOf(type: string): VisitEventKind {
  const named = KIND_OF_TYPE.get(type);
  if (named !== undefined) return named;
  if (type.endsWith(".failed") || type.endsWith(".rejected")) return "errors";
  const prefixed = KIND_OF_PREFIX.find(([prefix]) => type.startsWith(prefix));
  return prefixed === undefined ? "other" : prefixed[1];
}

// ---------------------------------------------------------------------------
// The visits of a task
// ---------------------------------------------------------------------------

/** Event types `foldVisitIndex` reads. Readers may fetch only these. */
export const VISIT_INDEX_TYPES: readonly string[] = [
  "stage.started",
  "stage.ended",
  "visit.counted",
];

/** One visit as the index knows it: where it begins and how it ended. */
export interface VisitSpan {
  n: number;
  stage: string;
  visit: number;
  /** The sequence number of its `stage.started`: the first of its range. */
  seq: number;
  startedAt: string;
  endedAt?: string;
  worker?: string;
  /** The commit it began on (`stage.started`) and the one it ended on (`stage.ended`). */
  baseCommit?: string;
  headCommit?: string;
  maxVisits?: number;
}

/** The visits of a task in the order it entered them, and the counts not yet given to one. */
export interface VisitIndex {
  spans: VisitSpan[];
  /** The last `visit.counted` of each stage: it is written right before its `stage.started`. */
  counted: Map<string, { visit: number; maxVisits: number }>;
}

export function emptyVisitIndex(): VisitIndex {
  return { spans: [], counted: new Map() };
}

/** Folds one event into `index` (mutates it). Events must come in log order. */
export function foldVisitIndex(
  index: VisitIndex,
  event: VisitEvent,
  seq: number,
): void {
  const payload = fieldsOf(event.payload);
  const visit = finiteOf(payload["visit"]);
  if (startsVisit(event)) {
    const span: VisitSpan = {
      n: index.spans.length + 1,
      stage: event.stage,
      visit: visit ?? 1,
      seq,
      startedAt: event.time,
    };
    setIf(span, "worker", event.worker);
    setIf(span, "baseCommit", textOf(payload["headCommit"]));
    const counted = index.counted.get(event.stage);
    if (counted?.visit === span.visit) span.maxVisits = counted.maxVisits;
    index.counted.delete(event.stage);
    index.spans.push(span);
    return;
  }
  if (event.stage === undefined) return;
  if (event.type === "visit.counted") {
    const maxVisits = finiteOf(payload["maxVisits"]);
    if (visit !== undefined && maxVisits !== undefined)
      index.counted.set(event.stage, { visit, maxVisits });
    return;
  }
  if (event.type !== "stage.ended") return;
  // A scope ends after the stages inside it, so its end lies outside its own range.
  const ended = index.spans.findLast(
    (span) =>
      span.stage === event.stage &&
      span.endedAt === undefined &&
      (visit === undefined || span.visit === visit),
  );
  if (ended === undefined) return;
  ended.endedAt = event.time;
  setIf(ended, "headCommit", textOf(payload["headCommit"]));
}

/** The sequence number the range of visit `n` ends before; undefined for the last visit. */
export function endOfVisit(
  spans: readonly VisitSpan[],
  n: number,
): number | undefined {
  return spans[n]?.seq;
}

/** The visit the event at `seq` is of; null before the first `stage.started`. */
export function visitAt(
  spans: readonly VisitSpan[],
  seq: number,
): number | null {
  return spans.findLast((span) => span.seq <= seq)?.n ?? null;
}

// ---------------------------------------------------------------------------
// One visit in depth
// ---------------------------------------------------------------------------

/** Most files of a commit that are listed; the count says how many there were. */
const MAX_PATHS = 50;

const Decision = z.enum(["allowed", "denied"]);

/** What the events of a visit's range fold into. */
export type VisitDetail = Pick<
  TaskVisitResponse,
  | "checks"
  | "allowed"
  | "denied"
  | "permissions"
  | "commits"
  | "turns"
  | "counts"
  | "total"
  | "worker"
  | "adapter"
  | "model"
>;

export function emptyVisitDetail(): VisitDetail {
  return {
    checks: [],
    allowed: 0,
    denied: 0,
    permissions: [],
    commits: [],
    turns: [],
    counts: {
      turns: 0,
      checks: 0,
      permissions: 0,
      commits: 0,
      gates: 0,
      errors: 0,
      runtime: 0,
      other: 0,
    },
    total: 0,
  };
}

type Fold = (
  detail: VisitDetail,
  event: VisitEvent,
  payload: PayloadFields,
) => void;

const foldCheck: Fold = (detail, event, payload) => {
  // An earlier pass that was counted again ran nothing (docs/events.md).
  if (payload["passedBefore"] !== undefined) return;
  const name = textOf(payload["name"]) ?? "(unnamed check)";
  const passed = payload["passed"] === true;
  let check: VisitCheckView | undefined = detail.checks.find(
    (one) => one.name === name,
  );
  if (check === undefined) {
    check = { name, command: "", passed, runs: [] };
    detail.checks.push(check);
  }
  check.command = textOf(payload["command"]) ?? check.command;
  // The last run decides; the earlier ones stay, so a check that failed and then passed shows both.
  check.passed = passed;
  const run: VisitCheckRunView = {
    attempt: finiteOf(payload["attempt"]) ?? 1,
    at: event.time,
    passed,
    exitCode: finiteOf(payload["exitCode"]) ?? null,
    timedOut: flagOf(payload["timedOut"]) ?? false,
    event: event.id ?? "",
  };
  setIf(run, "durationMs", finiteOf(payload["durationMs"]));
  check.runs.push(run);
};

const foldPermission: Fold = (detail, event, payload) => {
  const decision = Decision.safeParse(payload["decision"]);
  if (!decision.success) return;
  const first = decision.data === "allowed" && detail.allowed === 0;
  if (decision.data === "allowed") detail.allowed += 1;
  else detail.denied += 1;
  // Every denied request is listed, and the first allowed one, as what an allowed one looks like.
  if (decision.data === "allowed" && !first) return;
  const view: VisitPermissionView = {
    // When the policy answered; the event's own time is the end of the turn's step.
    at: textOf(payload["decidedAt"]) ?? event.time,
    tool: textOf(payload["tool"]) ?? "",
    decision: decision.data,
    event: event.id ?? "",
  };
  setIf(view, "toolKind", textOf(payload["toolKind"]));
  setIf(view, "command", textOf(payload["command"]));
  setIf(view, "reason", textOf(payload["reason"]));
  detail.permissions.push(view);
};

/** The requests of a turn that is running, as they are counted once its events are in the log. */
export function foldLiveCalls(
  detail: VisitDetail,
  calls: readonly ToolCallRecord[],
): void {
  for (const [at, call] of calls.entries()) {
    if (call.permission === "allowed") detail.allowed += 1;
    if (call.permission !== "denied") continue;
    detail.denied += 1;
    const view: VisitPermissionView = {
      at: call.permissionAt ?? call.startedAt ?? "",
      tool: call.title,
      toolKind: call.kind,
      decision: "denied",
      event: `call-${at + 1}`,
    };
    setIf(view, "command", call.command);
    detail.permissions.push(view);
  }
}

/** A commit the runtime made. The worktree's folder (`dir`) is not passed on. */
const foldCommit: Fold = (detail, event, payload) => {
  const paths = textsOf(payload["paths"]);
  const commit: VisitCommitView = {
    at: event.time,
    repository: textOf(payload["repository"]) ?? "",
    commit: textOf(payload["commit"]) ?? "",
    paths: paths.slice(0, MAX_PATHS),
    pathCount: finiteOf(payload["pathCount"]) ?? paths.length,
    event: event.id ?? "",
  };
  detail.commits.push(commit);
};

/** The turn an event is of: the last one of that kind and attempt that has not completed. */
function openTurn(
  detail: VisitDetail,
  kind: string,
  attempt: number,
): VisitTurnView | undefined {
  return detail.turns.findLast(
    (turn) =>
      turn.kind === kind &&
      turn.attempt === attempt &&
      turn.endedAt === undefined,
  );
}

const foldTurnStarted: Fold = (detail, event, payload) => {
  detail.turns.push({
    kind: textOf(payload["kind"]) ?? "stage",
    attempt: finiteOf(payload["attempt"]) ?? 1,
    startedAt: event.time,
  });
};

/** What a turn cost: what the adapter reported, else what the runtime estimated (`numbers/cost.ts`). */
function foldUsage(turn: VisitTurnView, usage: unknown): void {
  const cost = addTurnCost(emptyCost(), usage);
  setIf(turn, "usd", cost.usd ?? cost.estimatedUsd ?? undefined);
  setIf(turn, "inputTokens", finiteOf(cost.inputTokens));
  setIf(turn, "outputTokens", finiteOf(cost.outputTokens));
}

const foldTurnCompleted: Fold = (detail, event, payload) => {
  const kind = textOf(payload["kind"]) ?? "stage";
  // Written beside the task's work, whichever visit that was at: it is no turn of the visit.
  if (kind === "title" || kind === "branch") return;
  const attempt = finiteOf(payload["attempt"]) ?? 1;
  let turn = openTurn(detail, kind, attempt);
  if (turn === undefined) {
    turn = { kind, attempt };
    detail.turns.push(turn);
  }
  turn.endedAt = event.time;
  setIf(turn, "toolCalls", finiteOf(payload["toolCalls"]));
  foldUsage(turn, payload["usage"]);
  setIf(turn, "durationMs", finiteOf(payload["durationMs"]));
  setIf(turn, "stopReason", textOf(payload["stopReason"]));
  setIf(turn, "event", event.id);
  if (kind !== "stage") return;
  // Who ran the stage's own turn: for a review stage, the reviewer.
  setIf(detail, "worker", event.worker);
  setIf(detail, "adapter", event.adapter);
  setIf(detail, "model", event.model);
};

/** The agent refused the turn for its usage limit: it is asked again, as another turn, later. */
const foldTurnLimited: Fold = (detail, event) => {
  const turn = detail.turns.findLast(({ endedAt }) => endedAt === undefined);
  if (turn === undefined) return;
  turn.endedAt = event.time;
  turn.stopReason = "usage limit";
};

const DETAIL = new Map<string, Fold>([
  ["check.ran", foldCheck],
  ["permission.decided", foldPermission],
  ["workspace.committed", foldCommit],
  ["turn.started", foldTurnStarted],
  ["turn.completed", foldTurnCompleted],
  ["turn.limited", foldTurnLimited],
]);

/**
 * Folds one event of a visit's range into `detail` (mutates it). `type` is the store's own type
 * of the row, which counts it; `event` is its body when that could be read.
 */
export function foldVisitDetail(
  detail: VisitDetail,
  type: string,
  event: VisitEvent | undefined,
): void {
  detail.total += 1;
  detail.counts[kindOf(type)] += 1;
  const fold = DETAIL.get(type);
  if (fold !== undefined && event !== undefined)
    fold(detail, event, fieldsOf(event.payload));
}

// ---------------------------------------------------------------------------
// The review that looked at a visit
// ---------------------------------------------------------------------------

/** Event types that say a visit is a review's. Readers may fetch only these. */
export const REVIEWED_BY_TYPES: readonly string[] = [
  "risk.computed",
  "review.assigned",
  "review.skipped",
];

type ReviewedBy = NonNullable<TaskVisitResponse["reviewedBy"]>;

/**
 * The first visit after visit `n` that is a review's, from the events of `REVIEWED_BY_TYPES`
 * after the range of `n`, each with its sequence number, in log order. Undefined when no review
 * came after it.
 */
export function reviewedBy(
  spans: readonly VisitSpan[],
  n: number,
  events: readonly { event: VisitEvent; seq: number }[],
): ReviewedBy | undefined {
  const end = endOfVisit(spans, n);
  if (end === undefined) return undefined;
  const later = events.filter(({ seq }) => seq >= end);
  const first = later[0];
  if (first === undefined) return undefined;
  // The newest visit of the stage the event names: a stage's events are of its newest visit.
  const span = spans.findLast(
    (one) => one.seq <= first.seq && one.stage === first.event.stage,
  );
  if (span === undefined) return undefined;
  const next = spans.find(
    (one) => one.n > span.n && one.stage === span.stage,
  )?.seq;
  const view: ReviewedBy = { n: span.n, stage: span.stage, tierReasons: [] };
  for (const { event, seq } of later) {
    if (event.stage !== span.stage || (next !== undefined && seq >= next))
      continue;
    foldReviewedBy(view, event);
  }
  return view;
}

function foldReviewedBy(view: ReviewedBy, event: VisitEvent): void {
  const payload = fieldsOf(event.payload);
  if (event.type === "risk.computed") {
    setIf(view, "tier", textOf(payload["tier"]));
    view.tierReasons = textsOf(payload["reasons"]);
  } else if (event.type === "review.assigned") {
    for (const key of ["adapter", "model", "role", "independence"] as const)
      setIf(view, key, textOf(payload[key]));
  } else if (event.type === "review.skipped") {
    view.skipped =
      textOf(payload["reason"]) ?? "the review policy skipped the review";
    if (view.tier === undefined) setIf(view, "tier", textOf(payload["tier"]));
  }
}
