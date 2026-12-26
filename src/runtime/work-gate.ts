/**
 * The work pool as a runtime hands it to its executors (`WorkGate`), and the time a task's
 * commands waited in it, which a turn's limits do not count (1194).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ofsHome } from "../exec/home.js";
import type { WorkGate, WorkWait } from "../exec/work.js";
import {
  allEntries,
  hasWorkTables,
  runsAfter,
  waitsOfTask,
} from "./work-db.js";
import { WorkPool, type WorkTiming } from "./work-pool.js";
import type { WorkSettings } from "./work-settings.js";

/** The part of `[from, to]` that lies after `since`. */
const overlap = (from: number, to: number, since: number): number =>
  Math.max(0, to - Math.max(from, since));

/** Milliseconds since `since` that commands of `taskId` waited for units, at most all of them. */
function waitedSince(
  db: DatabaseSync,
  taskId: string,
  since: number,
  now: number,
): number {
  let waited = 0;
  for (const row of allEntries(db))
    if (row.taskId === taskId)
      waited += overlap(row.enqueuedAt, row.grantedAt ?? now, since);
  for (const run of runsAfter(db))
    if (run.taskId === taskId && run.endedAt >= since)
      waited += overlap(run.enqueuedAt, run.grantedAt, since);
  return Math.min(waited, Math.max(0, now - since));
}

/** What `read` finds in `runtime.db`, read-only; `none` when the home has none yet, or it is busy. */
export function readMachineDb<T>(
  env: NodeJS.ProcessEnv,
  none: T,
  read: (db: DatabaseSync) => T,
): T {
  const file = join(ofsHome(env), "runtime.db");
  if (!existsSync(file)) return none;
  try {
    const db = new DatabaseSync(file, { readOnly: true, timeout: 1000 });
    try {
      return read(db);
    } finally {
      db.close();
    }
  } catch {
    return none;
  }
}

/**
 * The pool as a runtime hands it to its executors: nothing is kept open between commands. A
 * command opens the database when it asks for units and closes it when it gives them back, so a
 * runtime that runs no command holds no handle on it.
 */
export function machineWork(
  env: NodeJS.ProcessEnv,
  settings: WorkSettings,
  timing: WorkTiming = {},
): WorkGate {
  return {
    async enter(ask, signal) {
      const pool = WorkPool.open(env, { settings, timing });
      try {
        const held = await pool.enter(ask, { signal });
        return {
          ...held,
          done: (cost) => {
            held.done(cost);
            pool.close();
          },
        };
      } catch (error) {
        pool.close();
        throw error;
      }
    },
    // Busy: the turn's clock is simply not put off this time.
    waitedSince: (taskId, since) =>
      readMachineDb(env, 0, (db) =>
        hasWorkTables(db)
          ? waitedSince(db, taskId, since, (timing.now ?? Date.now)())
          : 0,
      ),
    // Busy: the pool still has them when the next step is over.
    waits: async (taskId) =>
      readMachineDb<readonly WorkWait[]>(env, [], (db) =>
        waitsOfTask(db, taskId),
      ),
  };
}
