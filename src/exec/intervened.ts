/**
 * What was done to a task from outside the factory, read back from its log (`task.intervened`,
 * docs/events.md) and put into words, and the commands delegates gave for it. Nothing here
 * writes one: `intervene.ts`, `intervention-noticed.ts` and `interventions.ts` do.
 */
import { actorText } from "./actor.js";
import { answererText } from "./answerer.js";
import type { DelegatedCommand } from "./delegated.js";
import type {
  InterventionKind,
  OfsEvent,
  PayloadMap,
  TaskIntervenedPayload,
} from "./events.js";
import { quote } from "./finally-log.js";
import { describePauseEvent } from "./pause.js";
import { describeQaEvent } from "./qa.js";
import type { Store } from "./store.js";

/** One intervention as every reader carries it: its event's payload, and when. */
export type Intervention = TaskIntervenedPayload & { at: string };

/**
 * Every intervention recorded for the task, oldest first, as the field of the task's detail; no
 * field for a task with nothing recorded.
 */
export function taskInterventions(
  store: Store,
  taskId: string,
): { interventions?: Intervention[] } {
  const interventions = store
    .eventsOf(taskId, ["task.intervened"])
    .map((event) => ({ ...event.payload, at: event.time }));
  return interventions.length === 0 ? {} : { interventions };
}

const COMMAND_OF = {
  "task.retried": "retry",
  "task.reopened": "reopen",
  "task.cancelled": "cancel",
  "task.resumed": "resume",
} as const;

/**
 * The retries, reopenings, cancels, pauses, stops and resumes delegates gave (`--as`, docs/cli.md),
 * oldest first, as the field of the task's detail; no field for a task without any.
 */
export function delegatedCommands(
  store: Store,
  taskId: string,
): { delegated?: DelegatedCommand[] } {
  const delegated = store
    .eventsOf(taskId, [
      "task.retried",
      "task.reopened",
      "task.cancelled",
      "task.paused",
      "task.resumed",
    ])
    .flatMap((event): DelegatedCommand[] => {
      const { by, delegate, for: person } = event.payload;
      if (delegate === undefined) return [];
      const text =
        event.type === "task.reopened" || event.type === "task.cancelled"
          ? event.payload.reason
          : event.payload.note;
      const act: DelegatedCommand = {
        at: event.time,
        command:
          event.type === "task.paused"
            ? event.payload.how
            : COMMAND_OF[event.type],
        by,
        delegate,
      };
      if (person !== undefined) act.for = person;
      if (text !== undefined) act.text = text;
      return [act];
    });
  return delegated.length === 0 ? {} : { delegated };
}

const WORDS = {
  push: "commits pushed to its branch",
  merge: "its pull request merged or queued",
  rerun: "a check run again on the forge",
  config: "the machine's config changed",
  worktree: "its worktree edited",
  note: "note",
} satisfies Record<Exclude<InterventionKind, "take">, string>;

/** What was done, without the text that goes with it. */
export function interventionText(payload: TaskIntervenedPayload): string {
  return payload.kind === "take"
    ? `work taken to branch ${payload.branch} at commit ${payload.commit.slice(0, 12)} in ${payload.repo}`
    : WORDS[payload.kind];
}

/** Who the record is by, in words: `noticed by the runtime` for an act nobody told it. */
export function interventionBy(payload: TaskIntervenedPayload): string {
  if (payload.kind !== "take" && payload.noticed !== undefined)
    return "noticed by the runtime";
  return payload.actor === undefined ? payload.by : actorText(payload.actor);
}

/** What caused a task, at the end of its first line in the text log. */
export const causedByText = ({
  causedBy,
}: PayloadMap["task.created"]): string =>
  causedBy === undefined ? "" : ` (caused by task ${causedBy.task})`;

/** The line in the text log of an intervention, a pause or a check after the merge; else undefined. */
export function describeInterventionEvent(e: OfsEvent): string | undefined {
  if (e.type !== "task.intervened")
    return describePauseEvent(e) ?? describeQaEvent(e);
  const { by, delegate, channel, text } = e.payload;
  const who =
    by === "runtime"
      ? `, ${interventionBy(e.payload)}`
      : ` by ${answererText(by, delegate)} via ${channel}`;
  return `from outside the factory${who}: ${interventionText(e.payload)}${text === undefined ? "" : `: ${quote(text)}`}`;
}
