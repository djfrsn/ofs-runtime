/** The lines of `ofs log` for a start by the queue, the wait for a run slot, and for a runner that took over. */
import type { OfsEvent } from "./events.js";
import { describeQueueEvent } from "./queue-log.js";

/** How long the task waited for a run slot, or which runner took over from which. */
export function describeSlotEvent(e: OfsEvent): string | undefined {
  if (e.type === "runner.handover") {
    const { from, to, died } = e.payload;
    if (died === true)
      return `runner ${from.pid} (version ${from.version}) died, and runner ${to.pid} (version ${to.version}), from which it had taken over, starts steps again`;
    return `runner ${to.pid} (version ${to.version}) took over from runner ${from.pid} (version ${from.version})`;
  }
  if (e.type !== "slot.waited") return describeQueueEvent(e);
  return `waited ${(e.payload.waitedMs / 1000).toFixed(1)}s for a run slot`;
}
