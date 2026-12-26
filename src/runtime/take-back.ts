/**
 * A runner that handed over is the runner again when the one that took over died (docs/execution.md,
 * "A runner that takes over"): what `runtime.db` says of it, and the change of the lock.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  buildOf,
  forgetGone,
  handedOver,
  LEAVING,
  leavingRunners,
  type Outlived,
  slotsOf,
  stopOf,
} from "./handover.js";
import { pidAlive, presenceAt } from "./presence.js";

/** The row of the runner that has the lock. */
interface LockRow {
  owner: string;
  pid: number;
  heartbeatAt: number;
}

/**
 * What a runner that handed over finds of the one that has the lock now:
 *
 * - `no`: it lives, or gave the lock back, or somebody asked one of the two to stop;
 * - `silent`: it has not reported for a while, and a process with its id is there;
 * - `dying`: its process is gone, but its last heartbeat is not old yet;
 * - `gone`: its process is gone and its heartbeat is old.
 */
type Found =
  | { kind: "no" }
  | (LockRow & { kind: "dying" })
  | (LockRow & { kind: "silent" })
  | (LockRow & { kind: "gone" });

/** What came of a look: `again` when the lock was taken back. */
export type TakenBack =
  | Exclude<Found, { kind: "gone" }>
  | (Outlived & { kind: "again" });

/** What a look goes by. */
interface Clock {
  now: number;
  /** A heartbeat older than this is old. */
  staleMs: number;
  /**
   * The runner whose process is known to be gone, whatever has its process id by now: it was not
   * there at an earlier look, or another program has the id (`startedAfter`).
   */
  replaced: string | undefined;
}

const lockRow = z
  .object({ owner: z.string(), pid: z.number(), heartbeat_at: z.number() })
  .optional();

/** Whether `owner` may start steps again: it handed over, and nobody asked for a stop. */
function mayReturn(db: DatabaseSync, owner: string, holder: string): boolean {
  const handed = handedOver(db, owner);
  return (
    handed !== undefined &&
    handed.asked !== true &&
    holder !== owner &&
    stopOf(db, owner) === "after-steps" &&
    (stopOf(db, holder) ?? null) === null
  );
}

export function lookBack(
  db: DatabaseSync,
  owner: string,
  { now, staleMs, replaced }: Clock,
): Found {
  const row = lockRow.parse(
    db
      .prepare(
        "SELECT owner, pid, heartbeat_at FROM processes WHERE name = 'start'",
      )
      .get(),
  );
  if (row === undefined || !mayReturn(db, owner, row.owner))
    return { kind: "no" };
  const at = { owner: row.owner, pid: row.pid, heartbeatAt: row.heartbeat_at };
  const old = at.heartbeatAt < now - staleMs;
  const there = pidAlive(at.pid) && replaced !== at.owner;
  if (there) return old ? { kind: "silent", ...at } : { kind: "no" };
  return { kind: old ? "gone" : "dying", ...at };
}

/** Gives the lock back to `owner` when `lookBack` says that the other is gone. Inside a transaction. */
export function takeBack(
  db: DatabaseSync,
  owner: string,
  clock: Clock,
): TakenBack {
  const found = lookBack(db, owner, clock);
  if (found.kind !== "gone") return found;
  const outlived: Outlived = {
    pid: found.pid,
    version: buildOf(db, found.owner)?.version ?? "",
    steps: slotsOf(db, found.pid),
    at: clock.now,
  };
  db.prepare("DELETE FROM processes WHERE name = 'start'").run();
  db.prepare(
    "UPDATE processes SET name = 'start', heartbeat_at = ?, holds = NULL WHERE owner = ? AND name LIKE ?",
  ).run(clock.now, owner, `${LEAVING}%`);
  db.prepare("UPDATE stop_requests SET how = NULL WHERE owner = ?").run(owner);
  db.prepare("DELETE FROM stop_actors WHERE owner = ?").run(owner);
  db.prepare(
    "UPDATE runners SET handed_to = NULL, busy = NULL, noted = 0 WHERE owner = ?",
  ).run(owner);
  db.prepare("UPDATE runner_rules SET outlived = ? WHERE owner = ?").run(
    JSON.stringify(outlived),
    owner,
  );
  const presenceOf = presenceAt(clock.now, clock.staleMs);
  forgetGone(db, [{ owner }, ...leavingRunners(db, presenceOf)]);
  return { kind: "again", ...outlived };
}
