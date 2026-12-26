/**
 * What the log says of the step a task is at, folded with the rest of a factory's index
 * (`index-cache.ts`), so that a list says it without a read of any log: since when it is at that
 * step, which check failed last, what the last review asked for and what its command waits for.
 * `doing.ts` puts the facts of the moment to it that are in no log.
 */
import type { NumbersEvent } from "../../../numbers/index.js";
import { fieldsOf, finiteOf, textOf } from "../../../numbers/payload.js";
import {
  emptySendBacks,
  foldSendBack,
  SEND_BACK_EVENT_TYPES,
  type SendBacks,
} from "../../../numbers/sent-back.js";
import type { AgainView } from "./doing-types.js";

export const DOING_EVENT_TYPES: readonly string[] = [
  "step.committed",
  "task.cancelled",
  "task.retried",
  "task.reopened",
  "turn.completed",
  "check.ran",
  "output.rejected",
  "output.accepted",
  "risk.computed",
  "review.skipped",
  "command.started",
  "command.retry_scheduled",
  ...SEND_BACK_EVENT_TYPES,
];

/** The step the task is at: the phase of its position (`src/exec/position.ts`), as far as it is needed. */
interface Step {
  kind: string;
  stage?: string;
  visit?: number;
  attempt?: number;
  /** Of `checks`: how many are done. */
  index?: number;
  /** When the task came to this phase of this visit. */
  since: string;
}

export interface DoingFacts {
  step?: Step;
  /** The last check that did not pass. */
  failed?: { stage: string; visit: number; attempt: number; name: string };
  /** What sent the work back last, while no worker has answered it: `attempt` is of the turn. */
  sentBack?:
    | { kind: "check"; name: string }
    | Exclude<AgainView, { kind: "check" }>;
  /** The stages the task has been in, for whether it goes back. */
  backs: SendBacks;
  /** The visits in which each review stage reviewed the change; one the policy skipped is none. */
  reviews: Map<string, Set<number>>;
  /** The stage whose worker took the last turn. */
  worked?: string;
  /** The command of the stage: when its run began, and what it waits for since when. */
  command?: {
    stage: string;
    visit: number;
    startedAt: string;
    wait?: { note?: string; since: string };
  };
  cancelled?: { reason?: string; by?: string; agent?: true };
}

const emptyDoing = (): DoingFacts => ({
  reviews: new Map(),
  backs: emptySendBacks(),
});

/** Words without their numbers: "position 3" and "position 2" are one and the same wait. */
const alike = (note: string | undefined) => (note ?? "").replaceAll(/\d+/g, "");

function foldStep(facts: DoingFacts, event: NumbersEvent): void {
  const phase = fieldsOf(
    fieldsOf(fieldsOf(event.payload)["position"])["phase"],
  );
  const kind = textOf(phase["kind"]);
  if (kind === undefined) return;
  const step: Step = { kind, since: event.time };
  const stage = textOf(phase["stage"]);
  if (stage !== undefined) step.stage = stage;
  for (const key of ["visit", "attempt", "index"] as const) {
    const value = finiteOf(phase[key]);
    if (value !== undefined) step[key] = value;
  }
  const last = facts.step;
  if (
    last?.kind === step.kind &&
    last.stage === step.stage &&
    last.visit === step.visit &&
    last.attempt === step.attempt
  )
    step.since = last.since;
  facts.step = step;
}

/** What a review found that holds the change up: its findings but the notes. */
function pointsOf(findings: unknown): number {
  const all: unknown[] = Array.isArray(findings) ? findings : [];
  return all.filter((one) => fieldsOf(one)["blocks"] !== "none").length;
}

function foldAccepted(facts: DoingFacts, event: NumbersEvent): void {
  const { stage } = event;
  if (stage === undefined) return;
  if (facts.reviews.has(stage)) {
    delete facts.sentBack;
    const outputs = fieldsOf(fieldsOf(event.payload)["outputs"]);
    if (outputs["verdict"] !== "changes_requested") return;
    const points = pointsOf(outputs["findings"]);
    facts.sentBack =
      points === 0 ? { kind: "review" } : { kind: "review", points };
    return;
  }
  // A command between the review and the worker answers nothing of it.
  if (facts.worked === stage) delete facts.sentBack;
}

