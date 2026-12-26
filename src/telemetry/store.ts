/**
 * `$OFS_HOME/telemetry.db`: what the runtime's operations took, of every process of the home
 * (docs/telemetry.md). It is working data, apart from the state stores: losing it changes no task.
 * Everything here may throw; `recorder.ts` is what keeps a failure away from the task.
 */
import { join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { z } from "zod";
import { pidAlive } from "../runtime/presence.js";
import type { SampleBatch } from "./memory.js";
import type { Feature, Operation, RecordedSpan } from "./names.js";

/**
 * Raised when a table changes that is there already. The file of another version is left as it is. A
 * new table raises nothing: it is added to an older file, and an older build does not look at it.
 */
const VERSION = 1;

/** How many days a span is kept when its factory does not say. */
export const KEEP_DAYS = 14;
/** The most the file may hold before the oldest spans go, whatever their age. */
const MAX_BYTES = 256 * 1024 * 1024;
export const DAY_MS = 86_400_000;

/** A process that gave no sign for this long is gone: another program may have its id by now. */
const SILENT_MS = 5 * 60_000;

/** How long a write waits for that of another process: it runs between the steps of tasks. */
const BUSY_MS = 50;

const TABLES = `
  CREATE TABLE spans (
    id TEXT PRIMARY KEY, parent TEXT, task TEXT, factory TEXT, process TEXT NOT NULL,
    name TEXT NOT NULL, feature TEXT NOT NULL, started_at INTEGER NOT NULL, duration_ms INTEGER,
    ended TEXT, waited_ms INTEGER, waited_for TEXT, size_rows INTEGER, size_bytes INTEGER,
    size_files INTEGER, facts TEXT) WITHOUT ROWID;
  CREATE INDEX spans_task ON spans (task, started_at) WHERE task IS NOT NULL;
  CREATE INDEX spans_time ON spans (started_at);
  CREATE INDEX spans_open ON spans (process) WHERE duration_ms IS NULL;
  CREATE TABLE counts (
    minute INTEGER NOT NULL, name TEXT NOT NULL, feature TEXT NOT NULL, bucket INTEGER NOT NULL,
    n INTEGER NOT NULL, ms REAL NOT NULL, PRIMARY KEY (minute, name, feature, bucket)) WITHOUT ROWID;
  CREATE TABLE processes (
    id TEXT PRIMARY KEY, pid INTEGER NOT NULL, seen_at INTEGER NOT NULL,
    dropped INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE keeps (factory TEXT PRIMARY KEY, days INTEGER NOT NULL) WITHOUT ROWID;
  PRAGMA user_version = ${VERSION};
`;

/** The memory of processes: added in place to a file from before it was recorded. */
const MEMORY_TABLES = `
  CREATE TABLE IF NOT EXISTS samplers (
    process TEXT PRIMARY KEY, pid INTEGER NOT NULL, kind TEXT NOT NULL, build TEXT NOT NULL,
    last_at INTEGER NOT NULL, ended_at INTEGER) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS samples (
    at INTEGER NOT NULL, process TEXT NOT NULL, rss INTEGER NOT NULL, heap INTEGER NOT NULL,
    PRIMARY KEY (at, process)) WITHOUT ROWID;
`;

export const telemetryFile = (home: string): string =>
  join(home, "telemetry.db");

/** The process that records. */
export interface RecordingProcess {
  id: string;
  pid: number;
}

/** The totals of one operation in one minute, of the times that fell in one bucket. */
export interface Count {
  /** The start of the minute, in milliseconds since the epoch. */
  minute: number;
  name: Operation;
  feature: Feature;
  bucket: number;
  n: number;
  ms: number;
}

/** What one write brings. */
interface Batch {
  spans: Iterable<RecordedSpan>;
  counts: Iterable<Count>;
  /** Spans dropped since the last write. */
  dropped: number;
  /** The memory of the process, when it is looked at. */
  memory?: SampleBatch | undefined;
}

/** A row of `processes`. */
export const processRow = z.object({
  id: z.string(),
  pid: z.number(),
  seen_at: z.number(),
  dropped: z.number(),
});

/** Whether the process of a row has ended, so that what it left open was cut. */
export const isGone = (row: z.infer<typeof processRow>, now: number): boolean =>
  !pidAlive(row.pid) || row.seen_at < now - SILENT_MS;

const versionRow = z.object({ version: z.number() });

/** The version of the tables; 0 for a file that has none. */
export const versionOf = (db: DatabaseSync): number =>
  versionRow.parse(
    db.prepare("SELECT user_version AS version FROM pragma_user_version").get(),
  ).version;

export const isKnownVersion = (version: number): boolean => version === VERSION;

/** Whether the file has the memory of processes: one that only an older build wrote has not. */
export const hasMemory = (db: DatabaseSync): boolean =>
  db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'samples'").get() !==
  undefined;

function inTransaction(db: DatabaseSync, write: () => void): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    write();
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

/** Opens the file, and makes it when there is none. */
function openFile(home: string): DatabaseSync {
  const db = new DatabaseSync(telemetryFile(home), { timeout: BUSY_MS });
  try {
    // A power cut may take the last writes; the kill of a process takes none.
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    if (versionOf(db) === 0)
      inTransaction(db, () => {
        // Again, now that no other process can make them in between.
        if (versionOf(db) === 0) db.exec(TABLES);
      });
    if (!isKnownVersion(versionOf(db)))
      throw new Error("another version of ofs made it");
    if (!hasMemory(db)) inTransaction(db, () => db.exec(MEMORY_TABLES));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** The store, open for writing. */
export class TelemetryStore {
  private readonly db: DatabaseSync;
  private readonly putSpan: StatementSync;
  private readonly addCount: StatementSync;

  constructor(home: string) {
    this.db = openFile(home);
    this.putSpan = this.db.prepare(
      `INSERT OR REPLACE INTO spans VALUES (${Array(16).fill("?").join(", ")})`,
    );
    this.addCount = this.db.prepare(
      `INSERT INTO counts VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE
         SET n = n + excluded.n, ms = ms + excluded.ms`,
    );
  }

  write(by: RecordingProcess, now: number, batch: Batch): void {
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO processes VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE
             SET seen_at = excluded.seen_at, dropped = dropped + excluded.dropped`,
        )
        .run(by.id, by.pid, now, batch.dropped);
      for (const span of batch.spans) this.put(span);
      for (const { minute, name, feature, bucket, n, ms } of batch.counts)
        this.addCount.run(minute, name, feature, bucket, n, ms);
      if (batch.memory !== undefined) this.putMemory(by, batch.memory);
    });
  }

  private putMemory(by: RecordingProcess, memory: SampleBatch): void {
    const { kind, build, samples, endedAt } = memory;
    const last = samples.at(-1);
    if (last === undefined) return;
    this.db
      .prepare(
        `INSERT INTO samplers VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE
           SET last_at = excluded.last_at, ended_at = excluded.ended_at`,
      )
      .run(by.id, by.pid, kind, build, last.at, endedAt ?? null);
    const put = this.db.prepare(
      // Two looks in one millisecond: the later one counts.
      "INSERT OR REPLACE INTO samples VALUES (?, ?, ?, ?)",
    );
    for (const { at, rss, heap } of samples) put.run(at, by.id, rss, heap);
  }

  private put(span: RecordedSpan): void {
    const { size, facts } = span;
    this.putSpan.run(
      span.id,
      span.parent ?? null,
      span.task ?? null,
      span.factory ?? null,
      span.process,
      span.name,
      span.feature,
      span.startedAt,
      span.durationMs ?? null,
      span.end ?? null,
      span.waitedMs ?? null,
      span.waitedFor ?? null,
      size?.rows ?? null,
      size?.bytes ?? null,
      size?.files ?? null,
      facts === undefined ? null : JSON.stringify(facts),
    );
  }

  /** From now on the spans of the factory are kept this many days. */
  keep(factory: string, days: number): void {
    this.db
      .prepare(
        "INSERT INTO keeps VALUES (?, ?) ON CONFLICT DO UPDATE SET days = excluded.days",
      )
      .run(factory, days);
  }

  /**
   * Closes what processes that are gone left open, and removes what is older than its days and,
   * while the file holds more than `maxBytes`, the oldest.
   */
  tidy(now: number, maxBytes = MAX_BYTES): void {
    inTransaction(this.db, () => {
      this.closeInterrupted(now);
      // Each number of days by itself, so that the index on the time finds the few that go.
      this.db
        .prepare(
          `DELETE FROM spans WHERE started_at < ? AND
             (factory IS NULL OR factory NOT IN (SELECT factory FROM keeps))`,
        )
        .run(now - KEEP_DAYS * DAY_MS);
      this.db
        .prepare(
          `DELETE FROM spans WHERE id IN (SELECT spans.id FROM keeps CROSS JOIN spans
             WHERE spans.started_at < ? - keeps.days * ${DAY_MS} AND spans.factory = keeps.factory)`,
        )
        .run(now);
      this.db
        .prepare("DELETE FROM counts WHERE minute < ?")
        .run(now - KEEP_DAYS * DAY_MS);
      this.removeMemory(now - KEEP_DAYS * DAY_MS - 1);
      while (this.usedBytes() > maxBytes && this.removeOldest());
      this.db
        .prepare(
          `DELETE FROM processes WHERE seen_at < ? AND NOT EXISTS
             (SELECT 1 FROM spans WHERE started_at <= processes.seen_at)`,
        )
        .run(now - DAY_MS);
    });
  }

  private closeInterrupted(now: number): void {
    const open = this.db
      .prepare(
        "SELECT * FROM processes WHERE id IN (SELECT process FROM spans WHERE duration_ms IS NULL)",
      )
      .all();
    const close = this.db.prepare(
      `UPDATE spans SET ended = 'interrupted', duration_ms = max(0, ? - started_at)
         WHERE process = ? AND duration_ms IS NULL`,
    );
    for (const row of z.array(processRow).parse(open))
      if (isGone(row, now)) close.run(row.seen_at, row.id);
  }

  private usedBytes(): number {
    const row = this.db
      .prepare(
        `SELECT (page_count - freelist_count) * page_size AS used
           FROM pragma_page_count, pragma_freelist_count, pragma_page_size`,
      )
      .get();
    return z.object({ used: z.number() }).parse(row).used;
  }

  /** Removes the samples up to `time`, and the processes that have none after it. */
  private removeMemory(time: number): number {
    const removed = this.db
      .prepare("DELETE FROM samples WHERE at <= ?")
      .run(time);
    this.db.prepare("DELETE FROM samplers WHERE last_at <= ?").run(time);
    return Number(removed.changes);
  }

  /** Removes the oldest tenth of the spans and samples together; false when there is none. */
  private removeOldest(): boolean {
    const row = this.db
      .prepare(
        `SELECT max(time) AS cut FROM (
           SELECT started_at AS time FROM spans UNION ALL SELECT at FROM samples ORDER BY time
             LIMIT ((SELECT count(*) FROM spans) + (SELECT count(*) FROM samples)) / 10 + 1)`,
      )
      .get();
    const { cut } = z.object({ cut: z.number().nullable() }).parse(row);
    if (cut === null) return false;
    const { changes } = this.db
      .prepare("DELETE FROM spans WHERE started_at <= ?")
      .run(cut);
    return Number(changes) + this.removeMemory(cut) > 0;
  }

  close(): void {
    this.db.close();
  }
}

/** Tells the store how many days the factory keeps, and removes what is older. */
export function keepDays(home: string, factory: string, days: number): void {
  const store = new TelemetryStore(home);
  try {
    store.keep(factory, days);
    store.tidy(Date.now());
  } finally {
    store.close();
  }
}
