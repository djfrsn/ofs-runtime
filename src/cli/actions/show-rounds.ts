/** The rounds of a task that was opened again (`ofs reopen`), as `ofs show` prints them. */
import type { TaskRound } from "../../exec/rounds.js";
import { costTotalsText } from "../../exec/turn-cost.js";
import type { TaskDetail } from "../../runtime/read.js";
import { durationText } from "./show-times.js";

function endText({ end, endedAt, endReason }: TaskRound): string {
  if (end === undefined) return "goes on";
  const why = endReason === undefined ? "" : ` (${endReason})`;
  return `${end} ${endedAt}${why}`;
}

function roundLines(round: TaskRound): string {
  const { reason, check, from, branch, pullRequest, cost } = round;
  const facts = [
    from === undefined
      ? `began ${round.startedAt}`
      : `began ${round.startedAt} at ${from}`,
    endText(round),
    durationText(round.durationMs),
    ...(cost.turns === 0 ? [] : [costTotalsText(cost)]),
    ...(branch === undefined ? [] : [`branch ${branch}`]),
    ...(pullRequest === undefined ? [] : [pullRequest.url]),
  ];
  const failed =
    check === undefined
      ? ""
      : `      check that failed: ${check.name}${check.url === undefined ? "" : ` ${check.url}`}\n`;
  const why =
    reason === undefined
      ? ""
      : `      reason: ${reason.split("\n").join("\n        ")}\n`;
  return `    ${round.round}: ${facts.join("; ")}\n${failed}${why}`;
}

/** One block for all rounds; nothing for a task that was never opened again. */
export function roundsLines({ rounds, durationMs }: TaskDetail): string {
  if (rounds === undefined) return "";
  const whole =
    durationMs === undefined
      ? ""
      : ` (${durationText(durationMs)} in all, without the time between them)`;
  return `  rounds${whole}:\n${rounds.map(roundLines).join("")}`;
}
