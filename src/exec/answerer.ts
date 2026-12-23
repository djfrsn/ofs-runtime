/**
 * What a gate's answer in the log says, read in one way by every reader.
 *
 * Who gave it, in words: a gate is answered by a person (`by: "human"`) or by a named delegate of
 * one (`by: "delegate"` with the delegate's name, docs/cli.md). And the acceptance criteria in
 * force after it: an answer that sends the task back to work can replace the ones given with the
 * request (`ofs answer --criteria`). That reader is here and not in `criteria.ts` so that a
 * command that only reads the log loads no module more for it.
 */
import { z } from "zod";
import type { Actor } from "./actor.js";
import type { EventType, OfsEvent, TaskCriterion } from "./events.js";

/** The `by` of a `gate.answered` event written by `ofs answer --as`. */
export const DELEGATE_BY = "delegate";

/**
 * `foreman-bot (delegate)` for a delegate's answer, and the plain `by` for anyone else. A record
 * that says `by: "delegate"` and names no delegate is left as it stands: the log is the truth,
 * and this function does not invent a name for one that was written without it.
 */
export function answererText(by: string, delegate?: string): string {
  return delegate === undefined || delegate === ""
    ? by
    : `${delegate} (${DELEGATE_BY})`;
}

/** The actor of the last answer of a gate in its task's log; undefined when that names none. */
export function gateAnswerActor(
  events: readonly OfsEvent[],
  gateId: string,
): Actor | undefined {
  const answer = events.findLast(
    (e) => e.type === "gate.answered" && e.payload.gateId === gateId,
  );
  return answer?.type === "gate.answered" ? answer.payload.actor : undefined;
}

/** The event types `criteriaInForce` reads; `store.eventsOf` is given this list. */
export const CRITERIA_EVENTS = [
  "task.created",
  "gate.answered",
] as const satisfies readonly EventType[];

/** The answer that replaced a task's criteria: at which gate, by whom and when. */
export interface CriteriaChange {
  gate: string;
  /** Who answered, in words: `human`, or `foreman-bot (delegate)`. */
  by: string;
  /** Time of the answer's event; absent when the events the reader was given carry none. */
  at?: string;
}

/** A task's criteria in force, and the answer they come from when one replaced the first ones. */
export interface CriteriaInForce {
  criteria: TaskCriterion[];
  change?: CriteriaChange;
}

/** The fields of a logged event read here. `OfsEvent` fits it. */
interface CriteriaEvent {
  type: string;
  time?: string;
  payload: unknown;
}

const Criteria = z.array(z.object({ id: z.string(), text: z.string() }));
/** The criteria `task.created` carries, as a reader of any log sees them: odd values give none. */
const Created = z.object({ criteria: Criteria.catch([]) });
/** An answer that carries criteria; any other answer does not fit it and changes nothing. */
const Replacing = z.object({
  gate: z.string(),
  by: z.string(),
  delegate: z.string().optional(),
  criteria: Criteria.min(1),
});

/** The criteria an answer put in force; undefined for any other event. */
export function replacedCriteria(
  event: CriteriaEvent,
): Required<CriteriaInForce> | undefined {
  if (event.type !== "gate.answered") return undefined;
  const { data } = Replacing.safeParse(event.payload);
  if (data === undefined) return undefined;
  const change: CriteriaChange = {
    gate: data.gate,
    by: answererText(data.by, data.delegate),
  };
  if (event.time !== undefined) change.at = event.time;
  return { criteria: data.criteria, change };
}

/**
 * The criteria in force after `events`: those of the last answer that replaced them, else those
 * given with the request. Empty for a task without any.
 */
export function criteriaInForce(
  events: readonly CriteriaEvent[],
): CriteriaInForce {
  let inForce: CriteriaInForce = { criteria: [] };
  for (const event of events) {
    if (event.type === "task.created")
      inForce = {
        criteria: Created.safeParse(event.payload).data?.criteria ?? [],
      };
    else inForce = replacedCriteria(event) ?? inForce;
  }
  return inForce;
}

/** The change in words: `changed at gate ship by human at 2026-03-09T09:12:00.000Z`. */
export function criteriaChangeText(change: CriteriaChange): string {
  const at = change.at === undefined ? "" : ` at ${change.at}`;
  return `changed at gate ${change.gate} by ${change.by}${at}`;
}
