/**
 * How far a task runs, read from its log (docs/execution.md, "Running to a checkpoint"). Nothing
 * else keeps it: the target is the last `gate.answered` that names one (`to`), until the task
 * stopped there and the stop was answered, or until the task was opened again. Read by the executor and by every reader of a task.
 */
import { noteActor, type Actor } from "./actor.js";
import { answererText, approvalText, DELEGATE_BY } from "./answerer.js";
import type { EventOf, EventType, OfsEvent, PayloadMap } from "./events.js";
import type { Approval } from "./run-to-types.js";
import { roundEvents } from "./rounds.js";
import type { GateRecord, Store } from "./store.js";

/** The target that is the end of the next stage. */
export const NEXT_STAGE = "next";

/** The target that is the end of the next delivering stage (`x-ofs.deliver`). */
export const PULL_REQUEST = "pull-request";

/** The gate the runtime opens where a task has run as far as it was told to. No factory declares it. */
export const RUN_TO_GATE = "run-to";

/** Runs the stage the task stopped at once more, with the answer's text as the note. */
export const ITERATE = "iterate";

/** The event types `standingRunTo` reads; `store.eventsOf` is given this list. */
export const RUN_TO_EVENTS = [
  "stage.ended",
  "gate.opened",
  "gate.answered",
  "gate.reopened",
  "task.reopened",
] as const satisfies readonly EventType[];

/** How far a task runs, and the answer that said so. */
export interface RunTo {
  /** `next`, `pull-request` or the name of a checkpoint: where the task stops. */
  to: string;
  approval: Approval;
  /** Who gave that answer, in words (`answererText`). */
  by: string;
  /** Who gave it, as its event records them. */
  actor?: Actor;
  /** When it was given. */
  at: string;
  /** The gates it has answered on the way, oldest first. */
  answered: { gateId: string; gate: string; stage: string; choice?: string }[];
  /** Set while the task is stopped there: the runtime's gate, the stage, and what was reached. */
  stopped?: { gateId: string; stage: string; at: string };
}

/** `RunTo`, with the stages that ended since the answer (or since `iterate`). */
export interface StandingRunTo extends RunTo {
  ended: readonly string[];
}

/** The state after an answer a person or a delegate gave. */
function afterAnswer(
  now: StandingRunTo | undefined,
  event: EventOf<"gate.answered">,
): StandingRunTo | undefined {
  const { gateId, gate, to, by, delegate, choice, actor } = event.payload;
  if (to !== undefined) {
    const out: StandingRunTo = {
      to,
      approval: { gateId, gate, stage: event.stage ?? "", to },
      by: answererText(by, delegate),
      at: event.time,
      answered: [],
      ended: [],
    };
    noteActor(out, actor);
    return out;
  }
  // An answer at another gate leaves the target as it is.
  if (now?.stopped?.gateId !== gateId) return now;
  if (choice !== ITERATE) return undefined;
  // The stage runs again and the task stops at the same place.
  const { stopped, ...rest } = now;
  return { ...rest, to: stopped.at, ended: [] };
}

/** The state after a gate was answered by the target that stands. */
function afterApproval(
  now: StandingRunTo | undefined,
  event: EventOf<"gate.answered">,
): StandingRunTo | undefined {
  if (now === undefined) return undefined;
  const { gateId, gate, choice } = event.payload;
  const answer: RunTo["answered"][number] = {
    gateId,
    gate,
    stage: event.stage ?? "",
  };
  if (choice !== undefined) answer.choice = choice;
  return { ...now, answered: [...now.answered, answer] };
}

/** The state after a stage ended, or after the runtime opened its gate where the task stops. */
function afterStep(now: StandingRunTo, event: OfsEvent): StandingRunTo {
  const { stage } = event;
  if (stage === undefined) return now;
  if (event.type === "stage.ended")
    return { ...now, ended: [...now.ended, stage] };
  if (event.type !== "gate.opened" || event.payload.reached === undefined)
    return now;
  const { gateId, reached } = event.payload;
  return { ...now, stopped: { gateId, stage, at: reached.at } };
}

