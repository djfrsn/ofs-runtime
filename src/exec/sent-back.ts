/**
 * What "back" is for an edge that follows a gate's answer: the one rule the `kickback` mark of
 * `edge.chosen` and `ofs answer --criteria` share (docs/execution.md, "Edges").
 *
 * Back is a stage the task entered first no later than the stage the edge leaves: the work goes
 * to be done again. A stage the task has been in is not back for that alone: one first entered
 * after the stage the edge leaves is the next step, taken once more (an answer that tries a
 * failed landing again), and counting it as a send-back would call every such retry a round of
 * rework (D-real-data-faults-1).
 */
import type { Store } from "./store.js";

/** Whether `target` is behind `from` in the task's own history, as its log has it. */
export function isBehind(
  store: Store,
  taskId: string,
  from: string,
  target: string,
): boolean {
  if (target === "end") return false;
  if (target === from) return true;
  let leftAt: number | undefined;
  for (const event of store.eventsOf(taskId, ["stage.started"])) {
    // `from` came first: whatever `target` is, the task had not been in it before.
    if (event.stage === from) leftAt ??= event.seq;
    if (event.stage === target) return leftAt === undefined;
  }
  return false;
}
