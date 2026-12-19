/**
 * What the Measure view counts: the verdicts of each scorer in a factory's log, whether its
 * agreement record validates it now, and the cost-against-pass-rate points of a benchmark run.
 *
 * Pure functions, as everything in this folder is. Their input is untrusted: the events come from
 * a log this version may not know every type of, and the agreement record is a file on disk that
 * another tool may have written. Every field is read defensively; anything unreadable is left out
 * rather than guessed, and a missing number is never a zero.
 *
 * Definitions: docs/measure.md (scorers, validation, benchmarks) and docs/ui.md ("Measure").
 */
import type { NumbersEvent } from "./facts.js";

// ---------------------------------------------------------------------------
// Scorers: the verdicts in the log
// ---------------------------------------------------------------------------

/** Event types the scorer tallies read. Readers may fetch only these. */
export const SCORE_EVENT_TYPES: readonly string[] = ["score.recorded"];

/** How many of a scorer's most recent verdicts are kept. */
export const LAST_VERDICTS = 10;

/** One verdict a scorer's judge recorded, as the log holds it. */
export interface ScoreVerdict {
  taskId: string;
  /** `worker <id>`, `stage <name>` or `task`. */
  target: string;
  label: string;
  passed: boolean;
  /** The judge's reason, in its own words. Shown as text. */
  reason: string;
  at: string;
}

/** One scorer of one factory: how often its judge passed, and its latest verdicts. */
export interface ScorerTally {
  slug: string;
  /** The scorer's name as the latest verdict recorded it; the slug until one does. */
  name: string;
  verdicts: number;
  passed: number;
  /** `passed / verdicts`; null when the log holds no verdict of this scorer. */
  passRate: number | null;
  /** The most recent verdicts, newest first, at most `LAST_VERDICTS`. */
  last: ScoreVerdict[];
  /** The rubric digest of the **latest** verdict; absent when that verdict recorded none. */
  rubricDigest?: string;
}

const str = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
const obj = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** `worker implementer`, `stage review`, or `task` for a whole-task score. */
export function targetLabel(target: unknown): string {
  const t = obj(target);
  const kind = str(t["kind"]) ?? "task";
  const name = str(t["name"]);
  return name !== undefined && name !== "" ? `${kind} ${name}` : kind;
}

export function emptyScorerTally(slug: string): ScorerTally {
  return { slug, name: slug, verdicts: 0, passed: 0, passRate: null, last: [] };
}

/** Folds one event into the tallies, keyed by scorer slug. Events must come in log order. */
export function foldScore(
  tallies: Map<string, ScorerTally>,
  event: NumbersEvent,
): void {
  if (event.type !== "score.recorded") return;
  const p = obj(event.payload);
  const slug = str(p["slug"]);
  if (slug === undefined || slug === "") return;
  const tally = tallies.get(slug) ?? emptyScorerTally(slug);
  tally.name = str(p["scorer"]) ?? tally.name;
  tally.verdicts += 1;
  if (p["passed"] === true) tally.passed += 1;
  tally.passRate = tally.passed / tally.verdicts;
  // The digest of the **latest** verdict, whatever it is: a verdict that records no rubric clears
  // it, rather than leaving an earlier verdict's rubric standing in for one nothing says.
  const digest = str(p["rubricDigest"]);
  if (digest !== undefined) tally.rubricDigest = digest;
  else delete tally.rubricDigest;
  tally.last.unshift({
    taskId: event.taskId ?? "",
    target: targetLabel(p["target"]),
    label: str(p["label"]) ?? "",
    passed: p["passed"] === true,
    reason: str(p["reason"]) ?? "",
    at: event.time,
  });
  if (tally.last.length > LAST_VERDICTS) tally.last.length = LAST_VERDICTS;
  tallies.set(slug, tally);
}

/** The tallies of every scorer that recorded a verdict in these events (in log order). */
export function tallyScores(
  events: Iterable<NumbersEvent>,
): Map<string, ScorerTally> {
  const tallies = new Map<string, ScorerTally>();
  for (const event of events) foldScore(tallies, event);
  return tallies;
}

// ---------------------------------------------------------------------------
// Scorers: the agreement record beside the log
// ---------------------------------------------------------------------------

/** The numbers of an agreement record (`scorers/<slug>/agreement.json`), read defensively. */
export interface AgreementNumbers {
  n: number;
  /** Share of pairs where the judge chose the person's label; null when the record has none. */
  agreement: number | null;
  /** Cohen's kappa; null when it is undefined or the record has none. */
  kappa: number | null;
  minSamples: number | null;
  minAgreement: number | null;
  computedAt?: string;
  /**
   * What the record itself claims. `scorerState` does **not** trust it: it checks `n` and
   * `agreement` against the record's own thresholds again, because another tool (or a half-written
   * file) could claim a scorer is validated without the numbers behind it.
   */
  validated: boolean;
  /** The rubric the judge labels behind the record were made under. */
  rubricDigest?: string;
}

/** Reads a stored agreement record. Undefined when the file held nothing that reads as one. */
export function readAgreementNumbers(
  record: unknown,
): AgreementNumbers | undefined {
  if (typeof record !== "object" || record === null || Array.isArray(record))
    return undefined;
  const r = record as Record<string, unknown>;
  const thresholds = obj(r["thresholds"]);
  const out: AgreementNumbers = {
    n: num(r["n"]) ?? 0,
    agreement: num(r["agreement"]) ?? null,
    kappa: num(r["kappa"]) ?? null,
    minSamples: num(thresholds["minSamples"]) ?? null,
    minAgreement: num(thresholds["minAgreement"]) ?? null,
    validated: r["validated"] === true,
  };
  const at = str(r["computedAt"]);
  if (at !== undefined) out.computedAt = at;
  const digest = str(r["rubricDigest"]);
  if (digest !== undefined) out.rubricDigest = digest;
  return out;
}

