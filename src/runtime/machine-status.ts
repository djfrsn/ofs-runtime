/** What a reader shows of the machine's run slots and its runner, from `runtime.db` opened read-only. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ofsHome } from "../exec/home.js";
import {
  buildOf,
  haltOf,
  type LeavingRunner,
  leavingRunners,
  type Outlived,
  outlivedBy,
} from "./handover.js";
import type { MachineTiming } from "./machine.js";
import {
  processInfo,
  processRowSchema,
  type RuntimeProcessInfo,
  type SlotHolder,
  slotRowsSchema,
} from "./machine-rows.js";
import { HEARTBEAT, presenceAt } from "./presence.js";
import { waitingIn } from "./slots.js";

/** The runner, with its build's version when it wrote one down. */
interface ShownRunner extends RuntimeProcessInfo {
  version?: string;
  /** The runner that took over from it and died, so that this one starts steps again. */
  outlived?: Outlived;
}

/** What `readMachineStatus` reports: live run slots and whether an `ofs start` process is alive. */
export interface MachineStatus {
  /** False when `runtime.db` does not exist yet (nothing has run on this home). */
  present: boolean;
  /** Live slot holders (stale ones left out). */
  slots: SlotHolder[];
  /** The tasks a live process waits for a slot for. */
  waiting: ReturnType<typeof waitingIn>;
  runtimeProcess?: ShownRunner;
  /** The runners that hand over, the oldest first, also those that are silent. */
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
  if (!existsSync(file))
    return { present: false, slots: [], waiting: [], handingOver: [] };
  const staleMs = timing.staleMs ?? HEARTBEAT.staleMs;
  const presenceOf = presenceAt((timing.now ?? Date.now)(), staleMs);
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
          .filter((s) => presenceOf(s.pid, s.heartbeatAt) === "alive")
      : [];
    const handingOver = leavingRunners(db, presenceOf);
    const waiting =
      has("urgent_waiters") && has("waiters")
        ? waitingIn(db, (pid, at) => presenceOf(pid, at) !== "alive")
        : [];
    const out: MachineStatus = { present: true, slots, waiting, handingOver };
    const r = has("processes")
      ? processRowSchema.parse(
          db.prepare("SELECT * FROM processes WHERE name = 'start'").get(),
        )
      : undefined;
    if (r) {
      const shown: ShownRunner = processInfo(
        r,
        presenceOf,
        haltOf(db, r.owner),
      );
      const build = buildOf(db, r.owner);
      if (build !== undefined) shown.version = build.version;
      const outlived = outlivedBy(db, r.owner);
      if (outlived !== undefined) shown.outlived = outlived;
      out.runtimeProcess = shown;
    }
    return out;
  } finally {
    db.close();
  }
}
