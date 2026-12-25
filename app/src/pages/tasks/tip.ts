/**
 * What a row says of its task while it is pointed at, from what the list's answer has. The answer
 * knows since when a task is in its state, not since when it is at its stage, and how often it was
 * sent back in all, not which visit of the stage this is; so the words are of the state and the task.
 */
import { doerOf } from "../../data/who.ts";
import { agoText } from "../../kit/format.ts";
import type { LongRow } from "../../kit/long-rows.tsx";
import type { RowTipWords } from "../../kit/row-tip.tsx";
import type { TaskData } from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

/** What the list has worked out of the task already. */
export interface Told {
  readonly row: Pick<LongRow, "mark" | "state" | "pill">;
  readonly cost: { readonly text: string; readonly detail: string };
  readonly now: string;
}

const OPEN: ReadonlySet<LongRow["mark"]> = new Set([
  "waiting",
  "blocked",
  "held",
  "running",
  "queued",
]);

/** `for 18m`: how long something has lasted. */
function lasting(since: string | undefined, now: string): string | undefined {
  if (since === undefined) return undefined;
  const ago = agoText(since, now);
  if (ago === "now") return "for less than a minute";
  return `for ${ago === "yesterday" ? "a day" : ago}`;
}

/** `3h ago`: when something ended. */
function past(at: string | undefined, now: string): string | undefined {
  if (at === undefined) return undefined;
  const ago = agoText(at, now);
  if (ago === "now") return "just now";
  return ago === "yesterday" ? ago : `${ago} ago`;
}

const joined = (...parts: readonly (string | undefined)[]) =>
  parts.filter((part) => part).join(". ") || undefined;

type Said = Pick<RowTipWords, "when" | "why">;

function openWords(task: TaskData, told: Told): Said {
  const { statusSince, status, waiting } = task;
  const { row, now } = told;
  const since = lasting(statusSince, now);
  switch (row.mark) {
    case "held":
      // Since when it is held is not in the answer.
      return { why: row.pill?.detail };
    case "waiting":
      // Which gate, and its question, are not in the answer.
      return { when: since, why: "For an answer to its open gate" };
    case "blocked":
      return { when: since, why: "For a decision its worker asked for" };
    case "running":
      if (status === "waiting_retry")
        return {
          when: ["waiting to run again", since].filter(Boolean).join(" "),
          why: waiting ?? row.pill?.detail,
        };
      return {
        when: since,
        why:
          row.pill?.detail ??
          (waiting === undefined ? undefined : `Waits ${waiting}`),
      };
    default:
      return { when: since, why: row.pill?.detail };
  }
}

function endedWords(task: TaskData, told: Told): Said {
  const { finishedAt, finishedByHand, resolved, failureReason } = task;
  const { row, now } = told;
  const when = past(finishedByHand?.at ?? finishedAt, now);
  if (row.mark === "done") return { when, why: "The factory finished it" };
  if (row.mark !== "failed") return { when, why: row.pill?.detail };
  const found =
    resolved === undefined
      ? undefined
      : `Resolved by ${doerOf(resolved).words}`;
  return { when, why: joined(found, failureReason ?? "No reason is recorded") };
}

/** Its name differs from it by the capital alone, and says it. */
const isPlain = (stage: string) =>
  stageName(stage).toLowerCase() === stage.toLowerCase();

const times = (count: number) =>
  count === 1 ? "once" : `${count.toLocaleString("en-US")} times`;

/** A cost that is as it was reported needs no more words. */
const costMore = ({ text, detail }: Told["cost"]) =>
  text.startsWith("$") ? undefined : detail;

export function tipOf(task: TaskData, told: Told): RowTipWords {
  const { stage, rework, stepIns } = task;
  const { row, cost } = told;
  const open = OPEN.has(row.mark);
  return {
    state: row.state,
    ...(open ? openWords(task, told) : endedWords(task, told)),
    facts: [
      ...(stage === undefined
        ? []
        : [
            {
              name: open ? "Stage" : "Last stage",
              text: stageName(stage),
              // The card is itself what is shown by pointing, so the identifier stands in it.
              detail: isPlain(stage) ? undefined : stage,
            },
          ]),
      ...(rework > 0 ? [{ name: "Sent back", text: times(rework) }] : []),
      ...(stepIns === undefined
        ? []
        : [{ name: "Stepped in", text: `people, ${times(stepIns)}` }]),
      {
        name: open ? "Cost so far" : "Cost",
        text: cost.text,
        detail: costMore(cost),
      },
    ],
  };
}
