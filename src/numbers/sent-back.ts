/**
 * How often a task was sent back, folded from its events in log order.
 *
 * A task goes back when it enters a stage it has been in before and which it first entered earlier
 * than the stage it left, or when it enters the stage it just left once more. Both are read from
 * `visit.counted`, which the runtime writes at every entry of a stage and at nothing else: a retry,
 * a rejected output, a check repaired in the same visit and another run of a waiting command go on
 * inside the visit and write none, so an entry of the same stage is always a new round of its work.
 * `edge.chosen` is not read, since a delivery that meets a conflict sends the work back without one.
 */
import type { NumbersEvent } from "./facts.js";

/** Event types `foldSendBack` reads. Readers may fetch only these. */
export const SEND_BACK_EVENT_TYPES: readonly string[] = [
  "visit.counted",
  "stage.ended",
];

export interface SendBacks {
  /** How often the task was sent back. */
  count: number;
  /** The stages the task has been in, in the order it first entered them. */
  entered: string[];
  /** The stage the task is in, or the one it left last. */
  at?: string;
}

export const emptySendBacks = (): SendBacks => ({ count: 0, entered: [] });

/** Folds one event into `backs` (mutates it). Events of other types are skipped. */
export function foldSendBack(backs: SendBacks, event: NumbersEvent): void {
  const { type, stage } = event;
  if (stage === undefined) return;
  if (type === "stage.ended") {
    // A stage that holds stages ends after the last of them: the task leaves the outer one, and
    // where it goes next is back or forward from there.
    backs.at = stage;
    return;
  }
  if (type !== "visit.counted") return;
  const to = backs.entered.indexOf(stage);
  if (to === -1) backs.entered.push(stage);
  else if (backs.at !== undefined && to <= backs.entered.indexOf(backs.at))
    backs.count += 1;
  backs.at = stage;
}
