/** The lines of `ofs log` for the wait for a run slot, and for a runner that took over. */
import type { OfsEvent } from "./events.js";

/** How long the task waited for a run slot, or which runner took over from which. */
export function describeSlotEvent(e: OfsEvent): string | undefined {
  if (e.type === "runner.handover") {
    const { from, to } = e.payload;
    return `runner ${to.pid} (version ${to.version}) took over from runner ${from.pid} (version ${from.version})`;
  }
  if (e.type !== "slot.waited") return undefined;
  return `waited ${(e.payload.waitedMs / 1000).toFixed(1)}s for a run slot`;
}
