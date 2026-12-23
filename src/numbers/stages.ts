/**
 * Numbers per blueprint stage, for the factory map: how often a task entered each stage, the most
 * recent entries, and how many tasks sit at each stage now.
 *
 * A stage entry is one `stage.started` event. Stage names are global across scopes (the loader
 * refuses a duplicate), so the stage name alone is the key.
 */
import type { NumbersEvent } from "./facts.js";
import { fieldsOf, numberOf } from "./payload.js";

/** Event types `foldStageEntry` reads. Readers may fetch only these. */
export const STAGE_EVENT_TYPES: readonly string[] = ["stage.started"];

/** How many recent entries per stage `foldStageEntry` keeps. */
export const RECENT_ENTRIES = 10;

/** One entry into a stage, as `stage.started` records it. */
interface StageEntry {
  taskId: string;
  /** Which visit of the stage this was (1 the first time). */
  visit: number;
  at: string;
}

export interface StageFacts {
  /** Entries into each stage, over every task of the factory. */
  entries: Record<string, number>;
  /**
   * Tasks that entered each stage: an entry counts once for a task, at its first visit (the
   * executor numbers a task's visits of a stage from 1 on every `stage.started`).
   */
  tasks: Record<string, number>;
  /** The most recent entries into each stage, newest first, at most `RECENT_ENTRIES`. */
  recent: Record<string, StageEntry[]>;
}

export function emptyStageFacts(): StageFacts {
  return { entries: {}, tasks: {}, recent: {} };
}

/**
 * Folds one event into `facts` (mutates and returns it). Anything but `stage.started`, and any
 * event without a stage, is skipped. Events must come in log order.
 */
export function foldStageEntry(
  facts: StageFacts,
  event: NumbersEvent,
  keep = RECENT_ENTRIES,
): StageFacts {
  if (
    event.type !== "stage.started" ||
    event.stage === undefined ||
    event.stage === ""
  )
    return facts;
  const stage = event.stage;
  facts.entries[stage] = (facts.entries[stage] ?? 0) + 1;
  const entry: StageEntry = {
    taskId: event.taskId ?? "",
    visit: numberOf(fieldsOf(event.payload)["visit"]) ?? 1,
    at: event.time,
  };
  if (entry.visit === 1) facts.tasks[stage] = (facts.tasks[stage] ?? 0) + 1;
  const recent = (facts.recent[stage] ??= []);
  recent.unshift(entry);
  if (recent.length > keep) recent.length = keep;
  return facts;
}

/** The stage facts of a log. */
export function stageFacts(
  events: readonly NumbersEvent[],
  keep = RECENT_ENTRIES,
): StageFacts {
  const facts = emptyStageFacts();
  for (const event of events) foldStageEntry(facts, event, keep);
  return facts;
}

/**
 * How many of `tasks` sit at each stage: one count per stage named by a task. A task with no
 * stage yet (nothing started) is not counted anywhere.
 */
export function countByStage(tasks: Iterable<{ stage?: string }>) {
  const out: Record<string, number> = {};
  for (const task of tasks) {
    if (task.stage === undefined || task.stage === "") continue;
    out[task.stage] = (out[task.stage] ?? 0) + 1;
  }
  return out;
}
