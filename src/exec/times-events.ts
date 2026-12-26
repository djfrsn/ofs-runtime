/** Which events of a log the times of its task are counted from (`times-fold.ts`). */
import type { TimedTurn } from "./command-times.js";
import type { OfsEvent } from "./events.js";
import { isTitleEvent } from "./title-log.js";

/**
 * Events that are not the task's work. Written after its run: scores, judge turns and their
 * sessions, corrections of what a turn's event says, and what is said of the commit it landed
 * (`ofs mark`), maybe days later. Written beside it: the title a model gives the task, and the
 * sorting of the factory's complaints.
 * A judge turn that names a visit was asked while the task ran, by the policy of a gate.
 */
export function isTaskWork(event: OfsEvent): boolean {
  if (/^(?:score\.|bench\.|complaint\.sort|mark\.given$)/.test(event.type))
    return false;
  if (event.type === "turn.corrected" || isTitleEvent(event)) return false;
  if (event.type === "turn.started" || event.type === "turn.completed")
    return event.payload.kind !== "judge" || event.payload.visit !== undefined;
  if (event.type === "session.configured")
    return event.payload.kind !== "judge";
  return true;
}

/** What takes up a task that has ended: a retry, or the next round of it (`ofs reopen`). */
export const TAKEN_UP = /^task\.(?:retried|reopened)$/;

/** Once a task has ended its time goes on only for its runner, which ends the run, and to be taken up. */
export const AFTER_THE_END =
  /^(?:(?:runner|finally|turn|session|work|command|step)\..+|error|slot\.waited|task\.(?:retried|reopened))$/;

export const THE_END = /^task\.(?:completed|failed|cancelled)$/;

/** The tool calls of each turn that returned, by the id of its `turn.completed`. */
export function callsByTurn(
  events: readonly OfsEvent[],
  turns: readonly TimedTurn[],
): Map<string, TimedTurn["toolCalls"]> {
  const bySession = new Map<string | undefined, TimedTurn[]>();
  for (const turn of turns) {
    const of = bySession.get(turn.sessionKey) ?? [];
    of.push(turn);
    bySession.set(turn.sessionKey, of);
  }
  const out = new Map<string, TimedTurn["toolCalls"]>();
  for (const event of events) {
    if (event.type !== "turn.completed") continue;
    const calls = bySession.get(event.payload.sessionKey)?.shift()?.toolCalls;
    // Another number of calls is another turn's record: then nothing is known of this one.
    if (calls?.length === event.payload.toolCalls) out.set(event.id, calls);
  }
  return out;
}
