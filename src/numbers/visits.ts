/**
 * One row per stage visit of a task, folded from its events in log order: who ran it, what its
 * checks decided in the end, what it cost, and the event the timeline's group for that visit
 * begins at. The control room's task page shows these above the timeline (docs/ui.md, "Task").
 *
 * A visit begins at a `stage.started` event and ends at the `stage.ended` of the same stage and
 * visit; a stage entered twice has two rows, in the order the task entered it.
 *
 * Cost is the cost of the stage's **own** turns (`turn.completed` with `kind: "stage"`): an edge
 * choice, a gate decision and a judge are the scope worker's or the judge's turns, counted on the
 * task and not on the stage, so the rows need not add up to the task's cost.
 */
import { addTurnCost, emptyCost, type CostSum } from "./cost.js";
import {
  asCorrected,
  CORRECTION_TYPE,
  correctedModels,
} from "./corrections.js";
import type { NumbersEvent } from "./facts.js";
import { fieldsOf, finiteOf, textOf, type PayloadFields } from "./payload.js";

/** The fields of an event these rows read; `OfsEvent` fits it. */
export type VisitEvent = NumbersEvent;

/**
 * Event types a reader of the rows needs. `foldStageVisit` is given each event as `asCorrected`
 * returns it, with the corrections of the task.
 */
export const VISIT_EVENT_TYPES: readonly string[] = [
  "stage.started",
  "stage.ended",
  "turn.started",
  "turn.completed",
  CORRECTION_TYPE,
  "check.ran",
  "review.assigned",
  "review.skipped",
];

/** One check of a stage visit, with the result that stood in the end. */
interface VisitCheck {
  name: string;
  /** The result of its last run in this visit. */
  passed: boolean;
  /** How often it ran in this visit (once per attempt that reached it). */
  runs: number;
  /** True when an earlier run of this check in this visit did not pass. */
  failedBefore: boolean;
}

/** The reviewer the review policy chose for a visit of a review stage (`review.assigned`). */
interface VisitReviewer {
  adapter: string;
  model: string;
  role?: string;
  independence?: string;
  /** The reviewer is the escalation model of its entry (high risk). */
  escalated?: boolean;
}

/** One visit of one stage. */
export interface StageVisit {
  stage: string;
  visit: number;
  /** The `stage.started` event; the timeline's group for this visit begins there. */
  eventId?: string;
  startedAt: string;
  endedAt?: string;
  /** The worker the blueprint staffs the stage with, as the log records it. */
  worker?: string;
  /** The adapter and model its turns ran on; absent when the log records none. */
  adapter?: string;
  model?: string;
  /** Set for a review stage whose reviewer the policy chose. */
  reviewer?: VisitReviewer;
  /** Set when the review policy skipped the review (low risk): the reason it gave. */
  reviewSkipped?: string;
  /** Checks of this visit, in the order they first ran. */
  checks: VisitCheck[];
  /** Cost of the stage's own turns of this visit. */
  cost: CostSum;
  /** Agent turns of this visit (`kind: "stage"`) that completed. */
  turns: number;
  /** Those that began, also one that runs, was cut or failed; absent while the log has none. */
  turnsBegun?: number;
}

/** A string that is not empty. */
const str = (v: unknown): string | undefined => {
  const text = textOf(v);
  return text === "" ? undefined : text;
};

function emptyVisit(stage: string, visit: number, at: string): StageVisit {
  return {
    stage,
    visit,
    startedAt: at,
    checks: [],
    cost: emptyCost(),
    turns: 0,
  };
}

/** The row a `stage.started` of `stage` begins. */
function startedVisit(
  stage: string,
  event: VisitEvent,
  payload: PayloadFields,
): StageVisit {
  const row = emptyVisit(stage, finiteOf(payload["visit"]) ?? 1, event.time);
  if (event.id !== undefined) row.eventId = event.id;
  if (event.worker !== undefined) row.worker = event.worker;
  return row;
}

