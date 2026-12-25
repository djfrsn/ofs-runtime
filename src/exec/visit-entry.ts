/**
 * Whether a stage may be entered once more, and what the log says of the entry (docs/execution.md,
 * "Visits"): `x-ofs.maxVisits`, the rounds the target caused, which it does not count, and the one
 * more round that an `again` or a retry allows. It decides from the task's log alone; the executor
 * writes the events and opens the gate.
 */
import type { Stage } from "../model/types.js";
import type { OfsEvent, PayloadMap } from "./events.js";
import type { BlueprintIndex } from "./graph.js";
import {
  countedEntries,
  inTargetRound,
  maxTargetRounds,
  TARGET_ROUND_EVENTS,
  targetRounds,
} from "./target-round.js";
import {
  atVisitLimit,
  extraRound,
  ROUND_EVENTS,
  type RoundBy,
} from "./visit-limit.js";
import type { PendingLimitEdge } from "./visit-limit-types.js";

/** The event types this module reads; `store.eventsOf` is given this list. */
export const ENTRY_EVENTS = [
  ...new Set([...TARGET_ROUND_EVENTS, ...ROUND_EVENTS]),
];

/** A stage the task is about to enter. */
export interface EntryAsk {
  graph: BlueprintIndex;
  stage: Stage;
  /** How often the task has entered it. */
  visits: number;
  /** `x-ofs.maxVisits` of the stage. */
  maxVisits: number;
  /** The task's events of `ENTRY_EVENTS`; asked for only when the answer needs them. */
  events: () => readonly OfsEvent[];
}

/** `towardLimit` as the events hold it: only when the limit counts fewer entries than there are. */
function toward(visit: number, counted: number): { towardLimit?: number } {
  return counted === visit ? {} : { towardLimit: counted };
}

/** What is known of a way into a stage before the task takes it. */
export interface WayIn {
  /** The task goes there only because its target moved. */
  moved: boolean;
  /** The stage an edge leaves; absent for the return of a delivery. */
  edgeFrom?: string;
}

/** What `planEntry` decides. */
export interface EntryPlan {
  /** The way starts a round the target caused: `maxVisits` does not count it. */
  startsRound: boolean;
  /** The gate opens before the way is taken, with these facts of the limit. */
  held?: Pick<
    PendingLimitEdge,
    "visit" | "towardLimit" | "maxVisits" | "maxTargetRounds"
  >;
}

/**
 * Whether a way into a stage starts a round the target caused, and whether the stage's gate
 * (`x-ofs.atVisitLimit`) holds it. Past the bound of those rounds the gate opens; a stage without
 * the gate has the entry counted like any other, so it never fails sooner than its `maxVisits`.
 */
export function planEntry(ask: EntryAsk, way: WayIn): EntryPlan {
  const { graph, stage, visits, maxVisits } = ask;
  const visit = visits + 1;
  const { gate } = atVisitLimit(stage);
  if (way.moved) {
    const events = ask.events();
    const max = maxTargetRounds(stage);
    if (targetRounds(events, stage.name) < max) return { startsRound: true };
    const counted = toward(visit, countedEntries(events, stage.name, visits));
    const held = { visit, maxVisits, maxTargetRounds: max, ...counted };
    if (gate) return { startsRound: true, held };
  }
  if (!gate || visit <= maxVisits) return { startsRound: false };
  const events = ask.events();
  const counted = countedEntries(events, stage.name, visits) + 1;
  const edge = way.edgeFrom === undefined ? undefined : { from: way.edgeFrom };
  const free =
    counted <= maxVisits ||
    (edge !== undefined && inTargetRound(events, stage.name, edge)) ||
    extraRound(events, stage.name, graph) !== undefined;
  return free
    ? { startsRound: false }
    : {
        startsRound: false,
        held: { visit, maxVisits, ...toward(visit, counted) },
      };
}

/** An entry as `visit.counted` records it, or the `visit.limit` that refuses it. */
export type Entry =
  | { counted: PayloadMap["visit.counted"] }
  | { refused: PayloadMap["visit.limit"] };

/** What allows an entry whatever the limit says. */
export interface Allowed {
  /** `again` at the `visit-limit` gate. */
  again: boolean;
  /** A retry of a task that failed on its way into the stage, or `iterate` at the gate `run-to`. */
  force: boolean;
}

/** Marks an entry past the limit with what let it past. */
function allowedBy(
  counted: PayloadMap["visit.counted"],
  by: RoundBy | undefined,
): Entry {
  if (by === "again") counted.atLimitGate = true;
  if (by === "retry") counted.afterRetry = true;
  return { counted };
}

/** The entry of a stage, now that the way into it is in the log. */
export function enterStage(ask: EntryAsk, allowed: Allowed): Entry {
  const { graph, stage, visits, maxVisits } = ask;
  const events = ask.events();
  const visit = visits + 1;
  const free = inTargetRound(events, stage.name);
  const counted = countedEntries(events, stage.name, visits) + (free ? 0 : 1);
  const limit = { visit, maxVisits, ...toward(visit, counted) };
  const entry: PayloadMap["visit.counted"] = { ...limit };
  if (free) entry.targetMoved = true;
  if (allowed.again) return allowedBy(entry, "again");
  if (free || counted <= maxVisits) return { counted: entry };
  const by = extraRound(events, stage.name, graph);
  return by !== undefined || allowed.force
    ? allowedBy(entry, by)
    : { refused: limit };
}
