/**
 * Who worked in each visit of a task's stages, for `ofs show`: in the terms of `stageVisits` in the
 * control room's answer about a task.
 */
import type { Store } from "../../exec/store.js";
import type { WorkedVisit } from "../../numbers/visits.js";

/** A task's record with who worked in it. */
export interface WithWorkers {
  /**
   * The visits an agent worked in, each with its workers in the order they began. Absent when none
   * did. Set by `ofs show` alone: the control room folds its own, with more of each visit.
   */
  stageVisits?: WorkedVisit[];
}

/**
 * Adds who worked in the task's visits, as its log has it. The module that folds them is loaded only
 * for a task that has had a turn.
 */
export async function noteWorkers(
  task: WithWorkers & { readonly id: string },
  store: Store,
): Promise<void> {
  const events = store.eventsOf(task.id, [
    "stage.started",
    "turn.started",
    "turn.completed",
    "turn.corrected",
  ]);
  if (events.every(({ type }) => type === "stage.started")) return;
  const { workedVisits } = await import("../../numbers/visits.js");
  const worked = workedVisits(events);
  if (worked.length > 0) task.stageVisits = worked;
}

/** One line for each worker of each visit: what it ran on, and how many turns it had. */
export function workerLines({ stageVisits = [] }: WithWorkers): string {
  const lines = stageVisits.flatMap(({ stage, visit, workers }) =>
    workers.map(({ name, again, adapter, model, turns, turnsBegun = 0 }) => {
      const who = again === undefined ? name : `${name} ${again}`;
      const ran = [adapter, model].filter((one) => one !== undefined).join("/");
      const had = Math.max(turns, turnsBegun);
      const count = `${had} turn${had === 1 ? "" : "s"}`;
      const done = had === turns ? "" : `, ${turns} completed`;
      return `    ${stage}, visit ${visit}: ${who}${ran === "" ? "" : ` on ${ran}`}, ${count}${done}\n`;
    }),
  );
  return lines.length === 0 ? "" : `  workers:\n${lines.join("")}`;
}
