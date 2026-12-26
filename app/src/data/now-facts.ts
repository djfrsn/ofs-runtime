/**
 * What else is known of the moment an open task is at, each fact under its own label: what a line
 * that says only the state (`doing.ts`) keeps for its card. What is not recorded has no fact.
 */
import type { LineFact } from "../kit/line-facts.tsx";
import { stageName } from "../kit/stage-words.ts";
import { actionWords } from "./action-words.ts";
import { clockAhead } from "./clock-words.ts";
import { capital, firstLine, lasted, pullCount } from "./doing.ts";
import type { DoingData, DoingOf, StandingTask } from "./doing-facts.ts";

/** A fact that has a value; the others are left out. */
const known = (
  ...facts: readonly (readonly [string, string | undefined])[]
): readonly LineFact[] =>
  facts.flatMap(([label, value]) => (value ? [{ label, value }] : []));

const ofAll = (done: number, of: number | undefined) =>
  of === undefined || of < 2 ? undefined : `${done} of ${of}`;

/** Why the agent is at work again, where something sent it back. */
function againFacts({ again }: DoingOf<"agent">): readonly LineFact[] {
  switch (again?.kind) {
    case "review":
      return known(["Findings", again.points?.toLocaleString("en-US")]);
    case "stage":
      return known(["Sent back from", stageName(again.from)]);
    case "check":
      return known(
        ["Failed check", again.name],
        ["Attempt", ofAll(again.attempt, again.of) ?? `${again.attempt}`],
      );
    default:
      return [];
  }
}

function agentFacts(doing: DoingOf<"agent">, now: string) {
  const { call, round } = doing;
  const words = call && actionWords(call);
  const runs = call !== undefined && call.endedAt === undefined;
  const age = lasted(call?.endedAt ?? call?.at, now);
  return [
    ...known(["Round", round?.toLocaleString("en-US")]),
    ...againFacts(doing),
    ...known(
      [
        runs ? "Action" : "Last action",
        words === undefined
          ? "None yet"
          : runs
            ? words.doing
            : capital(words.did),
      ],
      [runs ? "Began" : "Ended", age && `${age} ago`],
    ),
  ];
}

function ofMoment(
  doing: DoingData,
  { pull, retryDueAt }: StandingTask,
  now: string,
): readonly LineFact[] {
  switch (doing.kind) {
    case "agent":
      return agentFacts(doing, now);
    case "checks":
      return known(
        ["Check", doing.name],
        ["Done", ofAll(doing.done, doing.of)],
      );
    case "machine":
      return known(["Next", doing.next]);
    case "command":
      return known(["Note", doing.note]);
    default:
      return ofWait(doing, { pull, retryDueAt }, now);
  }
}

/** A task no agent and no command is at work on: what it waits for outside of the factory. */
function ofWait(
  doing: DoingData,
  { pull, retryDueAt }: Pick<StandingTask, "pull" | "retryDueAt">,
  now: string,
): readonly LineFact[] {
  switch (doing.kind) {
    case "pull-checks": {
      const count = pullCount(pull);
      return known(
        ["Check", doing.again],
        ["Done", count && `${count.done} of ${count.of}`],
      );
    }
    case "land-wait":
      return known(["After", doing.after], ["Note", doing.note]);
    case "landing":
      return known([
        "Checks on",
        doing.checking && `Newest ${pull?.base ?? "base"}`,
      ]);
    case "landed":
      return known(["Pushed to", pull?.base]);
    case "limit":
      return known(
        ["Limit", doing.what],
        [
          doing.resetsAt === undefined ? "Tries again" : "Resumes",
          clockAhead(retryDueAt ?? doing.resetsAt, now),
        ],
      );
    case "offline":
      return known(["Runner", "Offline"]);
    // What waits on a person is said on the line itself, and an end has a row of its own.
    default:
      return [];
  }
}

export function nowFacts(task: StandingTask, now: string): readonly LineFact[] {
  const { doing, holds = [], status, waiting } = task;
  if (holds.length > 0) return [];
  if (doing !== undefined) return ofMoment(doing, task, now);
  return status === "waiting_retry"
    ? known(["Waiting for", waiting && firstLine(waiting)])
    : [];
}
