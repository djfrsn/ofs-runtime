/**
 * What a reader is told of a task that is paused or stopped (docs/execution.md, "A paused task"), and
 * which step of it runs; `pause-write.ts` writes a pause and its end. After a pause the step that runs ends and is
 * committed; a stop cuts it, as `ofs stop --now` cuts the steps of every task. No other step of the
 * task starts in either case until it is resumed. The runner that has the task reads the pause from
 * the store (`cancel-watch.ts`, `executor.ts`), and none starts a paused one (`why-not.ts`).
 */
import { actorText, noteActor } from "./actor.js";
import { doneByText } from "./answerer.js";
import type { OfsEvent, PayloadMap } from "./events.js";
import { quote } from "./finally-log.js";
import type { TaskHold } from "./hold-types.js";
import { leaseHeld } from "./lease.js";
import type { Store } from "./store.js";

type Running = NonNullable<PayloadMap["task.paused"]["running"]>;

/** The step a runner has in hand for the task; undefined when none has the task. */
export function runningStep(store: Store, taskId: string): Running | undefined {
  if (!leaseHeld(store, taskId)) return undefined;
  const { phase } = store.getPosition(taskId);
  return "stage" in phase
    ? { step: phase.kind, stage: phase.stage }
    : { step: phase.kind };
}

const STEPS: ReadonlyMap<string, string> = new Map([
  ["turn", "the agent's turn"],
  ["command", "the command"],
  ["checks", "the check"],
  ["gates", "the look at the gate"],
  ["edges", "the choice of the next stage"],
]);

/** `the agent's turn of stage implement`. */
function stepText({ step, stage }: Running): string {
  const words = STEPS.get(step) ?? "the step";
  return stage === undefined ? words : `${words} of stage ${stage}`;
}

const byText = (act: PayloadMap["task.resumed"]): string =>
  act.delegate === undefined && act.actor !== undefined
    ? actorText(act.actor)
    : `${doneByText(act)} via ${act.channel}`;

const noteText = ({ note }: { note?: string }): string =>
  note === undefined ? "" : `: ${quote(note)}`;

/** The pause that stands, as what keeps the task where it is; none for a task nobody paused. */
export function pauseHolds(store: Store, taskId: string): TaskHold[] {
  const pause = store.pauses.of(taskId);
  if (pause === undefined) return [];
  const { how, since, by, delegate, note, actor } = pause;
  const running = runningStep(store, taskId);
  const from = `since ${since}, by ${byText(pause)}${noteText(pause)}`;
  const ends =
    how === "pause" ? "runs to its end first" : "is being stopped first";
  const hold: TaskHold = {
    kind: "paused",
    message:
      running === undefined
        ? `paused ${from}; go on with: ofs resume ${taskId}`
        : `pausing ${from}; ${stepText(running)} ${ends}`,
    since,
    pause: { how, by },
  };
  const view = hold.pause;
  if (view === undefined) return [hold];
  if (running !== undefined) view.pausing = true;
  if (delegate !== undefined) view.delegate = delegate;
  if (note !== undefined) view.note = note;
  noteActor(view, actor);
  return [hold];
}

/** The line of `ofs log` for a pause, a stop and a resume. */
export function describePauseEvent(e: OfsEvent): string | undefined {
  if (e.type !== "task.paused" && e.type !== "task.resumed") return undefined;
  const by = `by ${doneByText(e.payload)} via ${e.payload.channel}${noteText(e.payload)}`;
  if (e.type === "task.resumed") return `task resumed ${by}`;
  const { how, running } = e.payload;
  if (running === undefined) return `task paused ${by}`;
  return how === "stop"
    ? `task stopped during ${stepText(running)} ${by}`
    : `task paused after ${stepText(running)} ${by}`;
}
