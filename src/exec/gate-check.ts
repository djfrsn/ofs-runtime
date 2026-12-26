/**
 * A task leaves a gate only when its log holds the answer (decision 254, roadmap E5).
 *
 * The executor reads a gate's answer from its row in the `gates` table, which is a cache of the
 * log. Before it lets a task continue on that row, it compares the row with the log the way
 * `ofs verify` does (`verifyGateAnswer`). When they disagree, the task does not continue: the
 * gate is opened again (`gate.reopened`), the row's answer is cleared, and the task waits there
 * for a person to answer through `ofs answer`. The task stays where it was; `ofs show`, `ofs
 * tasks` and the control room say why (`gateHolds`).
 *
 * This detects a row written by something other than the runtime. It does not stop a process of
 * the same OS user that writes a `gate.answered` event into the log itself.
 */
import { newEvent, type NewEvent, type PayloadMap } from "./events.js";
import type { TaskHold } from "./hold-types.js";
import type { Position } from "./position.js";
import type { GateRecord, Store } from "./store.js";
import { verifyGateAnswer } from "./verify.js";

/** A step that opens the gate again and leaves the task where it is. */
interface ReopenStep {
  step: "gate.reopened";
  status: "waiting_gate";
  position: Position;
  events: NewEvent[];
}

/** Why the gate is held, in one sentence: the gate, what differs, and what a person runs. */
function reopenReason(
  taskId: string,
  gate: GateRecord,
  kinds: readonly string[],
): string {
  return `the row of gate ${gate.gate} (${gate.id}) says answered, but the task's log does not hold that answer (${kinds.join(", ")}; what differed is in this gate.reopened event: ofs log ${taskId}); the task does not continue on it and the gate is open again. Check the task's other rows with: ofs verify ${taskId}; then answer the gate again: ofs answer ${gate.id}`;
}

/**
 * The step that reopens `gate` when its row's answer is not the one the log holds; `undefined`
 * when the row and the log agree and the task may continue. `position` is the task's position,
 * kept as it is.
 */
export function reopenUnverifiedGate(
  store: Store,
  taskId: string,
  gate: GateRecord,
  position: Position,
): ReopenStep | undefined {
  const differences = verifyGateAnswer(store, taskId, gate.id);
  if (differences.length === 0) return undefined;
  const kinds = [...new Set(differences.map((d) => d.kind))];
  const payload: PayloadMap["gate.reopened"] = {
    gateId: gate.id,
    gate: gate.gate,
    differences: kinds,
    found: differences.map((d) => d.message),
    reason: reopenReason(taskId, gate, kinds),
  };
  return {
    step: "gate.reopened",
    status: "waiting_gate",
    position,
    events: [newEvent("gate.reopened", payload, { stage: gate.stage })],
  };
}

/**
 * The gates of the task that the executor opened again and that nobody has answered since, read
 * from the log.
 */
export function gateHolds(store: Store, taskId: string): TaskHold[] {
  const open = new Map<string, TaskHold>();
  for (const event of store.eventsOf(taskId, [
    "gate.reopened",
    "gate.answered",
  ])) {
    if (event.type === "gate.answered") {
      open.delete(event.payload.gateId);
      continue;
    }
    open.set(event.payload.gateId, {
      kind: "gate-reopened",
      gateId: event.payload.gateId,
      message: event.payload.reason,
      since: event.time,
    });
  }
  return [...open.values()];
}