/** A command is started again and again while it waits: only a new visit is another command. */
function foldCommand(facts: DoingFacts, event: NumbersEvent): void {
  const { stage, time } = event;
  if (stage === undefined) return;
  const payload = fieldsOf(event.payload);
  const visit = finiteOf(payload["visit"]) ?? 1;
  const known = facts.command;
  const same =
    known?.stage === stage && known.visit === visit ? known : undefined;
  if (event.type === "command.started") {
    facts.command = { ...same, stage, visit, startedAt: time };
    return;
  }
  const note = textOf(payload["note"]);
  const last = same?.wait;
  const since =
    last !== undefined && alike(last.note) === alike(note) ? last.since : time;
  facts.command = {
    ...(same ?? { stage, visit, startedAt: time }),
    wait: note === undefined ? { since } : { note, since },
  };
}

function foldCancelled(facts: DoingFacts, event: NumbersEvent): void {
  const payload = fieldsOf(event.payload);
  const actor = fieldsOf(payload["actor"]);
  const reason = textOf(payload["reason"]);
  const by = textOf(payload["delegate"]) ?? textOf(actor["name"]);
  const agent =
    payload["delegate"] !== undefined ||
    ["agent", "delegate"].includes(textOf(actor["kind"]) ?? "");
  facts.cancelled = {
    ...(reason !== undefined && { reason }),
    ...(by !== undefined && { by }),
    ...(agent && { agent }),
  };
}

function foldCheck(facts: DoingFacts, event: NumbersEvent): void {
  const payload = fieldsOf(event.payload);
  const name = textOf(payload["name"]);
  if (payload["passed"] === true || name === undefined) return;
  if (event.stage === undefined) return;
  facts.failed = {
    stage: event.stage,
    visit: finiteOf(payload["visit"]) ?? 1,
    attempt: finiteOf(payload["attempt"]) ?? 1,
    name,
  };
}

/** A delivery whose check failed sends the work to another stage, whose worker mends it. */
function foldRejected(facts: DoingFacts, event: NumbersEvent): void {
  const payload = fieldsOf(event.payload);
  if (payload["rework"] === undefined) return;
  const { failed } = facts;
  if (
    failed !== undefined &&
    failed.stage === event.stage &&
    failed.visit === finiteOf(payload["visit"]) &&
    failed.attempt === finiteOf(payload["attempt"])
  )
    facts.sentBack = { kind: "check", name: failed.name };
}

/** The task enters a stage again: where nothing said why yet, only which stage it came from is known. */
function foldEntry(facts: DoingFacts, event: NumbersEvent): void {
  const { backs } = facts;
  const { at: from, count } = backs;
  foldSendBack(backs, event);
  if (backs.count === count || from === undefined || from === event.stage)
    return;
  facts.sentBack ??= { kind: "stage", from };
}

function foldReview(facts: DoingFacts, event: NumbersEvent): void {
  const { stage } = event;
  if (stage === undefined) return;
  const visit = finiteOf(fieldsOf(event.payload)["visit"]) ?? 1;
  const visits = facts.reviews.get(stage) ?? new Set();
  if (event.type === "review.skipped") visits.delete(visit);
  else visits.add(visit);
  facts.reviews.set(stage, visits);
}

const FOLDS = new Map([
  ["step.committed", foldStep],
  ["check.ran", foldCheck],
  ["output.rejected", foldRejected],
  ["output.accepted", foldAccepted],
  ["risk.computed", foldReview],
  ["review.skipped", foldReview],
  ["command.started", foldCommand],
  ["command.retry_scheduled", foldCommand],
  ["task.cancelled", foldCancelled],
  ...SEND_BACK_EVENT_TYPES.map((type) => [type, foldEntry] as const),
]);

/** Folds one event of a task; one of another type changes nothing. */
export function foldDoing(
  all: Map<string, DoingFacts>,
  taskId: string,
  event: NumbersEvent,
): void {
  if (!DOING_EVENT_TYPES.includes(event.type)) return;
  const facts = all.get(taskId) ?? emptyDoing();
  all.set(taskId, facts);
  if (event.type === "task.reopened") {
    // Every stage from there on is entered anew: nothing of the earlier round sent it back.
    all.set(taskId, {
      ...emptyDoing(),
      ...(facts.worked !== undefined && { worked: facts.worked }),
    });
  } else if (event.type === "task.retried") {
    // It goes on from the step it stopped at, with new attempts.
    delete facts.step;
    delete facts.failed;
    delete facts.command;
    delete facts.cancelled;
  } else if (event.type === "turn.completed") {
    if (
      fieldsOf(event.payload)["kind"] === "stage" &&
      event.stage !== undefined
    )
      facts.worked = event.stage;
  } else FOLDS.get(event.type)?.(facts, event);
}
