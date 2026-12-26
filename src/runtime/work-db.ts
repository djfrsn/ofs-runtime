/**
 * The work pool's tables in `$OFS_HOME/runtime.db` and the rows read from them
 * (1191). `work-pool.ts` holds the rule of use; this file only reads and writes rows.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Weight, WorkWait } from "../exec/work.js";
import { QUEUE_TABLES } from "./slots.js";
import type { Passed } from "./work-backfill.js";
import type { PoolRow } from "./work-core.js";
import { KEEP_KEYS, KEEP_MS, KEEP_RUNS } from "./work-history.js";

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

const nullable = <T extends z.ZodType>(type: T) =>
  type.nullable().transform((v) => v ?? undefined);

const weightOf = (kept: number | undefined): Weight => kept ?? "all";

/** A row of `work_entries`. `weight` NULL is the whole pool. */
const entryRow = z
  .object({
    seq: z.coerce.number(),
    id: z.coerce.string(),
    pid: z.coerce.number(),
    party: z.coerce.string(),
    kind: z.coerce.string(),
    label: z.coerce.string(),
    key: z.coerce.string(),
    factory_id: nullable(z.coerce.string()),
    task_id: nullable(z.coerce.string()),
    weight: nullable(z.coerce.number()),
    granted: nullable(z.coerce.number()),
    size: nullable(z.coerce.number()),
    others: nullable(z.coerce.number()),
    enqueued_at: z.coerce.number(),
    granted_at: nullable(z.coerce.number()),
    heartbeat_at: z.coerce.number(),
  })
  .transform((r) => ({
    seq: r.seq,
    id: r.id,
    pid: r.pid,
    party: r.party,
    kind: r.kind,
    label: r.label,
    key: r.key,
    factoryId: r.factory_id,
    taskId: r.task_id,
    weight: weightOf(r.weight),
    granted: r.granted,
    // The pool's size and the units the others held, when it was granted.
    size: r.size,
    others: r.others,
    grantedAt: r.granted_at,
    enqueuedAt: r.enqueued_at,
    heartbeatAt: r.heartbeat_at,
  }));

export type EntryRow = z.infer<typeof entryRow>;

const runRow = z
  .object({
    id: z.coerce.number(),
    key: z.coerce.string(),
    kind: z.coerce.string(),
    label: z.coerce.string(),
    factory_id: nullable(z.coerce.string()),
    task_id: nullable(z.coerce.string()),
    units: z.coerce.number(),
    size: z.coerce.number(),
    others: z.coerce.number(),
    enqueued_at: z.coerce.number(),
    granted_at: z.coerce.number(),
    ended_at: z.coerce.number(),
    wall_ms: z.coerce.number(),
    cpu_ms: nullable(z.coerce.number()),
    exit_code: nullable(z.coerce.number()),
  })
  .transform((r) => ({
    id: r.id,
    key: r.key,
    kind: r.kind,
    label: r.label,
    factoryId: r.factory_id,
    taskId: r.task_id,
    units: r.units,
    size: r.size,
    others: r.others,
    enqueuedAt: r.enqueued_at,
    grantedAt: r.granted_at,
    endedAt: r.ended_at,
    wallMs: r.wall_ms,
    cpuMs: r.cpu_ms,
    exitCode: r.exit_code,
  }));

export type RunRow = z.infer<typeof runRow>;

const valueRow = z.object({ value: z.string() }).optional();

function hasTable(db: DatabaseSync, name: string): boolean {
  return (
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name) !== undefined
  );
}

export const hasWorkTables = (db: DatabaseSync): boolean =>
  hasTable(db, "work_entries");

export function allEntries(db: DatabaseSync): EntryRow[] {
  return z
    .array(entryRow)
    .parse(db.prepare("SELECT * FROM work_entries ORDER BY seq").all());
}

