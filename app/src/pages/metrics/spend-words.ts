/**
 * How the Spend and Efficiency tabs write money, and what they say of a sum that is not whole.
 * A reported cost and an estimated one are never added (the runtime's rule): the amount shown is
 * what was reported, a `≥` before it says that some turn has no reported cost, and what the
 * runtime estimated is said beside it, marked `~`.
 */
import type { Caveat } from "../../kit/metric.tsx";
import { hoursText } from "../../kit/format.ts";
import type { AgentTimeData, CostData } from "./spend-reads.ts";

const CENTS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const COMPACT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** `$4.86`, and from a hundred dollars on `$505`: as the design writes an amount. */
export const moneyOf = (usd: number) =>
  `$${(Math.abs(usd) >= 100 ? WHOLE : CENTS).format(usd)}`;

export const several = (count: number) => WHOLE.format(count);

const turnsOf = (count: number) =>
  `${several(count)} ${count === 1 ? "turn" : "turns"}`;

/**
 * Whether a model's name says which version it is: a name without a digit (`opus`, `opus[1m]`) is
 * an alias, which means another model from one month to the next. What is in brackets is no part
 * of the name.
 */
export const namesVersion = (model: string) =>
  /\d/.test(model.replace(/\[.*\]$/, ""));

/** Whether the sum leaves a turn out: one whose cost was estimated, or not reported at all. */
export const isLowerBound = (cost: CostData) =>
  cost.estimated > 0 || cost.notReported > 0;

/**
 * An amount that belongs to `cost`, with `≥` before it where the sum is a lower bound. For a
 * number that falls as the cost rises (pull requests for $1,000), `bound` is `≤`.
 */
export function boundedText(
  text: string | null,
  cost: CostData,
  bound: "≥" | "≤" = "≥",
): string | null {
  if (text === null) return null;
  return isLowerBound(cost) ? `${bound} ${text}` : text;
}

/** The reported sum as it is written, `≥` before it where it is a lower bound; null for none. */
export const reportedText = (cost: CostData) =>
  boundedText(cost.usd === null ? null : moneyOf(cost.usd), cost);

/** What stands for a sum in a row: the reported amount, else the estimate, else that there is none. */
export function amountText(cost: CostData): string {
  const reported = reportedText(cost);
  if (reported !== null) return reported;
  if (cost.estimatedUsd !== null) return `~${moneyOf(cost.estimatedUsd)}`;
  return "not reported";
}

/** What a row's bar is as long as: the reported amount, else the estimate. */
export const lengthOf = (cost: CostData) => cost.usd ?? cost.estimatedUsd ?? 0;

/** How a row's amount is drawn: reported, estimated, or with nothing to measure. */
export const lookOf = (cost: CostData) =>
  cost.usd !== null
    ? undefined
    : cost.estimatedUsd !== null
      ? ("estimated" as const)
      : ("none" as const);

/** What the sum leaves out, in a few words; nothing when every turn reported its cost. */
function leftOut(cost: CostData): string | undefined {
  const parts: string[] = [];
  if (cost.estimatedUsd !== null)
    parts.push(
      `plus ~${moneyOf(cost.estimatedUsd)} estimated over ${turnsOf(cost.estimated)}`,
    );
  if (cost.notReported > 0)
    parts.push(`${turnsOf(cost.notReported)} reported no cost`);
  return parts.length === 0 ? undefined : parts.join(" · ");
}

const WHY =
  "A turn whose adapter reports no cost is never counted as zero, so the sum is a lower bound. Where the turn's model has a price, the runtime estimates its cost from its tokens; an estimate is said beside the sum and never added to it.";

/** The chip under a number that is a lower bound. */
export function caveatOf(cost: CostData): Caveat | undefined {
  const text = leftOut(cost);
  return text === undefined ? undefined : { text, detail: WHY };
}

/** The sentence under all the cards. */
export function footnote(cost: CostData): string {
  const base =
    "Costs are what each agent's adapter reported for its turns, read from the tasks' logs on this machine.";
  const out = leftOut(cost);
  return out === undefined
    ? `${base} What your providers bill can differ.`
    : `${base} A lower bound: ${out}, and what your providers bill can be higher.`;
}

/** `16.4M in · 318K out tokens`: what the turns reported; nothing where none did. */
export function tokensText(cost: CostData): string | undefined {
  const { inputTokens, outputTokens } = cost;
  if (inputTokens === null && outputTokens === null) return undefined;
  const said = (count: number | null) =>
    count === null ? "–" : COMPACT.format(count);
  return `${said(inputTokens)} in · ${said(outputTokens)} out tokens`;
}

/** The time as it is written, with `≥` before it where a turn recorded no time and is left out of the sum. */
export const agentTimeText = ({ ms, notRecorded }: AgentTimeData) => {
  if (ms === null) return null;
  return notRecorded === 0 ? hoursText(ms) : `≥ ${hoursText(ms)}`;
};

/** The chip under a time that leaves turns out; nothing when every turn recorded its own. */
export function timeCaveatOf({
  notRecorded,
}: AgentTimeData): Caveat | undefined {
  if (notRecorded === 0) return undefined;
  return {
    text: `${turnsOf(notRecorded)} recorded no time`,
    detail:
      "The runtime records no time for a scorer's turn, and older logs have none for any turn. A turn without a time is never counted as zero, so the sum is a lower bound.",
  };
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * `Nov 16`: the day a week starts on, as the server names it (`2026-11-16`). The day is the
 * server's, so it is written as it stands and not moved into the reader's zone.
 */
export function weekName(day: string): string {
  const [, month, date] = /^\d{4}-(\d\d)-(\d\d)$/.exec(day) ?? [];
  const name = MONTHS[Number(month) - 1];
  return name === undefined ? day : `${name} ${Number(date)}`;
}

/** A step of a scale of money: `$8`, `$0.50`, `$1.2K`. */
export function tickText(usd: number): string {
  if (usd >= 1000) return `$${COMPACT.format(usd)}`;
  return Number.isInteger(usd) ? `$${usd}` : `$${CENTS.format(usd)}`;
}
