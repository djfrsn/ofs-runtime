/**
 * The text log's lines for the events that hold a task until a person acts (`hold-types.ts`).
 * Part of `log.ts`, kept apart so that file stays small.
 */
import type { OfsEvent } from "./events.js";

const short = (digest: string): string => digest.slice(0, 12);

/** A gate opened again by the executor; the digest of the factory a task runs under. */
export function describeHoldEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "gate.reopened":
      return `gate ${e.payload.gate} opened again: ${e.payload.reason}${e.payload.found.map((f) => `; found: ${f}`).join("")}`;
    case "factory.digest_recorded":
      return `factory digest ${short(e.payload.digest)} recorded late (the task was created before digests were recorded)`;
    case "factory.changed":
      return `factory changed (${short(e.payload.from)} -> ${short(e.payload.to)}); the task waits for a person to accept it`;
    case "factory.accepted":
      return `factory ${short(e.payload.digest)} accepted by ${e.payload.by} via ${e.payload.channel}${e.payload.from === undefined ? "" : ` (was ${short(e.payload.from)})`}`;
    default:
      return undefined;
  }
}
