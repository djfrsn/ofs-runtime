/** The rows of `runtime.db` that `machine.ts` writes, as it and `machine-status.ts` read them. */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { SlotHolder } from "./machine.js";

/** A row of `slots` (every column NOT NULL), read as a `SlotHolder`. */
const slotRowSchema = z
  .object({
    owner: z.coerce.string(),
    pid: z.coerce.number(),
    factory_id: z.coerce.string(),
    task_id: z.coerce.string(),
    acquired_at: z.coerce.number(),
    heartbeat_at: z.coerce.number(),
  })
  .transform(
    (r): SlotHolder => ({
      owner: r.owner,
      pid: r.pid,
      factoryId: r.factory_id,
      taskId: r.task_id,
      acquiredAt: r.acquired_at,
      heartbeatAt: r.heartbeat_at,
    }),
  );

export const slotRowsSchema = z.array(slotRowSchema);

/** The `start` row of `processes`, when there is one: every column but `holds` is NOT NULL. */
export const processRowSchema = z
  .object({
    owner: z.coerce.string(),
    pid: z.coerce.number(),
    started_at: z.coerce.number(),
    heartbeat_at: z.coerce.number(),
    holds: z.string().nullish(),
  })
  .optional();

/** Whether `processes` was made by a version whose runner told nobody what it holds back. */
export const lacksHolds = (db: DatabaseSync): boolean =>
  db
    .prepare(
      "SELECT 1 FROM pragma_table_info('processes') WHERE name = 'holds'",
    )
    .get() === undefined;
