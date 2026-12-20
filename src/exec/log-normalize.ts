/**
 * Events with everything that differs between runs replaced by a stable placeholder, so a test
 * can compare a whole log. Kept apart from `log.ts`, which renders the log for a person and is at
 * its size limit.
 */
import { z } from "zod";
import type { JsonObject } from "../model/types.js";
import type { OfsEvent } from "./events.js";

/** An event read back from its JSON text: the fields `normalizeEvents` rewrites. */
interface EventJson {
  type: string;
  payload: JsonObject;
  factoryId?: string;
}

const StoredEventFields = z.looseObject({
  type: z.string(),
  payload: z.record(z.string(), z.unknown()),
  factoryId: z.string().optional(),
});

/** Whether parsed JSON is an event (its payload values are JSON, as `JSON.parse` gave them). */
function isEventJson(value: unknown): value is EventJson {
  return StoredEventFields.safeParse(value).success;
}

/**
 * Replaces everything that differs between runs (ids, times, sequence numbers, durations, task
 * and gate ids anywhere in the event) with stable placeholders. For tests that compare logs.
 */
export function normalizeEvents(events: readonly OfsEvent[]): unknown[] {
  const replacements = new Map<string, string>();
  let tasks = 0;
  let gates = 0;
  let sessions = 0;
  for (const e of events) {
    if (!replacements.has(e.taskId)) replacements.set(e.taskId, `T${++tasks}`);
    if (e.type === "gate.opened" && !replacements.has(e.payload.gateId))
      replacements.set(e.payload.gateId, `G${++gates}`);
    if (
      (e.type === "session.started" || e.type === "session.resumed") &&
      e.payload.sessionId &&
      !replacements.has(e.payload.sessionId)
    ) {
      replacements.set(e.payload.sessionId, `S${++sessions}`);
    }
  }
  return events.map((e, i) => {
    const { id: _id, time: _time, seq: _seq, ...rest } = e;
    let json = JSON.stringify({ n: i + 1, ...rest });
    for (const [from, to] of replacements) json = json.split(from).join(to);
    const out: unknown = JSON.parse(json);
    if (!isEventJson(out)) return out;
    delete out.factoryId;
    if (out.type === "check.ran") out.payload["durationMs"] = 0;
    // A wait for a slot is time a loaded machine decides: a comparison holds no such number.
    if (out.type === "slot.taken") out.payload["waitedMs"] = 0;
    if (out.type === "runner.started" || out.type === "runner.stopped")
      out.payload["runner"] = "R";
    if (out.type === "runner.started" && out.payload["takeover"])
      out.payload["takeover"] = { previousRunner: "R" };
    return out;
  });
}
