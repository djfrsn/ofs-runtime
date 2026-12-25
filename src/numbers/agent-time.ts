/**
 * How long an agent's turn took, read from the log for the numbers. The sum over turns and its
 * words are in `model/agent-time.ts`, which `ofs show` reads too.
 */
import type { TurnTime } from "../model/agent-time.js";
import { finiteOf, type PayloadFields } from "./payload.js";

/** The times in the payload of a `turn.completed`; a value that is no length reads as absent. */
export function turnTimeOf(payload: PayloadFields): TurnTime {
  const time: TurnTime = {};
  for (const key of ["durationMs", "toolMs"] as const) {
    const ms = finiteOf(payload[key]);
    if (ms !== undefined && ms >= 0) time[key] = ms;
  }
  return time;
}
