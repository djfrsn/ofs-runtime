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
import type { NumbersEvent } from "./facts.js";

/** The fields of an event these rows read; `OfsEvent` fits it. */
export interface VisitEvent extends NumbersEvent {
  /** Event id, so a row can link to the event the visit begins at. */
  id?: string;
}

/** Event types `foldStageVisit` reads. Readers may fetch only these. */
export const VISIT_EVENT_TYPES: readonly string[] = [
  "stage.started",
  "stage.ended",
  "turn.completed",
  "check.ran",
  "review.assigned",
  "review.skipped",
];

/** One check of a stage visit, with the result that stood in the end. */
export interface VisitCheck {
  name: string;
  /** The result of its last run in this visit. */
  passed: boolean;
  /** How often it ran in this visit (once per attempt that reached it). */
  runs: number;
  /** True when an earlier run of this check in this visit did not pass. */
  failedBefore: boolean;
}

/** The reviewer the review policy chose for a visit of a review stage (`review.assigned`). */
export interface VisitReviewer {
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
  /** Agent turns of this visit (`kind: "stage"`). */
  turns: number;
}

function field(payload: unknown, key: string): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v !== "" ? v : undefined;
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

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

/**
 * Folds one event into `visits` (mutates and returns it). Events must come in log order; events
 * of other types, and events before the first `stage.started`, are skipped.
 */
export function foldStageVisit(
  visits: StageVisit[],
  event: VisitEvent,
): StageVisit[] {
  const current = visits[visits.length - 1];
  switch (event.type) {
    case "stage.started": {
      if (event.stage === undefined) break;
      const row = emptyVisit(
        event.stage,
        num(field(event.payload, "visit")) ?? 1,
        event.time,
      );
      if (event.id !== undefined) row.eventId = event.id;
      if (event.worker !== undefined) row.worker = event.worker;
      visits.push(row);
      break;
    }
    case "stage.ended":
      if (current !== undefined && event.stage === current.stage)
        current.endedAt = event.time;
      break;
    case "turn.completed": {
      if (current === undefined || field(event.payload, "kind") !== "stage")
        break;
      addTurnCost(current.cost, field(event.payload, "usage"));
      current.turns += 1;
      // The adapter and model of the turn that ran: for a review stage, the reviewer's.
      if (event.adapter !== undefined) current.adapter = event.adapter;
      if (event.model !== undefined) current.model = event.model;
      if (event.worker !== undefined) current.worker = event.worker;
      break;
    }
    case "check.ran": {
      if (current === undefined) break;
      const name = str(field(event.payload, "name")) ?? "(unnamed check)";
      const passed = field(event.payload, "passed") === true;
      const seen = current.checks.find((c) => c.name === name);
      if (seen === undefined) {
        current.checks.push({ name, passed, runs: 1, failedBefore: false });
        break;
      }
      // The last run decides; an earlier run that did not pass is kept, so a check that failed and
      // then passed shows both.
      if (!seen.passed) seen.failedBefore = true;
      seen.passed = passed;
      seen.runs += 1;
      break;
    }
    case "review.assigned": {
      if (current === undefined) break;
      const adapter = str(field(event.payload, "adapter"));
      const model = str(field(event.payload, "model"));
      if (adapter === undefined || model === undefined) break;
      const reviewer: VisitReviewer = { adapter, model };
      const role = str(field(event.payload, "role"));
      const independence = str(field(event.payload, "independence"));
      if (role !== undefined) reviewer.role = role;
      if (independence !== undefined) reviewer.independence = independence;
      if (field(event.payload, "escalated") === true) reviewer.escalated = true;
      current.reviewer = reviewer;
      break;
    }
    case "review.skipped":
      if (current !== undefined)
        current.reviewSkipped =
          str(field(event.payload, "reason")) ??
          "the review policy skipped the review";
      break;
    default:
      break;
  }
  return visits;
}

/** The stage visits of one task from its events, in the order the task made them. */
export function stageVisits(events: readonly VisitEvent[]): StageVisit[] {
  const visits: StageVisit[] = [];
  for (const event of events) foldStageVisit(visits, event);
  return visits;
}
