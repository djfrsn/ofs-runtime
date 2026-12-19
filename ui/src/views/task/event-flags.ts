/**
 * What makes an event stand out on the rail: something went wrong (a denied permission, a failed
 * check, a rejected answer or output, failed evidence), a kickback, or a gate opened. Each is also
 * said in the event's own words; the rail's colour only repeats it.
 */
import { z } from "zod";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import { lenient, text, yes } from "./payload.ts";

export type EventFlag = "bad" | "kickback" | "gate";

const facts = lenient(
  z.object({ decision: text, passed: yes, status: text, kickback: yes }),
);

const REJECTED = new Set(["output.rejected", "edge.rejected", "gate.rejected"]);

export function eventFlag(event: EventView): EventFlag | null {
  const type = event.type;
  if (REJECTED.has(type)) return "bad";
  if (type === "gate.opened") return "gate";
  const p = facts.parse(event.payload);
  if (type === "permission.decided" && p.decision === "denied") return "bad";
  if ((type === "check.ran" || type === "bench.check.ran") && !p.passed) {
    return "bad";
  }
  if (type === "proof.evidence.collected" && p.status === "failed")
    return "bad";
  if (type === "edge.chosen" && p.kickback) return "kickback";
  return null;
}
