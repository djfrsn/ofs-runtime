/**
 * The tables of `$OFS_HOME/runtime.db` that every process of the home shares: the run slots and who
 * waits for one, the runner's lock and the requests to stop, and the work pool. A new one is a table
 * of its own, so that a `runtime.db` an older version made needs no change.
 */
import { DatabaseSync } from "node:sqlite";

/**
 * What two runners must agree on to run beside each other (`ofs start --take-over`): these tables,
 * how old a heartbeat may be (`HEARTBEAT`, `presence.ts`) and how a task's lease is held (`LEASE`,
 * `src/exec/cancel-watch.ts`). Runners with different numbers are refused beside each other.
 *
 * Raise it with every change of those: `test/runtime/beside-format.test.ts` fails when they change
 * and it does not. That test sees no change of what the code does with a row, such as who may take
 * a slot or a lease: raise it for one by hand.
 */
export const BESIDE_FORMAT = 2;
/** The first `BESIDE_FORMAT` whose runners start queued tasks (docs/queue.md). */
export const QUEUE_SINCE = 2;

/** Who waits for a run slot, and whose slot goes first (`slots.ts`). */
const QUEUE_TABLES = `
  CREATE TABLE IF NOT EXISTS urgent_waiters (
    asker TEXT NOT NULL, factory_id TEXT NOT NULL, task_id TEXT NOT NULL, pid INTEGER NOT NULL,
    share INTEGER, heartbeat_at INTEGER NOT NULL, PRIMARY KEY (asker, factory_id, task_id));
  CREATE TABLE IF NOT EXISTS waiters (
    asker TEXT NOT NULL, factory_id TEXT NOT NULL, task_id TEXT NOT NULL, pid INTEGER NOT NULL,
    share INTEGER, heartbeat_at INTEGER NOT NULL, PRIMARY KEY (asker, factory_id, task_id));
  CREATE TABLE IF NOT EXISTS urgent_slots (owner TEXT PRIMARY KEY, task_id TEXT NOT NULL);
`;

/** The build of each runner, and what a handover and the end of one wrote (`handover.ts`). */
const RUNNER_TABLES = `
  CREATE TABLE IF NOT EXISTS runners (
    owner TEXT PRIMARY KEY, version TEXT NOT NULL, store INTEGER NOT NULL, events INTEGER NOT NULL,
    handed_to TEXT, busy TEXT, noted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS runner_rules (
    owner TEXT PRIMARY KEY, beside INTEGER NOT NULL, outlived TEXT);
`;

/** Everything but the work pool. */
const MACHINE_TABLES = `
  CREATE TABLE IF NOT EXISTS slots (
    owner TEXT PRIMARY KEY, pid INTEGER NOT NULL, factory_id TEXT NOT NULL, task_id TEXT NOT NULL,
    acquired_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS processes (
    name TEXT PRIMARY KEY, owner TEXT NOT NULL, pid INTEGER NOT NULL,
    started_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL, holds TEXT);
  CREATE TABLE IF NOT EXISTS stop_requests (owner TEXT PRIMARY KEY, how TEXT);
  CREATE TABLE IF NOT EXISTS stop_actors (owner TEXT PRIMARY KEY, actor TEXT NOT NULL);
  ${QUEUE_TABLES}
  ${RUNNER_TABLES}
`;

/** Whether `processes` was made by a version whose runner told nobody what it holds back. */
const lacksHolds = (db: DatabaseSync): boolean =>
  db
    .prepare(
      "SELECT 1 FROM pragma_table_info('processes') WHERE name = 'holds'",
    )
    .get() === undefined;

/** How long a write waits for the one of another process before it fails as busy. */
export const LOCK_WAIT_MS = 5000;

/** SQLite's codes for a file that another process is writing. */
export const isBusy = (error: unknown): boolean =>
  error instanceof Error &&
  "errcode" in error &&
  [5, 6].includes(Number(error.errcode) & 0xff);

/** Adds what `machine.ts` uses and the file lacks. */
function addMachineTables(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    ${MACHINE_TABLES}
  `);
  if (!lacksHolds(db)) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    // Again, now that no other process can add it in between.
    if (lacksHolds(db)) db.exec("ALTER TABLE processes ADD COLUMN holds TEXT");
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

/** Opens the file with every table `machine.ts` uses; when it cannot, it leaves nothing open. */
export function openMachineDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file, { timeout: LOCK_WAIT_MS });
  try {
    addMachineTables(db);
  } catch (error) {
    // Windows removes no folder while a file in it is open.
    db.close();
    throw error;
  }
  return db;
}

/** The work pool, which a process may open before any runner did (`work-db.ts`). */
export const WORK_TABLES = `
  CREATE TABLE IF NOT EXISTS work_entries (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, pid INTEGER NOT NULL,
    party TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, key TEXT NOT NULL,
    factory_id TEXT, task_id TEXT, weight INTEGER, granted INTEGER, size INTEGER, others INTEGER,
    enqueued_at INTEGER NOT NULL, granted_at INTEGER, heartbeat_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS work_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, kind TEXT NOT NULL,
    label TEXT NOT NULL, factory_id TEXT, task_id TEXT, units INTEGER NOT NULL,
    size INTEGER NOT NULL, others REAL NOT NULL, enqueued_at INTEGER NOT NULL,
    granted_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, wall_ms INTEGER NOT NULL,
    cpu_ms INTEGER, exit_code INTEGER);
  CREATE INDEX IF NOT EXISTS work_runs_key ON work_runs (key, id);
  CREATE TABLE IF NOT EXISTS work_waits (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, kind TEXT NOT NULL,
    label TEXT NOT NULL, units INTEGER NOT NULL, size INTEGER NOT NULL,
    started_at INTEGER NOT NULL, waited_ms INTEGER NOT NULL, behind TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS work_waits_task ON work_waits (task_id, id);
  CREATE TABLE IF NOT EXISTS work_state (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  ${QUEUE_TABLES}
`;