/** One of the stage's own turns: its cost, and who ran it. */
function foldStageTurn(
  current: StageVisit,
  event: VisitEvent,
  payload: PayloadFields,
): void {
  addTurnCost(current.cost, payload["usage"]);
  current.turns += 1;
  // The adapter and model of the turn that ran: for a review stage, the reviewer's.
  if (event.adapter !== undefined) current.adapter = event.adapter;
  if (event.model !== undefined) current.model = event.model;
  if (event.worker !== undefined) current.worker = event.worker;
}

/** One run of a check in the visit; an earlier pass of it that was counted again is none. */
function foldCheck(current: StageVisit, payload: PayloadFields): void {
  if (payload["passedBefore"] !== undefined) return;
  const name = str(payload["name"]) ?? "(unnamed check)";
  const passed = payload["passed"] === true;
  const seen = current.checks.find((c) => c.name === name);
  if (seen === undefined) {
    current.checks.push({ name, passed, runs: 1, failedBefore: false });
    return;
  }
  // The last run decides; an earlier run that did not pass is kept, so a check that failed and
  // then passed shows both.
  if (!seen.passed) seen.failedBefore = true;
  seen.passed = passed;
  seen.runs += 1;
}

/** The reviewer a `review.assigned` names; none without an adapter and a model. */
function reviewerOf(payload: PayloadFields): VisitReviewer | undefined {
  const adapter = str(payload["adapter"]);
  const model = str(payload["model"]);
  if (adapter === undefined || model === undefined) return undefined;
  const reviewer: VisitReviewer = { adapter, model };
  const role = str(payload["role"]);
  const independence = str(payload["independence"]);
  if (role !== undefined) reviewer.role = role;
  if (independence !== undefined) reviewer.independence = independence;
  if (payload["escalated"] === true) reviewer.escalated = true;
  return reviewer;
}

/**
 * Ends the visit a `stage.ended` names. It need not be the last one: a stage that holds other
 * stages ends after the visits inside it.
 */
function endVisit(
  visits: readonly StageVisit[],
  event: VisitEvent,
  payload: PayloadFields,
): void {
  const visit = finiteOf(payload["visit"]);
  const ended = visits.findLast(
    (row) =>
      row.stage === event.stage &&
      row.endedAt === undefined &&
      (visit === undefined || row.visit === visit),
  );
  if (ended !== undefined) ended.endedAt = event.time;
}

/**
 * Folds one event into `visits` (mutates and returns it). Events must come in log order; events
 * of other types, and events before the first `stage.started`, are skipped.
 */
export function foldStageVisit(
  visits: StageVisit[],
  event: VisitEvent,
): StageVisit[] {
  const current = visits[visits.length - 1];
  const payload = fieldsOf(event.payload);
  if (event.type === "stage.started") {
    if (event.stage !== undefined)
      visits.push(startedVisit(event.stage, event, payload));
    return visits;
  }
  // Every other event but an end belongs to the visit in progress; before the first there is none.
  if (current === undefined) return visits;
  switch (event.type) {
    case "stage.ended":
      endVisit(visits, event, payload);
      break;
    case "turn.started":
      if (payload["kind"] === "stage")
        current.turnsBegun = (current.turnsBegun ?? 0) + 1;
      break;
    case "turn.completed":
      if (payload["kind"] === "stage") foldStageTurn(current, event, payload);
      break;
    case "check.ran":
      foldCheck(current, payload);
      break;
    case "review.assigned": {
      const reviewer = reviewerOf(payload);
      if (reviewer !== undefined) current.reviewer = reviewer;
      break;
    }
    case "review.skipped":
      current.reviewSkipped =
        str(payload["reason"]) ?? "the review policy skipped the review";
      break;
    default:
      break;
  }
  return visits;
}

/** The stage visits of one task from its events, in the order the task made them. */
export function stageVisits(events: readonly VisitEvent[]): StageVisit[] {
  const visits: StageVisit[] = [];
  const models = correctedModels(events);
  for (const event of events)
    foldStageVisit(visits, asCorrected(event, models));
  return visits;
}
