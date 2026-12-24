/**
 * The work pool's tables in `$OFS_HOME/runtime.db` and the rows read from them
 * (D-work-pool-2). `work-pool.ts` holds the rule of use; this file only reads and writes rows.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Weight } from "../exec/work.js";
import { URGENT_TABLES } from "./slots.js";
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
  CREATE TABLE IF NOT EXISTS work_best (
    key TEXT PRIMARY KEY, wall_ms INTEGER NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS work_state (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  ${URGENT_TABLES}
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

export function hasWorkTables(db: DatabaseSync): boolean {
  return (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'work_entries'",
      )
      .get() !== undefined
  );
}

export function allEntries(db: DatabaseSync): EntryRow[] {
  return z
    .array(entryRow)
    .parse(db.prepare("SELECT * FROM work_entries ORDER BY seq").all());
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

/**
 * The shortest wall time a successful run of each key had, since it was last forgotten: what a
 * run beside others is compared with. Kept apart from the runs, which are only the newest.
 */
export function bestWalls(db: DatabaseSync): Map<string, number> {
  const rows = z
    .array(z.object({ key: z.coerce.string(), wall_ms: z.coerce.number() }))
    .parse(db.prepare("SELECT key, wall_ms FROM work_best").all());
  return new Map(rows.map((row) => [row.key, row.wall_ms]));
}

/** Notes a successful run's wall time when it is its key's shortest, or the old one has aged out. */
export function noteBest(
  db: DatabaseSync,
  run: { key: string; wallMs: number; endedAt: number },
): void {
  db.prepare(
    `INSERT INTO work_best (key, wall_ms, at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET wall_ms = excluded.wall_ms, at = excluded.at
       WHERE excluded.wall_ms < wall_ms OR at < ?`,
  ).run(run.key, Math.round(run.wallMs), run.endedAt, run.endedAt - KEEP_MS);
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
  db.exec(
    "DELETE FROM work_best WHERE key NOT IN (SELECT DISTINCT key FROM work_runs)",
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