/** How long the kept runs of every command that is in the pool now took, by its key. */
function wallsInPool(db: DatabaseSync): Map<string, number[]> {
  const rows = z
    .array(z.object({ key: z.coerce.string(), wall_ms: z.coerce.number() }))
    .parse(
      db
        .prepare(
          "SELECT key, wall_ms FROM work_runs WHERE key IN (SELECT key FROM work_entries)",
        )
        .all(),
    );
  const walls = new Map<string, number[]>();
  for (const { key, wall_ms } of rows) {
    const known = walls.get(key);
    if (known === undefined) walls.set(key, [wall_ms]);
    else known.push(wall_ms);
  }
  return walls;
}

/**
 * The rows as one look reads them. How long earlier runs took decides something only while a
 * waiter is past the pass limit, so it is read only then.
 */
export function rowsToLookAt(
  db: DatabaseSync,
  at: { now: number; passMs: number },
): PoolRow[] {
  const rows = allEntries(db);
  const aged = rows.some(
    (row) => row.granted === undefined && at.now - row.enqueuedAt >= at.passMs,
  );
  const walls = aged ? wallsInPool(db) : undefined;
  return rows.map((row) => ({
    id: row.id,
    seq: row.seq,
    party: row.party,
    weight: row.weight,
    granted: row.granted,
    enqueuedAt: row.enqueuedAt,
    grantedAt: row.grantedAt,
    walls: walls?.get(row.key),
    pid: row.pid,
    heartbeatAt: row.heartbeatAt,
  }));
}

export function deleteEntry(db: DatabaseSync, id: string): void {
  db.prepare("DELETE FROM work_entries WHERE id = ?").run(id);
}

/** The runs of one key, newest first. */
export function runsOfKey(db: DatabaseSync, key: string): RunRow[] {
  return z
    .array(runRow)
    .parse(
      db
        .prepare("SELECT * FROM work_runs WHERE key = ? ORDER BY id DESC")
        .all(key),
    );
}

/** Every kept run, oldest first; with `after`, only those with a higher id. */
export function runsAfter(db: DatabaseSync, after = 0): RunRow[] {
  return z
    .array(runRow)
    .parse(
      db.prepare("SELECT * FROM work_runs WHERE id > ? ORDER BY id").all(after),
    );
}

export function insertRun(db: DatabaseSync, run: Omit<RunRow, "id">): void {
  db.prepare(
    `INSERT INTO work_runs (key, kind, label, factory_id, task_id, units, size, others,
       enqueued_at, granted_at, ended_at, wall_ms, cpu_ms, exit_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    run.key,
    run.kind,
    run.label,
    run.factoryId ?? null,
    run.taskId ?? null,
    run.units,
    run.size,
    run.others,
    run.enqueuedAt,
    run.grantedAt,
    run.endedAt,
    Math.round(run.wallMs),
    run.cpuMs === undefined ? null : Math.round(run.cpuMs),
    run.exitCode ?? null,
  );
}

/** Keeps the history inside its bounds: the age, the runs of `key`, and the number of keys. */
export function pruneRuns(db: DatabaseSync, key: string, now: number): void {
  db.prepare("DELETE FROM work_runs WHERE ended_at < ?").run(now - KEEP_MS);
  db.prepare(
    `DELETE FROM work_runs WHERE key = ? AND id NOT IN
       (SELECT id FROM work_runs WHERE key = ? ORDER BY id DESC LIMIT ?)`,
  ).run(key, key, KEEP_RUNS);
  db.prepare(
    `DELETE FROM work_runs WHERE key IN
       (SELECT key FROM work_runs GROUP BY key ORDER BY MAX(id) DESC LIMIT -1 OFFSET ?)`,
  ).run(KEEP_KEYS);
}

/**
 * Keeps a wait for the task it was in, until its runner writes it into the task's log. A row is
 * working data: it is removed at the age a run is.
 */
export function insertWait(
  db: DatabaseSync,
  taskId: string,
  wait: WorkWait,
): void {
  const { startedAt } = wait;
  db.prepare("DELETE FROM work_waits WHERE started_at < ?").run(
    startedAt - KEEP_MS,
  );
  db.prepare(
    `INSERT INTO work_waits (task_id, kind, label, units, size, started_at, waited_ms, behind)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    taskId,
    wait.kind,
    wait.label,
    wait.units,
    wait.size,
    startedAt,
    wait.waitedMs,
    JSON.stringify(wait.behind),
  );
}

