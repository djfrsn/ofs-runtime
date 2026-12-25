/**
 * The text log's lines for the events that hold a task until a person acts (`hold-types.ts`).
 * Part of `log.ts`, kept apart so that file stays small.
 */
import { answererText } from "./answerer.js";
import type { OfsEvent } from "./events.js";

const short = (digest: string): string => digest.slice(0, 12);

/**
 * A gate opened again by the executor; the digest of the factory a task runs under; criteria a
 * worker proposed, which wait for a person at their gate unless the stage needs no approval.
 */
export function describeHoldEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "gate.reopened":
      return `gate ${e.payload.gate} opened again: ${e.payload.reason}${e.payload.found.map((f) => `; found: ${f}`).join("")}`;
    case "factory.digest_recorded":
      return `factory digest ${short(e.payload.digest)} recorded late (the task was created before digests were recorded)`;
    case "factory.changed":
      return `factory changed (${short(e.payload.from)} -> ${short(e.payload.to)}); the task waited for a person to accept it`;
    case "factory.continued":
      return `factory changed (${short(e.payload.from)} -> ${short(e.payload.to)}); only closing work was left, so the task went on under the files it started with`;
    case "factory.accepted":
      return `factory ${short(e.payload.digest)} accepted by ${answererText(e.payload.by, e.payload.delegate)} via ${e.payload.channel}${e.payload.from === undefined ? "" : ` (was ${short(e.payload.from)})`}`;
    case "criteria.proposed": {
      const { criteria, gate, problem } = e.payload;
      const then = gate === undefined ? "in force" : `waiting at gate ${gate}`;
      return criteria.length === 0
        ? `no criteria proposed: ${problem ?? "no valid list"}`
        : `criteria proposed: ${criteria.map((c) => c.id).join(", ")} (${then})`;
    }
    default:
      return undefined;
  }
}
