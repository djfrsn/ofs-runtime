/** Reads `$OFS_HOME/telemetry.db`, opened read-only: a reader makes no file and changes none. */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  isFeature,
  isOperation,
  type RecordedSpan,
  SPAN_ENDS,
  WAIT_CAUSES,
} from "./names.js";
import {
  isGone,
  isKnownVersion,
  processRow,
  telemetryFile,
  versionOf,
} from "./store.js";

const orAbsent = <T extends z.ZodType>(of: T) =>
  of.nullable().transform((value) => value ?? undefined);

export const spanRow = z
  .object({
    id: z.string(),
    parent: orAbsent(z.string()),
    task: orAbsent(z.string()),
    factory: orAbsent(z.string()),
    process: z.string(),
    name: z.string().refine(isOperation),
    feature: z.string().refine(isFeature),
    started_at: z.number(),
    duration_ms: orAbsent(z.number()),
    ended: orAbsent(z.enum(SPAN_ENDS)),
    waited_ms: orAbsent(z.number()),
    waited_for: orAbsent(z.enum(WAIT_CAUSES)),
    size_rows: orAbsent(z.number()),
    size_bytes: orAbsent(z.number()),
    size_files: orAbsent(z.number()),
    facts: orAbsent(z.string()),
  })
  .transform((row): RecordedSpan => {
    const size = {
      rows: row.size_rows,
      bytes: row.size_bytes,
      files: row.size_files,
    };
    return {
      id: row.id,
      parent: row.parent,
      task: row.task,
      factory: row.factory,
      process: row.process,
      name: row.name,
      feature: row.feature,
      startedAt: row.started_at,
      durationMs: row.duration_ms,
      end: row.ended,
      waitedMs: row.waited_ms,
      waitedFor: row.waited_for,
      size: Object.values(size).every((n) => n === undefined)
        ? undefined
        : size,
      facts: row.facts === undefined ? undefined : factsIn(row.facts),
    };
  });

const factsRow = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean()]),
);

const factsIn = (text: string) => factsRow.parse(JSON.parse(text));

/** What was recorded of a task. */
export interface RecordedTask {
  /** In the order they began. */
  spans: RecordedSpan[];
  /** How many operations the processes that ran the task had no room for, of all their work. */
  dropped: number;
  /** The file is there and cannot be read. */
  unreadable?: true;
}

/** What `read` finds in the file; `none` when there is no file. Throws when it cannot be read. */
export function reading<T>(
  home: string,
  none: T,
  read: (db: DatabaseSync) => T,
): T {
  const file = telemetryFile(home);
  if (!existsSync(file)) return none;
  const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
  try {
    const version = versionOf(db);
    if (version === 0) return none;
    if (!isKnownVersion(version)) throw new Error("another version made it");
    return read(db);
  } finally {
    db.close();
  }
}

/**
 * What was recorded of the task. An operation that a process which is gone left open is given as
 * interrupted, at the last sign of that process, also when nobody has written that down yet.
 */
export function recordedOf(
  home: string,
  { factory, task }: { factory: string; task: string },
  now: number,
): RecordedTask {
  const nothing: RecordedTask = { spans: [], dropped: 0 };
  try {
    return reading(home, nothing, (db) => {
      const spans = z.array(spanRow).parse(
        db
          .prepare(
            // The ids of one process count up in base 36: a longer one is a later one.
            "SELECT * FROM spans WHERE task = ? AND factory = ? ORDER BY started_at, length(id), id",
          )
          .all(task, factory),
      );
      const ids = new Set(spans.map((span) => span.process));
      const processes = z
        .array(processRow)
        .parse(db.prepare("SELECT * FROM processes").all())
        .filter((row) => ids.has(row.id));
      const gone = new Map(
        processes
          .filter((row) => isGone(row, now))
          .map((row) => [row.id, row.seen_at]),
      );
      for (const span of spans) {
        const last = gone.get(span.process);
        if (span.durationMs !== undefined || last === undefined) continue;
        span.durationMs = Math.max(0, last - span.startedAt);
        span.end = "interrupted";
      }
      return {
        spans,
        dropped: processes.reduce((sum, row) => sum + row.dropped, 0),
      };
    });
  } catch {
    return { ...nothing, unreadable: true };
  }
}

const daysRow = z.object({ older: z.number(), told: z.number() });

/**
 * Why the store has to be told how many days the factory keeps: something is from before `time`,
 * which the number of today may remove, or it was never told. Undefined when it has not to be, or
 * that cannot be read.
 */
export function asksForDays(
  home: string,
  factory: string,
  time: number,
): "older" | "never-told" | undefined {
  try {
    return reading(home, undefined, (db) => {
      const row = db
        .prepare(
          `SELECT started_at < ?2 AS older, ?1 IN (SELECT factory FROM keeps) AS told
             FROM spans WHERE factory = ?1 ORDER BY started_at LIMIT 1`,
        )
        .get(factory, time);
      if (row === undefined) return undefined;
      const { older, told } = daysRow.parse(row);
      if (older === 1) return "older";
      return told === 1 ? undefined : "never-told";
    });
  } catch {
    return undefined;
  }
}
