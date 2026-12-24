/**
 * What was done to a task from outside the factory, read back from its log (`task.intervened`,
 * docs/events.md) and put into words. Nothing here writes one: `intervene.ts` does.
 */
import { answererText } from "./answerer.js";
import type {
  InterventionKind,
  OfsEvent,
  TaskIntervenedPayload,
} from "./events.js";
import { quote } from "./finally-log.js";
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

/** An intervention's line in the text log; undefined for every other event. */
export function describeInterventionEvent(e: OfsEvent): string | undefined {
  if (e.type !== "task.intervened") return undefined;
  const { by, delegate, channel, text } = e.payload;
  return `from outside the factory by ${answererText(by, delegate)} via ${channel}: ${interventionText(e.payload)}${text === undefined ? "" : `: ${quote(text)}`}`;
}
