/** How far a plugin has been delivered a factory's events, as a row of the extension store and as read. */
import { z } from "zod";

/** The events passed over because they cannot be published, as one column holds them. */
const skippedSchema = z.object({
  count: z.number(),
  last: z.object({
    id: z.string(),
    type: z.string(),
    /** Its number in the factory's log. */
    seq: z.number(),
    reason: z.string(),
    /** When it was skipped. */
    at: z.string(),
  }),
});

const deliveryRow = z.object({
  cursor: z.string().nullable(),
  delivered: z.number(),
  failures: z.number(),
  retry_at: z.number().nullable(),
  paused_at: z.string().nullable(),
  last_error: z.string().nullable(),
  last_at: z.string().nullable(),
  last_ms: z.number().nullable(),
  // Absent in a store from before events were skipped that was only read since.
  skipped: z.string().nullable().default(null),
});

/** How far one plugin has been delivered one factory's events, and how it does for that factory. */
export interface DeliveryState {
  /** The cursor of the last event that was delivered and answered, or skipped. */
  cursor?: string;
  /** Events delivered and answered, in all. */
  delivered: number;
  /** Deliveries and jobs that failed in a row (`ExtensionStore.recovered` says what ends it). */
  failures: number;
  /** Not started again before this time, in milliseconds. */
  retryAt?: number;
  /** Since when it is not started any more; a person resumes it by enabling it again. */
  pausedAt?: string;
  /** Why the newest failed delivery or job failed. */
  lastError?: string;
  /** When the last delivery was answered, and how long the plugin took for it. */
  lastAt?: string;
  lastMs?: number;
  /** How many events were skipped because they cannot be published, and the last of them. */
  skipped?: z.infer<typeof skippedSchema>;
}

/** The fields of a row of `deliveries` that are set, under the names of the state. */
export function deliveryStateOf(given: unknown): DeliveryState {
  const row = deliveryRow.parse(given);
  const state: DeliveryState = {
    delivered: row.delivered,
    failures: row.failures,
  };
  if (row.cursor !== null) state.cursor = row.cursor;
  if (row.retry_at !== null) state.retryAt = row.retry_at;
  if (row.paused_at !== null) state.pausedAt = row.paused_at;
  if (row.last_error !== null) state.lastError = row.last_error;
  if (row.last_at !== null) state.lastAt = row.last_at;
  if (row.last_ms !== null) state.lastMs = row.last_ms;
  if (row.skipped !== null)
    state.skipped = skippedSchema.parse(JSON.parse(row.skipped));
  return state;
}
