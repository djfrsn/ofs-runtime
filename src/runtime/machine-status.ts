/** What a reader shows of the machine's run slots and its runner, from `runtime.db` opened read-only. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ofsHome } from "../exec/home.js";
import { buildOf, type LeavingRunner, leavingRunners } from "./handover.js";
import {
  type MachineTiming,
  pidAlive,
  type RuntimeProcessInfo,
  type SlotHolder,
} from "./machine.js";
import { processRowSchema, slotRowsSchema } from "./machine-rows.js";

/** What `readMachineStatus` reports: live run slots and whether an `ofs start` process is alive. */
export interface MachineStatus {
  /** False when `runtime.db` does not exist yet (nothing has run on this home). */
  present: boolean;
  /** Live slot holders (stale ones left out). */
  slots: SlotHolder[];
  /** The runner, with its build's version when it wrote one down. */
  runtimeProcess?: RuntimeProcessInfo & { version?: string };
  /** The live runners that hand over, the oldest first. */
  handingOver: LeavingRunner[];
}

/**
 * Reads `runtime.db` read-only (no folder, no table, no pragma, no write): the live run slots and
 * the `ofs start` process. A missing file or table reads as empty.
 */
export function readMachineStatus(
  env: NodeJS.ProcessEnv = process.env,
  timing: MachineTiming = {},
): MachineStatus {
  const file = join(ofsHome(env), "runtime.db");
  if (!existsSync(file)) return { present: false, slots: [], handingOver: [] };
  const staleMs = timing.staleMs ?? 60_000;
  const now = (timing.now ?? Date.now)();
  const stale = (pid: number, heartbeatAt: number) =>
    !pidAlive(pid) || heartbeatAt < now - staleMs;
  const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
  try {
    const has = (name: string) =>
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        )
        .get(name) !== undefined;
    const slots: SlotHolder[] = has("slots")
      ? slotRowsSchema
          .parse(db.prepare("SELECT * FROM slots ORDER BY acquired_at").all())
          .filter((s) => !stale(s.pid, s.heartbeatAt))
      : [];
    const handingOver = leavingRunners(db, stale);
    const out: MachineStatus = { present: true, slots, handingOver };
    const r = has("processes")
      ? processRowSchema.parse(
          db.prepare("SELECT * FROM processes WHERE name = 'start'").get(),
        )
      : undefined;
    if (r) {
      out.runtimeProcess = {
        pid: r.pid,
        startedAt: r.started_at,
        heartbeatAt: r.heartbeat_at,
        alive: !stale(r.pid, r.heartbeat_at),
      };
      const build = buildOf(db, r.owner);
      if (build !== undefined) out.runtimeProcess.version = build.version;
    }
    return out;
  } finally {
    db.close();
  }
}
