/**
 * The stored body of an event, read for the numbers the server folds (the indexes of each factory
 * and a task's stage visits). A body is folded when it is a JSON object with a string `time`;
 * anything else is skipped, as a fold could not place it in time. The folds read the envelope's
 * names and the payload, nothing else, so an event of a newer schema folds as far as this version
 * can read it. A name that holds the wrong kind of value (a number where a stage belongs) is read
 * as absent rather than dropping the event.
 */
import { z } from "zod";
import type { VisitEvent } from "../../numbers/index.js";

const name = z.string().optional().catch(undefined);

const eventBody = z.object({
  // A type that is not a string matches none of the types a fold reads.
  type: z.string().catch(""),
  time: z.string(),
  taskId: name,
  stage: name,
  worker: name,
  adapter: name,
  model: name,
  id: name,
  payload: z.unknown().optional(),
});

const NAMES = ["taskId", "stage", "worker", "adapter", "model", "id"] as const;

/** The event in `body`, or undefined when it is not a JSON object with a string `time`. */
export function readEventBody(body: string): VisitEvent | undefined {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return undefined;
  }
  const parsed = eventBody.safeParse(json);
  if (!parsed.success) return undefined;
  const { type, time, payload } = parsed.data;
  const event: VisitEvent = { type, time };
  for (const key of NAMES) {
    const value = parsed.data[key];
    if (value !== undefined) event[key] = value;
  }
  if (payload !== undefined) event.payload = payload;
  return event;
}
