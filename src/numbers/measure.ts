/**
 * What the Measure view counts: the verdicts of each scorer in a factory's log, what its judge
 * cost, how often it gave the same label twice, and the cost-against-pass-rate points of a
 * benchmark run. Whether a scorer is validated is said in `src/measure/agreement.ts` alone.
 *
 * Pure functions, as everything in this folder is. Their input is untrusted: the events come from
 * a log this version may not know every type of. Every field is read defensively; anything
 * unreadable is left out rather than guessed, and a missing number is never a zero.
 *
 * Definitions: docs/measure.md (scorers, validation, benchmarks) and docs/ui.md ("Measure").
 */
import { addTurnCost, emptyCost, type CostSum } from "./cost.js";
import type { NumbersEvent } from "./facts.js";
import { fieldsOf, finiteOf, textOf } from "./payload.js";

// ---------------------------------------------------------------------------
// Scorers: the verdicts in the log
// ---------------------------------------------------------------------------

/** Event types the scorer tallies read. Readers may fetch only these. */
export const SCORE_EVENT_TYPES: readonly string[] = [
  "score.recorded",
  "score.repeated",
  "turn.completed",
];

/** How many of a scorer's most recent verdicts are shown. */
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
  /** How far the judge's model was from the one that did the work; absent when not recorded. */
  independence?: string;
  /** Whether the judge was given the code, and why not; absent when not recorded. */
  code?: { given: boolean; reason?: string };
}

/** What ties a verdict to an agreement record: its rubric and who judged. */
export interface VerdictSource {
  rubricDigest?: string;
  adapter?: string;
  model?: string;
}

/** A verdict with what it was made under. */
interface GivenVerdict {
  verdict: ScoreVerdict;
  source: VerdictSource;
}

/** One run of `ofs score repeat`: which targets were judged a second time, and with what outcome. */
interface RepeatRun {
  run: string;
  /** How many calls make the run whole. */
  of: number;
  source: VerdictSource;
  /** By `<task>/<target>`: whether the label was the same. */
  same: Map<string, boolean>;
}

/** One scorer of one factory, as its log has it. Whether its grades may be shown is not said here. */
export interface ScorerTally {
  slug: string;
  /** The scorer's name as the latest verdict recorded it; the slug until one does. */
  name: string;
  /** Every verdict, in the log's order. */
  given: GivenVerdict[];
  /** The tasks it graded. */
  tasks: Set<string>;
  /** What every call of its judge cost, a second time and an answer refused included. */
  cost: CostSum;
  repeats: RepeatRun[];
}

/** `worker implementer`, `stage review`, or `task` for a whole-task score. */
export function targetLabel(target: unknown): string {
  const t = fieldsOf(target);
  const kind = textOf(t["kind"]) ?? "task";
  const name = textOf(t["name"]);
  return name !== undefined && name !== "" ? `${kind} ${name}` : kind;
}

export function emptyScorerTally(slug: string): ScorerTally {
  return {
    slug,
    name: slug,
    given: [],
    tasks: new Set(),
    cost: emptyCost(),
    repeats: [],
  };
}

/** What a score says of its judge, of the fields it has. */
function judgeFacts(
  p: ReturnType<typeof fieldsOf>,
): Pick<ScoreVerdict, "independence" | "code"> {
  const out: Pick<ScoreVerdict, "independence" | "code"> = {};
  const independence = textOf(p["independence"]);
  if (independence !== undefined) out.independence = independence;
  const code = fieldsOf(p["code"]);
  const given = code["given"];
  if (given !== true && given !== false) return out;
  out.code = { given };
  const reason = textOf(code["reason"]);
  if (reason !== undefined) out.code.reason = reason;
  return out;
}

function sourceOf(event: NumbersEvent, digest: unknown): VerdictSource {
  const source: VerdictSource = {};
  const rubricDigest = textOf(digest);
  if (rubricDigest !== undefined) source.rubricDigest = rubricDigest;
  if (event.adapter !== undefined) source.adapter = event.adapter;
  if (event.model !== undefined) source.model = event.model;
  return source;
}

/** The scorer a judge's conversation is of: `<task>:score:<slug>:…`; undefined for any other. */
export const scorerOfSession = (sessionKey: unknown): string | undefined =>
  /^[^:]+:score:([^:]+):/.exec(textOf(sessionKey) ?? "")?.[1];

function foldRepeat(tally: ScorerTally, event: NumbersEvent): void {
  const p = fieldsOf(event.payload);
  const run = textOf(p["run"]);
  if (run === undefined) return;
  let known = tally.repeats.find((one) => one.run === run);
  if (known === undefined) {
    known = {
      run,
      of: finiteOf(p["of"]) ?? 0,
      source: sourceOf(event, p["rubricDigest"]),
      same: new Map(),
    };
    tally.repeats.push(known);
  }
  const key = `${event.taskId ?? ""}/${textOf(fieldsOf(p["target"])["name"]) ?? "task"}`;
  // Two commands at once may judge one target twice: the first counts.
  if (!known.same.has(key)) known.same.set(key, p["same"] === true);
}

/** Folds one event into the tallies, keyed by scorer slug. Events must come in log order. */
export function foldScore(
  tallies: Map<string, ScorerTally>,
  event: NumbersEvent,
): void {
  if (!SCORE_EVENT_TYPES.includes(event.type)) return;
  const p = fieldsOf(event.payload);
  const slug =
    event.type === "turn.completed"
      ? scorerOfSession(p["sessionKey"])
      : textOf(p["slug"]);
  if (slug === undefined || slug === "") return;
  const tally = tallies.get(slug) ?? emptyScorerTally(slug);
  tallies.set(slug, tally);
  if (event.type === "turn.completed") {
    addTurnCost(tally.cost, p["usage"]);
    return;
  }
  if (event.type === "score.repeated") {
    foldRepeat(tally, event);
    return;
  }
  const taskId = event.taskId ?? "";
  tally.name = textOf(p["scorer"]) ?? tally.name;
  tally.tasks.add(taskId);
  tally.given.push({
    source: sourceOf(event, p["rubricDigest"]),
    verdict: {
      taskId,
      target: targetLabel(p["target"]),
      label: textOf(p["label"]) ?? "",
      passed: p["passed"] === true,
      reason: textOf(p["reason"]) ?? "",
      at: event.time,
      ...judgeFacts(p),
    },
  });
}

/** The tallies of every scorer that recorded a verdict in these events (in log order). */
export function tallyScores(
  events: Iterable<NumbersEvent>,
): Map<string, ScorerTally> {
  const tallies = new Map<string, ScorerTally>();
  for (const event of events) foldScore(tallies, event);
  return tallies;
}

/**
 * The average cost of a judge call: of the calls that reported one, else of those the runtime
 * estimated, which is then said. Null when no call has either.
 */
export function averageCost(
  cost: CostSum,
): { usd: number; estimated: boolean } | null {
  if (cost.usd !== null)
    return { usd: cost.usd / cost.reported, estimated: false };
  if (cost.estimatedUsd !== null)
    return { usd: cost.estimatedUsd / cost.estimated, estimated: true };
  return null;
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

interface CostPassPoint {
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