/** Whether a scorer is validated now, and the words that say why. */
export interface ScorerState {
  validated: boolean;
  reason: string;
}

const percent = (value: number | null): string =>
  value === null ? "n/a" : `${Math.round(value * 100)}%`;

/**
 * A scorer is validated only by an agreement record that passes and that was computed under the
 * rubric its latest verdict was made under (editing the rubric or the labels invalidates it,
 * docs/measure.md). Anything else is unvalidated, with the reason in words.
 *
 * The record's own `validated` flag decides nothing: `n` and `agreement` are checked against the
 * thresholds the record stores, the same test `meetsThresholds` makes in `src/measure/agreement.ts`
 * (`agreement !== null && n >= minSamples && agreement >= minAgreement`). A record that claims to
 * be validated without the numbers behind it — a stale file, or one another tool wrote — would
 * otherwise turn an unvalidated judge into a measurement, which is the one thing this must not do.
 * A record that names no thresholds cannot be judged at all, so it does not validate anything.
 *
 * Provenance is checked both ways: the record must name a rubric, and so must the latest verdict it
 * would validate. A verdict that records no `rubricDigest` cannot be shown to have been made under
 * the rubric the person labelled, so it leaves the scorer unvalidated. Only a scorer with **no**
 * verdict in the log at all is judged on the record alone: there is nothing then for the record to
 * disagree with.
 */
export function scorerState(
  record: AgreementNumbers | undefined,
  verdicts: Pick<ScorerTally, "verdicts" | "rubricDigest">,
): ScorerState {
  if (record === undefined) {
    return {
      validated: false,
      reason:
        "no agreement record yet: label the same tasks yourself, then run ofs score agreement <scorer> --labels <file>",
    };
  }
  if (record.rubricDigest === undefined) {
    return {
      validated: false,
      reason:
        "the agreement record does not say which rubric it was computed under: score again and label again",
    };
  }
  if (verdicts.verdicts > 0 && verdicts.rubricDigest === undefined) {
    return {
      validated: false,
      reason:
        "the latest score does not say which rubric it was made under, so the agreement record cannot be tied to it",
    };
  }
  if (
    verdicts.rubricDigest !== undefined &&
    verdicts.rubricDigest !== record.rubricDigest
  ) {
    return {
      validated: false,
      reason:
        "the rubric or the labels changed since the agreement record: score again and label again",
    };
  }
  if (record.minSamples === null || record.minAgreement === null) {
    return {
      validated: false,
      reason: `the agreement record (n=${record.n}) names no thresholds to judge it by: run ofs score agreement again`,
    };
  }
  if (
    record.agreement === null ||
    record.n < record.minSamples ||
    record.agreement < record.minAgreement
  ) {
    return {
      validated: false,
      reason: `agreement ${percent(record.agreement)} on n=${record.n} does not meet the thresholds (needs n >= ${record.minSamples}, agreement >= ${percent(record.minAgreement)})`,
    };
  }
  return {
    validated: true,
    reason: `agreement ${percent(record.agreement)} on n=${record.n} meets the thresholds`,
  };
}

// ---------------------------------------------------------------------------
// Benchmarks: cost against pass rate
// ---------------------------------------------------------------------------

/** One configuration of a benchmark run, as the chart reads it. */
export interface CostPassRow {
  configuration: string;
  /** Summed over the trials that reported one; null when none did. */
  costUsd: number | null;
  /** `pass / (pass + fail)` over the trials the code checks decided; null when none was. */
  passRate: number | null;
  /** Trials of this configuration that ran. */
  ran: number;
}

export interface CostPassPoint {
  configuration: string;
  costUsd: number;
  passRate: number;
  ran: number;
}

/** Why a configuration is not a point on the chart. Both are listed under it, never drawn at zero. */
export const COST_NOT_REPORTED = "cost not reported";
export const NO_PASS_RATE = "no pass rate from the code checks";

export interface CostPassChart {
  /** One point per configuration that reported both a cost and a pass rate, in the given order. */
  points: CostPassPoint[];
  /** The configurations left out, with the reason. */
  omitted: Array<{ configuration: string; reason: string }>;
}

/**
 * Cost against pass rate, one point per configuration. A configuration whose adapter reported no
 * cost, or whose trials no code check decided, is **not** drawn at zero: it is listed under the
 * chart with the reason, because zero would be a measurement nobody made.
 */
export function costAgainstPassRate(
  rows: readonly CostPassRow[],
): CostPassChart {
  const chart: CostPassChart = { points: [], omitted: [] };
  for (const row of rows) {
    if (row.costUsd === null)
      chart.omitted.push({
        configuration: row.configuration,
        reason: COST_NOT_REPORTED,
      });
    else if (row.passRate === null)
      chart.omitted.push({
        configuration: row.configuration,
        reason: NO_PASS_RATE,
      });
    else
      chart.points.push({
        configuration: row.configuration,
        costUsd: row.costUsd,
        passRate: row.passRate,
        ran: row.ran,
      });
  }
  return chart;
}
