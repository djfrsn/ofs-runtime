/**
 * What a turn cost, in the words every reader of the log uses: **reported** (the adapter said
 * so), **estimated** (the runtime worked it out from the turn's tokens and a price,
 * `src/harness/prices.ts`) or **not reported** (neither, which is never read as zero).
 *
 * One vocabulary for `ofs log`, `ofs show` and the MCP record, so the same turn is never
 * "$0.01" in one place and "not reported" in another. An estimate always carries the `~` and the
 * word *estimated*: it can never be read as a figure an adapter reported.
 *
 * And, in the same vocabulary, the **reasoning effort** a turn ran at (below): what the agent
 * reported for the turn's session, on the envelope of the events the turn writes when it returns
 * (`reasoning`, beside the `model` the adapter reported), read when the session was opened or
 * loaded (`reportedReasoning` in `src/harness/session-setup.ts`). An event without one — an
 * agent that offers no such option or reports no value, or a log written before the runtime
 * recorded it — reads "not reported": nothing is guessed (decision 405). It is never the
 * level a task asked for (`ofs run --effort`), which is on `task.created` (`effort.ts`). Both
 * live here, beside each other, because every reader of a turn's cost reads its effort too, and
 * the read path of `ofs tasks` is kept to few modules (`docs/quality.md`).
 */
import type {
  LimitWindow,
  OpenedSession,
  TurnKind,
  TurnResult,
} from "../model/types.js";
import { TurnPlaces } from "../model/place.js";
import {
  newEvent,
  type EventContext,
  type EventOf,
  type NewEvent,
  type OfsEvent,
  type Usage,
} from "./events.js";

