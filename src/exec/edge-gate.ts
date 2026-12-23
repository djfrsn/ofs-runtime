/**
 * The answers an edge condition on a gate reads (`x-ofs.when: { gate }`, docs/execution.md).
 *
 * The value is taken from the task's event log and from nothing else: the `gate.answered` event
 * is the authoritative record of a person's answer (decision 254), so neither the gate's row in
 * the `gates` table nor any file an agent can write can change which edge is taken. The log also
 * says which visit an answer belongs to: an answer counts only while the stage it was given in is
 * the one that is running, so a gate that did not open in this visit gives no value, exactly as
 * an output a stage did not write gives none.
 *
 * Here too is what "back" is for an edge that follows a gate's answer (`isBehind`,
 * `declaredRework`): the one rule the `kickback` mark of `edge.chosen` and
 * `ofs answer --criteria` share.
 */
import { isObject } from "../load/json.js";
import type { Stage } from "../model/types.js";
import type { EventType, OfsEvent } from "./events.js";

/** The event types `lastGateChoices` reads; `store.eventsOf` is given this list. */
export const GATE_CHOICE_EVENTS = [
  "stage.started",
  "gate.opened",
  "gate.answered",
] as const satisfies readonly EventType[];

/** The choice of the last answer to each gate, by stage and then by gate name. */
export type GateChoices = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Where a gate that opened belongs: the stage whose gate it is, and the gate's name. */
interface OpenedGate {
  stage: string;
  gate: string;
}

/**
 * The choice of the last answer to each gate of each stage, counting only the answers given
 * since that stage last started. An answer without a choice (a gate that takes free text) holds
 * no value and is not recorded.
 */
export function lastGateChoices(events: readonly OfsEvent[]): GateChoices {
  const opened = new Map<string, OpenedGate>();
  const choices = new Map<string, Map<string, string>>();
  for (const event of events) {
    if (event.type === "stage.started") {
      // A new visit of the stage: its gates have not been answered in it yet.
      if (event.stage !== undefined) choices.delete(event.stage);
    } else if (event.type === "gate.opened") {
      if (event.stage !== undefined)
        opened.set(event.payload.gateId, {
          stage: event.stage,
          gate: event.payload.gate,
        });
    } else if (event.type === "gate.answered") {
      const where = opened.get(event.payload.gateId);
      const choice = event.payload.choice;
      if (where === undefined || choice === undefined) continue;
      const stage = choices.get(where.stage) ?? new Map<string, string>();
      stage.set(where.gate, choice);
      choices.set(where.stage, stage);
    }
  }
  return choices;
}

/**
 * Whether the gate's stage declares `choice` as an answer that sends the task back to work
 * (`x-ofs.rework` on the gate, docs/execution.md), wherever its edge leads.
 */
export function declaredRework(
  stage: Stage,
  gate: string,
  choice: string | undefined,
): boolean {
  const x = stage.gates.find((g) => g.name === gate)?.ext["x-ofs"];
  const rework = isObject(x) ? x["rework"] : undefined;
  return Array.isArray(rework) && rework.includes(choice ?? null);
}

/** A stage's start, as `isBehind` reads it; `store.eventsOf(task, STAGE_START_EVENTS)` fits. */
export const STAGE_START_EVENTS = [
  "stage.started",
] as const satisfies readonly EventType[];

/**
 * Whether `target` is behind `from` in the task's own history: a stage the task entered first no
 * later than `from`, so that an edge to it sends the work back to be done again. A stage the task
 * has been in is not behind for that alone: one first entered after `from` is the next step,
 * taken once more (an answer that tries a failed landing again), and counting it as a send-back
 * would call every such retry a round of rework (D-real-data-faults-1). `started` is the task's
 * `stage.started` events in log order, which every stage writes on every entry, a command stage
 * and a scope included.
 */
export function isBehind(
  started: readonly { stage?: string }[],
  from: string,
  target: string,
): boolean {
  if (target === "end") return false;
  if (target === from) return true;
  for (const event of started) {
    // `from` came first: whatever `target` is, the task had not been in it before.
    if (event.stage === from) return false;
    if (event.stage === target) return true;
  }
  return false;
}
