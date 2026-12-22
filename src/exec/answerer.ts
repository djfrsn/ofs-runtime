/**
 * Who answered a gate, in words. A gate is answered by a person (`by: "human"`) or by a named
 * delegate of one (`by: "delegate"` with the delegate's name, docs/cli.md); every reader that
 * names the answerer says it the same way, through this one function.
 */
import type { Actor } from "./actor.js";
import type { OfsEvent } from "./events.js";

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
