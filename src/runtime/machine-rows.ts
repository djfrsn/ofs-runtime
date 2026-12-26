/** The rows of the run slots and of the runners in `runtime.db`, as `machine.ts` and its reader take them. */
import { z } from "zod";
import type { PresenceOf } from "./presence.js";

export interface SlotHolder {
  owner: string;
  pid: number;
  factoryId: string;
  taskId: string;
  acquiredAt: number;
  heartbeatAt: number;
}

/** Why a runner starts no queued task: it was asked to stop, or its build does not know the queue. */
export type Halt = "stopping" | "older";

export interface RuntimeProcessInfo {
  pid: number;
  startedAt: number;
  heartbeatAt: number;
  alive: boolean;
  /** Not alive, but not gone either: its process is there and has not reported for a while. */
  silent: boolean;
  /** What it holds back, as it wrote it (`runner-holds.ts`). */
  holds?: string | undefined;
  /** Absent while it starts queued tasks. */
  halt?: Halt;
}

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

/** A row of `processes` : every column but `holds` is NOT NULL. */
const processRow = z.object({
  owner: z.coerce.string(),
  pid: z.coerce.number(),
  started_at: z.coerce.number(),
  heartbeat_at: z.coerce.number(),
  holds: z.string().nullish(),
});
export const processRowsSchema = z.array(processRow);

/** The `start` row of `processes`, when there is one. */
export const processRowSchema = processRow.optional();

export function processInfo(
  row: z.output<typeof processRow>,
  presenceOf: PresenceOf,
  halt?: Halt,
): RuntimeProcessInfo {
  const at = presenceOf(row.pid, row.heartbeat_at);
  return {
    ...(halt !== undefined && { halt }),
    pid: row.pid,
    startedAt: row.started_at,
    heartbeatAt: row.heartbeat_at,
    alive: at === "alive",
    silent: at === "silent",
    holds: row.holds ?? undefined,
  };
}
