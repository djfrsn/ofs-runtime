/**
 * What people did to a task from outside the factory, for its row in the list and for its page:
 * what its log records, and no more. A push, a merge or a rerun nobody recorded is not here.
 */
import { noteActor } from "../../../exec/actor.js";
import type { OfsEvent } from "../../../exec/events.js";
import type { Store, TaskRecord } from "../../../exec/store.js";
import { byRuntime } from "../../../numbers/hand-acts.js";
import { fieldsOf } from "../../../numbers/payload.js";
import { readFoundNote } from "../../../runtime/found-note.js";
import type { NearMatchFacts } from "./near-match-facts.js";
import type { StepInFacts } from "./step-in-facts.js";
import type {
  FinishedByHandView,
  StepInDetail,
  StepInRow,
  StepInView,
} from "./step-ins-types.js";

/** The most of a text that is served with the task, and the most step-ins. */
const TEXT_MOST = 2_000;
const STEPS_MOST = 200;

/** The reason a cancel without one is given: it says nothing the kind does not. */
const NO_REASON = "cancelled";

type Ended = Pick<TaskRecord, "resolved" | "status">;

/**
 * Whether a person landed the work, as far as the log says. A confirmed near match does not say it:
 * the runner found the commit, and nobody said who made it (860).
 */
function finishedByHand(
  task: Ended,
  mergedAt: string | undefined,
  confirmed: boolean,
): FinishedByHandView | undefined {
  const { resolved, status } = task;
  if (confirmed) return undefined;
  if (resolved !== undefined) {
    if (byRuntime(fieldsOf(resolved))) return undefined;
    const view: FinishedByHandView = { at: resolved.at };
    if (resolved.commit !== undefined) view.commit = resolved.commit;
    if (resolved.repo !== undefined) view.repo = resolved.repo;
    return view;
  }
  return status === "completed" && mergedAt !== undefined
    ? { at: mergedAt }
    : undefined;
}

export function stepInRow(
  task: Ended,
  facts: StepInFacts | undefined,
  match?: NearMatchFacts,
): StepInRow {
  const row: StepInRow = {};
  if (facts !== undefined) row.stepIns = facts.count;
  const { waiting, confirmed } = match ?? {};
  if (task.resolved === undefined && waiting !== undefined)
    row.looksFinished = waiting;
  if (task.resolved !== undefined && confirmed !== undefined)
    row.confirmed = confirmed;
  const landed = finishedByHand(
    task,
    facts?.mergedAt,
    row.confirmed !== undefined,
  );
  if (landed !== undefined) row.finishedByHand = landed;
  return row;
}

/** The words of a step-in, cut where they are too many to send with every read of the task. */
function noteText(view: StepInView, text: string | undefined): void {
  if (text === undefined || text.trim() === "") return;
  view.text = text.slice(0, TEXT_MOST);
  if (text.length > TEXT_MOST) view.textCut = true;
}

const STEP_IN_TYPES = [
  "task.intervened",
  "task.retried",
  "task.reopened",
  "task.cancelled",
  "task.paused",
  "task.resumed",
] as const;

type StepInEvent = Extract<OfsEvent, { type: (typeof STEP_IN_TYPES)[number] }>;

function stepInView(event: StepInEvent): StepInView {
  const { by, delegate, actor } = event.payload;
  const view: StepInView = { kind: "cancel", at: event.time, by };
  if (delegate !== undefined) view.delegate = delegate;
  noteActor(view, actor);
  if (event.type === "task.intervened") {
    const { payload } = event;
    view.kind = payload.kind;
    if (payload.kind === "take") {
      view.commit = payload.commit;
      view.repo = payload.repo;
      view.branch = payload.branch;
    }
    noteText(view, payload.text);
    return view;
  }
  if (event.payload.for !== undefined) view.for = event.payload.for;
  if (event.type === "task.retried") {
    view.kind = "retry";
    noteText(view, event.payload.note);
  } else if (event.type === "task.reopened") {
    view.kind = "reopen";
    noteText(view, event.payload.reason);
  } else if (event.type === "task.paused") {
    view.kind = event.payload.how;
    noteText(view, event.payload.note);
  } else if (event.type === "task.resumed") {
    view.kind = "resume";
    noteText(view, event.payload.note);
  } else if (event.payload.reason !== NO_REASON)
    noteText(view, event.payload.reason);
  return view;
}

export function stepInDetail(store: Store, task: TaskRecord): StepInDetail {
  const steps = store
    .eventsOf(task.id, STEP_IN_TYPES)
    .filter(({ payload }) => !byRuntime(fieldsOf(payload)))
    .slice(-STEPS_MOST)
    .map(stepInView);
  const detail: StepInDetail = {};
  if (steps.length > 0) detail.steppedIn = steps;
  const { resolved } = task;
  const found =
    resolved !== undefined && byRuntime(fieldsOf(resolved))
      ? readFoundNote(resolved.note)
      : undefined;
  if (found !== undefined) detail.found = found;
  return detail;
}