/** How far the task runs after `events`; undefined when no answer says. */
export function standingRunTo(
  events: readonly OfsEvent[],
): StandingRunTo | undefined {
  let now: StandingRunTo | undefined;
  /** What stood before each answer, for an answer the runtime took back (`gate.reopened`). */
  const before = new Map<string, StandingRunTo | undefined>();
  for (const event of roundEvents(events)) {
    if (event.type === "gate.answered") {
      before.set(event.payload.gateId, now);
      now =
        event.payload.approval === undefined
          ? afterAnswer(now, event)
          : afterApproval(now, event);
    } else if (event.type === "gate.reopened") {
      const { gateId } = event.payload;
      if (before.has(gateId)) now = before.get(gateId);
    } else if (now !== undefined) now = afterStep(now, event);
  }
  return now;
}

/** How far the task runs, for its record: undefined when no answer says, and once it is over. */
export function taskRunTo(store: Store, taskId: string): RunTo | undefined {
  const status = store.getTask(taskId)?.status;
  // A failed task still shows its target: a retry goes on towards it, as one after a cancel does.
  if (status === "completed" || status === "cancelled") return undefined;
  const standing = standingRunTo(store.eventsOf(taskId, RUN_TO_EVENTS));
  if (standing === undefined) return undefined;
  const { ended: _ended, ...runTo } = standing;
  return runTo;
}

/** A target in words. */
export function targetText(to: string): string {
  if (to === NEXT_STAGE) return "the end of the next stage";
  return to === PULL_REQUEST ? "the pull request" : `checkpoint ${to}`;
}

/** The end of an answer's line in the log, when it says how far the task runs. */
export function runsToText(to: string | undefined): string {
  return to === undefined ? "" : `, runs to ${targetText(to)}`;
}

/** The approval that answered the gate, from its `gate.answered`; undefined when somebody did. */
export function gateApproval(
  answers: readonly OfsEvent[],
  gateId: string,
): Approval | undefined {
  const answer = answers.findLast(
    (e) => e.type === "gate.answered" && e.payload.gateId === gateId,
  );
  return answer?.type === "gate.answered" ? answer.payload.approval : undefined;
}

/** What a command that gives `answer` at `gate` needs besides: `iterate` is refused without a note. */
function noteFlag(gate: string, answer: string): string {
  return gate === RUN_TO_GATE && answer === ITERATE
    ? ' --text "<your note>"'
    : "";
}

/** An argument quoted for a POSIX shell, unless it needs no quoting. */
function quote(s: string): string {
  return /^[A-Za-z0-9_.:-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/** `ofs answer` commands for a gate. Arguments are quoted for a POSIX shell when needed. */
export function answerCommands({ id, gate, answers }: GateRecord): string[] {
  if (answers && answers.length > 0)
    return answers.map(
      (a) => `ofs answer ${id} ${quote(a)}${noteFlag(gate, a)}`,
    );
  return [`ofs answer ${id} --text "<your answer>"`];
}

/** Who an answer in the log is from, in words: a person, a delegate, or the approval that gave it. */
export function answerSource(
  payload: Pick<PayloadMap["gate.answered"], "approval" | "by" | "delegate">,
): string {
  const { approval, by, delegate } = payload;
  return approval === undefined
    ? answererText(by, delegate)
    : approvalText(approval);
}

/** Why an answer cannot say that the task runs to `to`; undefined when it can. */
export function targetRefusal(
  store: Store,
  gate: GateRecord,
  answer: { to: string; choice: string | undefined; by: string },
): string | undefined {
  const { to, choice, by } = answer;
  if (by === DELEGATE_BY)
    return `only a person says how far a task runs (--to): that answers gates ahead of time, also ones no rule of a delegate covers. Answer gate ${gate.id} (${gate.gate}) without it`;
  if (gate.gate === RUN_TO_GATE && choice === ITERATE)
    return `${ITERATE} takes no target (--to): the stage runs again and the task stops here again`;
  const opened = store
    .eventsOf(gate.taskId, ["gate.opened"])
    .find((e) => e.payload.gateId === gate.id);
  const targets = opened?.payload.targets;
  if (targets === undefined)
    return `gate ${gate.id} (${gate.gate}) was opened by a version of ofs that recorded no targets: answer it without --to`;
  return targets.includes(to)
    ? undefined
    : `${JSON.stringify(to)} is no target of this task's factory (--to takes: ${targets.join(", ")})`;
}
