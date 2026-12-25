/** The line of `ofs log` for the wait for a run slot. */
import type { OfsEvent } from "./events.js";

/** How long the task waited for a run slot. */
export function describeSlotEvent(e: OfsEvent): string | undefined {
  if (e.type !== "slot.waited") return undefined;
  return `waited ${(e.payload.waitedMs / 1000).toFixed(1)}s for a run slot`;
}