const waitRow = z
  .object({
    kind: z.enum(["check", "command", "exec"]),
    label: z.string(),
    units: z.coerce.number(),
    size: z.coerce.number(),
    started_at: z.coerce.number(),
    waited_ms: z.coerce.number(),
    behind: z.string(),
  })
  .transform(
    (r): WorkWait => ({
      kind: r.kind,
      label: r.label,
      units: r.units,
      size: r.size,
      startedAt: r.started_at,
      waitedMs: r.waited_ms,
      behind: holders.parse(JSON.parse(r.behind)),
    }),
  );

const holders = z.array(
  z
    .object({
      label: z.string(),
      units: z.number(),
      taskId: z.string().optional(),
    })
    .transform(({ label, units, taskId }) =>
      taskId === undefined ? { label, units } : { label, units, taskId },
    ),
);

/** The kept waits of a task, oldest first; none in a home of a version that kept none. */
export function waitsOfTask(db: DatabaseSync, taskId: string): WorkWait[] {
  if (!hasTable(db, "work_waits")) return [];
  return z
    .array(waitRow)
    .parse(
      db
        .prepare("SELECT * FROM work_waits WHERE task_id = ? ORDER BY id")
        .all(taskId),
    );
}

/** A kept value read through its schema; undefined when none is kept or it does not fit. */
export function readState<T>(
  db: DatabaseSync,
  name: string,
  schema: z.ZodType<T>,
): T | undefined {
  const row = valueRow.parse(
    db.prepare("SELECT value FROM work_state WHERE name = ?").get(name),
  );
  if (row === undefined) return undefined;
  try {
    const kept = schema.safeParse(JSON.parse(row.value));
    return kept.success ? kept.data : undefined;
  } catch {
    return undefined;
  }
}

/** The tasks that were granted units, the one granted longest ago first (`turnTaken`). */
export function readTurns(db: DatabaseSync): string[] {
  return readState(db, "turns", z.array(z.string())) ?? [];
}

/** Why a command that holds units went before a waiter past the pass limit. */
const wentBefore = z.object({
  label: z.string(),
  taskId: z.string().optional(),
  longestMs: z.number(),
  startsInMs: z.number(),
});

const wentBeforeById = z.record(z.string(), wentBefore);

/** The commands that were let through, by the id of their row. A row that is gone may be named. */
export function readWentBefore(
  db: DatabaseSync,
): z.infer<typeof wentBeforeById> {
  return readState(db, "went-before", wentBeforeById) ?? {};
}

/**
 * Keeps why the command of row `id` was let through, for `ofs pool`. What is kept of rows that
 * are gone is dropped here, so the value is no longer than the pool. Inside a transaction.
 */
export function noteWentBefore(
  db: DatabaseSync,
  id: string,
  why: Passed,
): void {
  const rows = new Map(allEntries(db).map((row) => [row.id, row]));
  const waiter = rows.get(why.id);
  if (waiter === undefined) return;
  const kept = Object.entries(readWentBefore(db)).filter(([other]) =>
    rows.has(other),
  );
  const { longestMs, startsInMs } = why;
  const { label, taskId } = waiter;
  writeState(db, "went-before", {
    ...Object.fromEntries(kept),
    [id]: { label, taskId, longestMs, startsInMs },
  });
}

export function writeState(
  db: DatabaseSync,
  name: string,
  value: unknown,
): void {
  db.prepare("REPLACE INTO work_state (name, value) VALUES (?, ?)").run(
    name,
    JSON.stringify(value),
  );
}
