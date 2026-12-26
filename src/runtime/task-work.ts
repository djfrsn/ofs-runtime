/**
 * What the machine (`$OFS_HOME/runtime.db`) says of a task that a runner has at this moment, for
 * the report of its times (`src/exec/times.ts`): since when the runner has it, its waits for the
 * work pool that its log does not have yet, and its check in the pool. A check says nothing in the
 * log before it ends, so this is what tells one that runs from one that waits for its place.
 *
 * Read-only, and nothing here is needed: what cannot be read is left out.
 */
import type { LiveWork } from "../exec/times-fold.js";
import { pidAlive, type SlotHolder } from "./machine.js";
import { readMachineStatus } from "./machine-status.js";
import {
  allEntries,
  hasWorkTables,
  waitsOfTask,
  type EntryRow,
} from "./work-db.js";
import { readMachineDb } from "./work-gate.js";

/** An entry whose process stopped its heartbeat for this long is no longer in the pool. */
const STALE_MS = 60_000;

type Waits = LiveWork["waits"][number];

function waitOf(entry: EntryRow): Waits[] {
  const { enqueuedAt: start, grantedAt: end } = entry;
  if (end === undefined) return [{ start }];
  // The wait of an `ofs exec` that has its place is kept already (`work_waits`).
  return entry.kind === "exec" ? [] : [{ start, end }];
}

/** The live run slots; none when the machine's record cannot be read now. */
function slotsNow(env: NodeJS.ProcessEnv, now: number): SlotHolder[] {
  try {
    return readMachineStatus(env, { now: () => now }).slots;
  } catch {
    return [];
  }
}

export function liveWork(
  home: string,
  { factoryId, taskId }: { factoryId: string; taskId: string },
  now: number,
): LiveWork {
  const env = { OFS_HOME: home };
  const oldest = now - STALE_MS;
  const pool = readMachineDb<Omit<LiveWork, "since">>(
    env,
    { waits: [] },
    (db) => {
      const entries = hasWorkTables(db)
        ? allEntries(db).filter(
            (row) =>
              row.taskId === taskId &&
              pidAlive(row.pid) &&
              row.heartbeatAt >= oldest,
          )
        : [];
      const kept = waitsOfTask(db, taskId).map(({ startedAt, waitedMs }) => ({
        start: startedAt,
        end: startedAt + waitedMs,
      }));
      const waits = [...kept, ...entries.flatMap(waitOf)];
      const check = entries.findLast((row) => row.kind === "check");
      if (check === undefined) return { waits };
      const { grantedAt } = check;
      return {
        waits,
        check: grantedAt === undefined ? {} : { since: grantedAt },
      };
    },
  );
  // When the runner that has the task took its slot.
  const slot = slotsNow(env, now).findLast(
    (one) => one.factoryId === factoryId && one.taskId === taskId,
  );
  return slot === undefined ? pool : { ...pool, since: slot.acquiredAt };
}