/** A cost in USD, as the readers print it: four decimals, which per-turn costs need. */
function usdText(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

/** What one turn's cost is, in words. A turn with no usage at all reported none either. */
export function turnCostText(usage: Usage | undefined): string {
  if (usage?.costUsd !== undefined) return usdText(usage.costUsd);
  if (usage?.estimatedCostUsd !== undefined)
    return `~${usdText(usage.estimatedCostUsd)} estimated`;
  return "cost not reported";
}

/** What a turn cost, at the end of its line in `ofs log`; empty for any other event. */
function turnCostSuffix(event: OfsEvent): string {
  return event.type === "turn.completed"
    ? ` · ${turnCostText(event.payload.usage)}`
    : "";
}

/**
 * What a set of agent turns cost. The reported sum and the estimated sum are kept apart: adding
 * them would make one number out of two kinds of figure (decision 362).
 */
export interface TurnCostTotals {
  /** Agent turns counted. */
  turns: number;
  /** Sum of the cost the adapters reported, in USD; absent when none reported one. */
  reportedUsd?: number;
  /** Sum of the cost the runtime estimated, in USD; absent when none was estimated. */
  estimatedUsd?: number;
  /** Turns that reported a cost. */
  reported: number;
  /** Turns with an estimated cost. */
  estimated: number;
  /** Turns with neither: not reported. */
  notReported: number;
}

const round = (usd: number) => Math.round(usd * 1e6) / 1e6;

/** Totals over the `usage` of each agent turn, in the order they were run. */
export function sumTurnCosts(
  usages: readonly (Usage | undefined)[],
): TurnCostTotals {
  const totals: TurnCostTotals = {
    turns: usages.length,
    reported: 0,
    estimated: 0,
    notReported: 0,
  };
  let reportedUsd = 0;
  let estimatedUsd = 0;
  for (const usage of usages) {
    if (usage?.costUsd !== undefined) {
      reportedUsd += usage.costUsd;
      totals.reported += 1;
    } else if (usage?.estimatedCostUsd !== undefined) {
      estimatedUsd += usage.estimatedCostUsd;
      totals.estimated += 1;
    } else {
      totals.notReported += 1;
    }
  }
  if (totals.reported > 0) totals.reportedUsd = round(reportedUsd);
  if (totals.estimated > 0) totals.estimatedUsd = round(estimatedUsd);
  return totals;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The totals in one sentence: what was reported, what was estimated and how many turns reported
 * neither. A set of turns that reported nothing at all is "not reported", never "$0.0000".
 */
export function costTotalsText(totals: TurnCostTotals): string {
  const parts: string[] = [];
  if (totals.reportedUsd !== undefined)
    parts.push(`${usdText(totals.reportedUsd)} reported`);
  if (totals.estimatedUsd !== undefined)
    parts.push(
      `~${usdText(totals.estimatedUsd)} estimated over ${plural(totals.estimated, "turn")}`,
    );
  if (parts.length === 0)
    return `not reported (${plural(totals.turns, "turn")})`;
  if (totals.notReported > 0)
    parts.push(`${plural(totals.notReported, "turn")} reported no cost`);
  return parts.join("; ");
}

// ---------------------------------------------------------------------------
// The reasoning effort a turn ran at, as its agent reported it.
// ---------------------------------------------------------------------------

/** The reasoning level of a turn and who decided it, as the envelope carries it. */
type Reasoning = NonNullable<TurnResult["reasoning"]>;

/**
 * The context of the events a turn writes when it returns: what the agent reported for the
 * turn — the model and the reasoning level — over what the runtime knew before it.
 */
export function reportedContext(
  context: EventContext,
  result: Pick<TurnResult, "model" | "reasoning">,
): EventContext {
  const ctx: EventContext = { ...context };
  if (result.model !== undefined) ctx.model = result.model;
  if (result.reasoning !== undefined) ctx.reasoning = result.reasoning;
  return ctx;
}

/** `session.configured` for a session the driver opened or loaded for a turn (decision 405). */
export function sessionConfigured(
  turn: { kind: TurnKind; sessionKey: string },
  opened: OpenedSession,
  configured = true,
): NewEvent {
  const { sessionId, action } = opened;
  const payload: EventOf<"session.configured">["payload"] = {
    kind: turn.kind,
    sessionKey: turn.sessionKey,
    sessionId,
    action,
  };
  if (!configured) payload.configured = false;
  return newEvent("session.configured", payload);
}

/**
 * `medium (default)`, `high (selected)`, or `not reported`. The level is the agent's own word,
 * so it is put on one line for the text forms: a line break or a control character in it would
 * split the record of one turn. The structured `reasoning` keeps it as the agent reported it.
 */
function reportedEffortText(reasoning: Reasoning | undefined): string {
  if (reasoning === undefined) return "not reported";
  const level = reasoning.level.replace(/[\s\p{Cc}]+/gu, " ").trim();
  return `${level} (${reasoning.source})`;
}

/**
 * What a turn that returned, or a session that was configured, ran on, for its line in
 * `ofs log`: ` · claude-code/opus, effort medium (default)`. The adapter and model are left out
 * when the envelope names no adapter; the effort is always said. Empty for any other event.
 */
function turnRanOn(event: OfsEvent): string {
  if (event.type !== "turn.completed" && event.type !== "session.configured")
    return "";
  const on = event.adapter ? `${event.adapter}/${event.model ?? "?"}, ` : "";
  return ` · ${on}effort ${reportedEffortText(event.reasoning)}`;
}

/** The line of `session.configured` in `ofs log`, before what the agent reported for it. */
export function describeSessionConfigured(e: OfsEvent): string | undefined {
  if (e.type !== "session.configured") return undefined;
  const key = e.payload.sessionKey.replace(`${e.taskId}:`, "");
  if (e.payload.action === "reuse")
    return `session ${key} kept, its level changed`;
  const how = e.payload.action === "load" ? "loaded" : "opened";
  const done =
    e.payload.configured === false
      ? ", configuring it failed"
      : " and configured";
  return `session ${key} ${how}${done}`;
}

/**
 * The end of a returned turn's line in `ofs log`: what it ran on, then what it cost. Both are
 * left out of the deterministic trace (decisions 363 and 406); so is what a configured
 * session ran on, and when a message arrived during its turn.
 */
export function turnLineSuffix(event: OfsEvent): string {
  if (event.type === "message.delivered") {
    const { duringTurnAt } = event.payload;
    return duringTurnAt === undefined ? "" : `, at ${duringTurnAt}`;
  }
  return `${turnRanOn(event)}${turnCostSuffix(event)}`;
}

/** One agent turn of a task and the effort it ran at, as `ofs show --json` lists it. */
export interface TurnEffort {
  /** The id of the turn's `turn.completed`. */
  event: string;
  /** Its number in the task's log, as `ofs log` prints it (`#42`). */
  seq: number;
  kind: string;
  /** The stage of a stage turn; absent for an edge, gate or judge turn outside one. */
  stage?: string;
  /** The stage visit the turn belongs to; absent for a turn outside one. */
  visit?: number;
  /** The gate a gate turn decided. */
  gate?: string;
  /**
   * The turn's conversation key without the task's prefix (`implementer`, or a judge's
   * `score:change-quality:task:j-1a2b`): one per judgement, so it tells two judgements apart.
   */
  session: string;
  attempt: number;
  adapter?: string;
  /** The model the turn ran on: what its last correction says (`turn.corrected`), else its event. */
  model?: string;
  /** The model the turn's own event names, when a correction names another. */
  recordedModel?: string;
  /** The place it ran at, from its `turn.started` (`src/model/place.ts`). */
  place: string;
  /** What the agent reported; absent: not reported. */
  reasoning?: Reasoning;
  /** `medium (default)`, `high (selected)` or `not reported`. */
  effort: string;
  /** The windows of the agent's usage limit as it last reported them; absent: not reported. */
  limits?: LimitWindow[];
}

function turnEffort(
  e: EventOf<"turn.completed">,
  corrected: string | undefined,
  place: string,
): TurnEffort {
  const out: TurnEffort = {
    event: e.id,
    seq: e.seq,
    kind: e.payload.kind,
    session: e.payload.sessionKey.replace(`${e.taskId}:`, ""),
    attempt: e.payload.attempt,
    place,
    effort: reportedEffortText(e.reasoning),
  };
  if (e.stage !== undefined) out.stage = e.stage;
  if (e.payload.visit !== undefined) out.visit = e.payload.visit;
  if (e.payload.gate !== undefined) out.gate = e.payload.gate;
  if (e.adapter !== undefined) out.adapter = e.adapter;
  const model = corrected ?? e.model;
  if (model !== undefined) out.model = model;
  if (e.model !== undefined && e.model !== model) out.recordedModel = e.model;
  if (e.reasoning !== undefined) out.reasoning = e.reasoning;
  if (e.payload.limits !== undefined) out.limits = e.payload.limits;
  return out;
}

/**
 * Which turn it was: `stage implement, visit 2`, `gate ship at stage review, visit 1`,
 * `edge at stage build, visit 1`, `judge score:change-quality:task:j-1a2b`. The gate's name,
 * the visit and a judgement's own conversation tell apart two turns that share a kind and an
 * attempt.
 */
function turnWhat(t: TurnEffort): string {
  const where = t.stage === undefined ? "" : `stage ${t.stage}`;
  const visit = t.visit === undefined ? "" : `, visit ${t.visit}`;
  if (t.kind === "stage") return `${where || "stage ?"}${visit}`;
  if (t.kind === "judge") return `judge ${t.session}`;
  const what = t.kind === "gate" ? `gate ${t.gate ?? "?"}` : t.kind;
  return where === "" ? what : `${what} at ${where}${visit}`;
}

/**
 * One turn and its effort on one line, as `ofs show` lists each turn and the MCP task record
 * carries it: `#42 stage implement, visit 1, attempt 2: claude-code/opus, effort high (selected)`.
 * The number is the turn's `turn.completed` in the log (`ofs log` prints it), so two turns that
 * read alike otherwise (an edge has no visit, and its attempts start at 1 again) stay apart.
 */
export function turnEffortLine(t: TurnEffort): string {
  const recorded =
    t.recordedModel === undefined ? "" : ` (recorded as ${t.recordedModel})`;
  const on =
    t.adapter === undefined
      ? ""
      : `${t.adapter}/${t.model ?? "?"}${recorded}, `;
  return `#${t.seq} ${turnWhat(t)}, attempt ${t.attempt}: ${on}effort ${t.effort}`;
}

/**
 * Every completed agent turn of a task with the effort it ran at, in log order. The model of a
 * turn that `events` hold a correction of is the corrected one, and its place is the one its
 * `turn.started` names.
 */
export function turnEfforts(events: readonly OfsEvent[]): TurnEffort[] {
  const corrected = new Map<string, string>();
  for (const e of events)
    if (e.type === "turn.corrected")
      corrected.set(e.payload.turn, e.payload.model);
  const places = new TurnPlaces();
  return events.flatMap((e) => {
    if (e.type === "turn.started") places.start(e.payload);
    return e.type === "turn.completed"
      ? [turnEffort(e, corrected.get(e.id), places.of(e.payload))]
      : [];
  });
}

/**
 * The efforts of a task's turns in one line, most turns first (ties by name):
 * `medium (default) on 12 turns, not reported on 2 turns`. Empty for a task with no turn yet.
 */
export function turnEffortsText(turns: readonly TurnEffort[]): string {
  const counts = new Map<string, number>();
  for (const t of turns) counts.set(t.effort, (counts.get(t.effort) ?? 0) + 1);
  return [...counts]
    .toSorted(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([effort, n]) => `${effort} on ${plural(n, "turn")}`)
    .join(", ");
}
