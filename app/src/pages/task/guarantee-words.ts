/**
 * What a finding says in the table of the guarantees: its limit, its two numbers, and by how much
 * it broke. Only what is recorded: a sign before a limit is there where the numbers prove it, as
 * the record does not say whether a limit is a most or a least.
 */
import type {
  GuaranteeEnd,
  GuaranteeFound,
  GuaranteeRow,
} from "../../kit/guarantees.tsx";
import type { FindingData } from "./guarantee-reads.ts";

/** The runtime's own unit of a scenario, which a page has less room for. */
const SHORT = new Map([
  ["seconds", "s"],
  ["%", "%"],
]);

/** A unit there is no room for beside each number of a scale, or in a pill. */
const isLong = (unit: string) => unit.length > 5;

/** A number as it was recorded, without the noise of binary fractions. */
const digits = (value: number) =>
  value.toLocaleString("en-US", { maximumSignificantDigits: 12 });

/** The number with its unit, which stays on its line where it is short. */
export function amount(value: number, unit: string): string {
  const short = SHORT.get(unit) ?? unit;
  const between = short === "%" ? "" : isLong(short) ? " " : "\u00A0";
  return `${digits(value)}${between}${short}`;
}

const END = {
  kept: "kept",
  broken: "broken",
  error: "unknown",
} satisfies Record<FindingData["status"], GuaranteeEnd>;

/**
 * Whether it is a command that must end well in time. A stress scenario with a measure of its own
 * is one too when the scenario failed; its number is then the seconds it ran.
 */
const isScenario = ({ kind, unit }: FindingData) =>
  kind === "replay" || (kind === "stress" && unit === "seconds");

/** What the number is held against. */
const boundOf = ({ limit, pin }: FindingData) => limit ?? pin ?? undefined;

/** How far a broken number is past its bound; nothing where that is not what broke. */
function past(finding: FindingData): number | undefined {
  const { status, measured } = finding;
  const bound = boundOf(finding);
  if (status !== "broken" || measured === null || bound === undefined)
    return undefined;
  if (isScenario(finding) || measured === bound) return undefined;
  return measured - bound;
}

/** The sign of a limit: a kept number is on its good side, and a broken one on the other. */
function signOf({ status, measured, limit }: FindingData): string {
  if (limit === undefined || measured === null || measured === limit) return "";
  if (status === "error") return "";
  return measured < limit === (status === "kept") ? "≤ " : "≥ ";
}

function limitOf(finding: FindingData): GuaranteeRow["limit"] {
  const { limit, pin, unit } = finding;
  if (isScenario(finding))
    return {
      text: "Must pass",
      under: limit === undefined ? undefined : `within ${amount(limit, unit)}`,
    };
  if (limit !== undefined)
    return { text: `${signOf(finding)}${amount(limit, unit)}` };
  if (pin === undefined || pin === null) return { text: "—", under: "no pin" };
  return { text: amount(pin, unit), under: "pin" };
}

function nowOf(finding: FindingData): GuaranteeRow["now"] {
  const { measured, unit, status } = finding;
  if (measured === null) return { text: "—" };
  if (!isScenario(finding)) return { text: amount(measured, unit) };
  return {
    text: status === "kept" ? "Passed" : "Failed",
    under: `in ${amount(measured, unit)}`,
  };
}

/** The number at the earlier commit: of a scenario it is there only when it passed. */
function beforeOf(finding: FindingData): string | undefined {
  const { before, unit } = finding;
  if (before === undefined || before === null) return undefined;
  return isScenario(finding) ? "Passed" : amount(before, unit);
}

/** `Broke · 10 ms over`; a unit of many letters has no room in it. */
function resultOf(finding: FindingData): string {
  const { status, measured, unit } = finding;
  if (status === "kept") return "Kept";
  if (status === "error")
    return measured === null ? "Not measured" : "Not judged";
  const by = past(finding);
  if (by === undefined) return "Broke";
  const size = isLong(unit) ? digits(Math.abs(by)) : amountPast(by, unit);
  return `Broke · ${size} ${by > 0 ? "over" : "under"}`;
}

const amountPast = (by: number, unit: string) =>
  amount(Number(Math.abs(by).toPrecision(12)), unit);

/** The one line of a stacked row, up to the number now, which stands out. */
function lineOf(finding: FindingData, kind: string): string {
  const limit = limitOf(finding);
  const before = beforeOf(finding);
  const held = isScenario(finding)
    ? ["must pass", limit.under].filter(Boolean).join(" ")
    : limit.under === "pin"
      ? `pin ${limit.text}`
      : limit.under === undefined
        ? `limit ${limit.text}`
        : limit.under;
  return `${kind} · ${held} · ${before === undefined ? "" : `${before} → `}`;
}

function titleOf(finding: FindingData): string {
  const { status, measured, unit, pin } = finding;
  if (status === "error")
    return measured === null ? "No number came back" : "It could not be judged";
  const by = past(finding);
  if (by === undefined || measured === null) return "It did not pass";
  const bound = pin === undefined ? "limit" : "pin";
  return `${amount(measured, unit)} is ${amountPast(by, unit)} ${by > 0 ? "over" : "under"} the ${bound}`;
}

function marksOf(finding: FindingData): GuaranteeFound["marks"] {
  const { measured, before, unit, pin } = finding;
  const bound = boundOf(finding);
  if (past(finding) === undefined || measured === null || bound === undefined)
    return undefined;
  // Three long units side by side would run into each other, and the row has them.
  const text = (value: number) =>
    isLong(unit) ? digits(value) : amount(value, unit);
  return {
    bound: pin === undefined ? "Limit" : "Pin",
    limit: { value: bound, text: text(bound) },
    now: { value: measured, text: text(measured) },
    ...(before !== undefined &&
      before !== null && { before: { value: before, text: text(before) } }),
  };
}

const KINDS = new Map([
  ["budget", "Budget"],
  ["ratchet", "Ratchet"],
  ["replay", "Replay"],
  ["stress", "Stress"],
]);

/** One finding as a row; what comes of a promise that was not kept is the caller's to say. */
export function rowOf(
  finding: FindingData,
): Omit<GuaranteeRow, "found"> & { found?: GuaranteeFound } {
  const { id, says, beforeReason, status, message } = finding;
  const kind = KINDS.get(finding.kind) ?? finding.kind;
  const result = resultOf(finding);
  return {
    id,
    notes: [
      says,
      ...(beforeReason === undefined ? [] : [`None before: ${beforeReason}`]),
    ],
    kind,
    limit: limitOf(finding),
    before: beforeOf(finding),
    now: nowOf(finding),
    end: END[status],
    result,
    word: status === "broken" ? "Broke" : result,
    line: lineOf(finding, kind),
    ...(status !== "kept" && {
      found: {
        title: titleOf(finding),
        text: message,
        marks: marksOf(finding),
      },
    }),
  };
}

/** How many were kept, broke, or have no number, in the words of a count. */
export function countsOf(findings: readonly FindingData[]) {
  const of = (status: FindingData["status"]) =>
    findings.filter((one) => one.status === status);
  const errors = of("error");
  return {
    kept: of("kept").length,
    broken: of("broken").length,
    unknown: errors.length,
    /** What is so of those without an answer. */
    word: errors.every(({ measured }) => measured === null)
      ? "not measured"
      : "not judged",
  };
}
