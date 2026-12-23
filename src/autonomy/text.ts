/** An assessment and a vote in one line, for the text log, `ofs show` and `ofs autonomy`. */
import type { OfsEvent } from "../exec/events.js";
import type {
  AutonomyDecision,
  AutonomyResult,
  AutonomyVote,
} from "./types.js";

/** A model's words on one line, so that they cannot look like another line of the output. */
function oneLine(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, " ").trim();
}

/** `person: step never, rule 1 (dependency file package.json changed)`. */
export function assessmentText(
  result: AutonomyResult,
  decided: AutonomyDecision,
): string {
  return `${result}: step ${decided.step}, ${decided.rule} (${oneLine(decided.reason)})`;
}

/** `vote 1: no-person (a small fix with its test)`. */
export function voteText(
  vote: Pick<AutonomyVote, "vote" | "label" | "reason">,
): string {
  return `vote ${vote.vote}: ${vote.label ?? "no valid vote"} (${oneLine(vote.reason)})`;
}

export function describeAutonomyEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "autonomy.voted":
      return `gate ${e.payload.gate} policy, ${voteText(e.payload)}`;
    case "autonomy.assessed":
      return `gate ${e.payload.gate} policy (${e.payload.mode}): ${assessmentText(e.payload.result, e.payload.decided)}`;
    default:
      return undefined;
  }
}
