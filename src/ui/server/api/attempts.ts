/**
 * The attempts of each stage visit of a task, folded from its events in log order: one for each
 * turn the stage's worker was asked for, with how it ended (its output accepted, a check failed,
 * its output rejected, the turn cut) and what the log says of that end. The page of a task shows
 * them under the stage (docs/ui.md, "The page of a task").
 *
 * Read by type, as the stage visits are, so a long task costs no more than these events.
 */
import type { VisitEvent } from "../../../numbers/index.js";
import {
  fieldsOf,
  finiteOf,
  flagOf,
  mappingOf,
  textOf,
  type PayloadFields,
} from "../../../numbers/payload.js";
import type { StageVisitView, VisitAttemptView } from "../api-types.js";

/** Event types `foldAttempt` reads. */
export const ATTEMPT_EVENT_TYPES: readonly string[] = [
  "turn.started",
  "turn.completed",
  "check.ran",
  "output.rejected",
  "output.accepted",
  "error",
];

/** The attempts of one stage visit, by `stage@visit`, in the order they began. */
export type AttemptsByVisit = Map<string, VisitAttemptView[]>;

const keyOf = (stage: string, visit: number) => `${stage}@${visit}`;

/** The attempt an event is about; made when it is the first event of it. */
function attemptOf(
  all: AttemptsByVisit,
  event: VisitEvent,
  payload: PayloadFields,
): VisitAttemptView | undefined {
  const visit = finiteOf(payload["visit"]);
  const attempt = finiteOf(payload["attempt"]);
  if (event.stage === undefined || visit === undefined || attempt === undefined)
    return undefined;
  const key = keyOf(event.stage, visit);
  const list = all.get(key) ?? [];
  all.set(key, list);
  const known = list.find((one) => one.attempt === attempt);
  if (known !== undefined) return known;
  const made: VisitAttemptView = { attempt, startedAt: event.time };
  list.push(made);
  return made;
}

/** A check that did not pass decides the attempt, unless something already did. */
function foldCheck(
  attempt: VisitAttemptView,
  payload: PayloadFields,
  event: string | undefined,
): void {
  if (payload["passed"] === true || attempt.outcome !== undefined) return;
  attempt.outcome = "check-failed";
  attempt.check = {
    name: textOf(payload["name"]) ?? "(unnamed check)",
    command: textOf(payload["command"]) ?? "",
    exitCode: finiteOf(payload["exitCode"]) ?? null,
    timedOut: flagOf(payload["timedOut"]) ?? false,
    ...(event !== undefined && { event }),
  };
}

/** The turn the runtime cut: it belongs to the last attempt of the visit its `cut` names. */
function foldCut(
  all: AttemptsByVisit,
  event: VisitEvent,
  payload: PayloadFields,
) {
  const cut = mappingOf(payload["cut"]);
  if (cut === undefined) return;
  const stage = textOf(cut["stage"]) ?? event.stage;
  const visit = finiteOf(cut["visit"]);
  if (stage === undefined || visit === undefined) return;
  const attempt = all.get(keyOf(stage, visit))?.at(-1);
  if (attempt === undefined) return;
  attempt.outcome = "cut";
  attempt.endedAt = event.time;
  const limit = textOf(cut["limit"]);
  const limitSeconds = finiteOf(cut["limitSeconds"]);
  if (limit !== undefined && limitSeconds !== undefined) {
    attempt.cut = { limit, limitSeconds };
    const last = textOf(cut["lastActivity"]);
    if (last !== undefined) attempt.cut.lastActivity = last;
  }
}

/** Folds one event into `all` (mutates it). Events must come in log order. */
export function foldAttempt(all: AttemptsByVisit, event: VisitEvent): void {
  const payload = fieldsOf(event.payload);
  if (event.type === "error") {
    foldCut(all, event, payload);
    return;
  }
  // A turn of an edge, a gate or a judge is not an attempt of the stage.
  const turn = event.type === "turn.started" || event.type === "turn.completed";
  if (turn && payload["kind"] !== "stage") return;
  const attempt = attemptOf(all, event, payload);
  if (attempt === undefined) return;
  switch (event.type) {
    case "turn.completed":
      attempt.endedAt = event.time;
      break;
    case "check.ran":
      attempt.endedAt = event.time;
      foldCheck(attempt, payload, event.id);
      break;
    case "output.rejected":
      attempt.endedAt = event.time;
      attempt.outcome ??= "rejected";
      attempt.reason = textOf(payload["reason"]) ?? "";
      break;
    case "output.accepted": {
      attempt.endedAt = event.time;
      attempt.outcome = "accepted";
      const summary = textOf(fieldsOf(payload["outputs"])["summary"]);
      if (summary !== undefined && summary.trim() !== "")
        attempt.summary = summary.trim().slice(0, 240);
      break;
    }
    default:
      break;
  }
}

/** Gives each visit its attempts, where the log has any. */
export function withAttempts(
  visits: StageVisitView[],
  all: AttemptsByVisit,
): StageVisitView[] {
  for (const visit of visits) {
    const attempts = all.get(keyOf(visit.stage, visit.visit));
    if (attempts !== undefined) visit.attempts = attempts;
  }
  return visits;
}
