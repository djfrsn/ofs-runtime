/**
 * The extension store: what plugins handed the host for one factory, and how far each has been
 * delivered the factory's events (docs/plugins.md, "The extension store"). It is
 * `$OFS_HOME/factories/<factory id>/extension.db`, beside the task log and apart from it: nothing
 * here is read to run a task, and removing the file loses no task.
 *
 * A delivery's records and its cursor are committed together, so a record is never kept for a
 * delivery the plugin will be given again without the cursor saying so, and the other way round.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import type { UnpublishableEvent } from "../published/read.js";
import type { PluginRecord } from "./protocol.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS deliveries (
  plugin TEXT PRIMARY KEY,
  cursor TEXT,
  delivered INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER,
  paused_at TEXT,
  last_error TEXT,
  last_at TEXT,
  last_ms INTEGER,
  skipped TEXT
);
CREATE TABLE IF NOT EXISTS records (
  plugin TEXT NOT NULL,
  record TEXT NOT NULL,
  id TEXT NOT NULL,
  task TEXT NOT NULL,
  time TEXT NOT NULL,
  body TEXT NOT NULL,
  stored_at TEXT NOT NULL,
  PRIMARY KEY (plugin, record, id)
);
CREATE INDEX IF NOT EXISTS records_by_task ON records (task, time);
`;

/** The events passed over because they cannot be published, as one column holds them. */
const skippedSchema = z.object({
  count: z.number(),
  last: z.object({
    id: z.string(),
    type: z.string(),
    /** Its number in the factory's log. */
    seq: z.number(),
    reason: z.string(),
    /** When it was skipped. */
    at: z.string(),
  }),
});

const deliveryRow = z.object({
  cursor: z.string().nullable(),
  delivered: z.number(),
  failures: z.number(),
  retry_at: z.number().nullable(),
  paused_at: z.string().nullable(),
  last_error: z.string().nullable(),
  last_at: z.string().nullable(),
  last_ms: z.number().nullable(),
  // Absent in a store from before events were skipped that was only read since.
  skipped: z.string().nullable().default(null),
});

/** How far one plugin has been delivered one factory's events, and how that went. */
export interface DeliveryState {
  /** The cursor of the last event that was delivered and answered, or skipped. */
  cursor?: string;
  /** Events delivered and answered, in all. */
  delivered: number;
  /** Deliveries that failed since the last one that worked. */
  failures: number;
  /** Not tried again before this time, in milliseconds. */
  retryAt?: number;
  /** Since when nothing is delivered to it; a person resumes it by enabling it again. */
  pausedAt?: string;
  /** Why the newest failed delivery failed. */
  lastError?: string;
  /** When the last delivery was answered, and how long the plugin took for it. */
  lastAt?: string;
  lastMs?: number;
  /** How many events were skipped because they cannot be published, and the last of them. */
  skipped?: z.infer<typeof skippedSchema>;
}

const recordRow = z.object({
  plugin: z.string(),
  body: z.string(),
  stored_at: z.string(),
});

const countRow = z.object({ plugin: z.string(), records: z.number() });

const summaryRow = z.object({
  plugin: z.string(),
  task: z.string(),
  id: z.string(),
  summary: z.string(),
});

/** A record as kept: what the plugin supplied, the plugin, and when the host stored it. */
export interface StoredRecord {
  readonly plugin: string;
  readonly storedAt: string;
  readonly record: PluginRecord;
}

export interface RecordFilter {
  /** The records about one task; `""` for those of no task: the views of a factory and its pages. */
  readonly task?: string;
  readonly plugin?: string;
  /** One kind of record. */
  readonly record?: PluginRecord["record"];
  /** At most this many, the newest by their own time; they come oldest first as ever. */
  readonly newest?: number;
}

/**
 * What a record is kept under, with its plugin and its kind, and the task it is about. A view is
 * kept once for each task it is of, and once when it is of none.
 */
function placeOf(record: PluginRecord) {
  if (record.record === "observation")
    return { id: record.id, task: record.task };
  const { view, task } = record;
  return task === undefined
    ? { id: view.id, task: "" }
    : { id: `${view.id} ${task}`, task };
}

/** How a failed delivery is followed up. */
export interface RetryRule {
  /** The wait after the first failure; it doubles with each further one. */
  readonly backoffMs: number;
  /** This many failures in a row pause the plugin. */
  readonly failures: number;
}

/** How deliveries are bounded and followed up. */
export interface DeliveryRule extends RetryRule {
  /** The most events of one `events.deliver`. */
  readonly batch: number;
  /** How long the plugin may take to answer one. */
  readonly answerMs: number;
}

export const DELIVERY_RULE: DeliveryRule = {
  batch: 50,
  answerMs: 10_000,
  backoffMs: 1000,
  failures: 5,
};

/** The file of a factory's store. */
export const extensionStoreFile = (factoryId: string, env: NodeJS.ProcessEnv) =>
  join(ofsHome(env), "factories", factoryId, "extension.db");
const fileOf = extensionStoreFile;

/** Fields of a row that are set, under the names of the state. */
function stateOf(row: z.infer<typeof deliveryRow>): DeliveryState {
  const state: DeliveryState = {
    delivered: row.delivered,
    failures: row.failures,
  };
  if (row.cursor !== null) state.cursor = row.cursor;
  if (row.retry_at !== null) state.retryAt = row.retry_at;
  if (row.paused_at !== null) state.pausedAt = row.paused_at;
  if (row.last_error !== null) state.lastError = row.last_error;
  if (row.last_at !== null) state.lastAt = row.last_at;
  if (row.last_ms !== null) state.lastMs = row.last_ms;
  if (row.skipped !== null)
    state.skipped = skippedSchema.parse(JSON.parse(row.skipped));
  return state;
}

export class ExtensionStore {
  private readonly db: DatabaseSync;

  private constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Opens the store of a factory that has a folder under `$OFS_HOME`, and makes it when it is new. */
  static open(factoryId: string, env: NodeJS.ProcessEnv): ExtensionStore {
    const db = new DatabaseSync(fileOf(factoryId, env), { timeout: 5000 });
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    const store = new ExtensionStore(db);
    store.atOnce(() => {
      db.exec(SCHEMA);
      const column = db
        .prepare(
          "SELECT 1 FROM pragma_table_info('deliveries') WHERE name = 'skipped'",
        )
        .get();
      // A store from before events were skipped.
      if (column === undefined)
        db.exec("ALTER TABLE deliveries ADD COLUMN skipped TEXT");
    });
    return store;
  }

  /**
   * The store of a factory when it has one, opened to read: nothing is made or changed. A file
   * that a stopped runner left without its tables counts as no store.
   */
  static reading(
    factoryId: string,
    env: NodeJS.ProcessEnv,
  ): ExtensionStore | undefined {
    const file = fileOf(factoryId, env);
    if (!existsSync(file)) return undefined;
    const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
    try {
      const tables = db
        .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'")
        .get();
      if (tables?.["n"] === 2) return new ExtensionStore(db);
    } catch (error) {
      // A file that is no database stays open until it is closed: nobody could remove it.
      db.close();
      throw error;
    }
    db.close();
    return undefined;
  }

  close(): void {
    this.db.close();
  }

  delivery(plugin: string): DeliveryState {
    const row = this.db
      .prepare("SELECT * FROM deliveries WHERE plugin = ?")
      .get(plugin);
    return row === undefined
      ? { delivered: 0, failures: 0 }
      : stateOf(deliveryRow.parse(row));
  }

  /** Does `work` whole or not at all. */
  private atOnce(work: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      work();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Counts events that were passed over, in the step that moves the cursor past them. One that was
   * counted before is not counted again: the numbers of the log only grow.
   */
  private countSkipped(
    plugin: string,
    skipped: readonly UnpublishableEvent[],
    at: string,
  ): void {
    const before = this.delivery(plugin).skipped;
    const fresh = skipped.filter(({ seq }) => seq > (before?.last.seq ?? 0));
    const last = fresh.at(-1);
    if (last === undefined) return;
    const count = (before?.count ?? 0) + fresh.length;
    this.db
      .prepare("UPDATE deliveries SET skipped = ? WHERE plugin = ?")
      .run(JSON.stringify({ count, last: { ...last, at } }), plugin);
  }

  /** Moves the cursor past events that cannot be published, with none to deliver among them. */
  skip(
    plugin: string,
    cursor: string,
    skipped: readonly UnpublishableEvent[],
  ): void {
    this.atOnce(() => {
      this.db
        .prepare(
          `INSERT INTO deliveries (plugin, cursor) VALUES (?, ?)
           ON CONFLICT (plugin) DO UPDATE SET cursor = excluded.cursor`,
        )
        .run(plugin, cursor);
      this.countSkipped(plugin, skipped, new Date().toISOString());
    });
  }

  /**
   * Keeps the records of an answered delivery, moves the cursor past it and counts the events that
   * were left out of it, as one step.
   */
  commit(
    plugin: string,
    delivered: {
      cursor: string;
      events: number;
      ms: number;
      skipped: readonly UnpublishableEvent[];
    },
    records: readonly PluginRecord[],
  ): void {
    const at = new Date().toISOString();
    this.atOnce(() => {
      const put = this.db.prepare(
        `INSERT INTO records (plugin, record, id, task, time, body, stored_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (plugin, record, id) DO UPDATE SET
           task = excluded.task, time = excluded.time, body = excluded.body,
           stored_at = excluded.stored_at`,
      );
      for (const record of records) {
        const { id, task } = placeOf(record);
        const body = JSON.stringify(record);
        put.run(plugin, record.record, id, task, record.time, body, at);
      }
      this.db
        .prepare(
          `INSERT INTO deliveries (plugin, cursor, delivered, last_at, last_ms)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (plugin) DO UPDATE SET
             cursor = excluded.cursor, delivered = delivered + excluded.delivered,
             failures = 0, retry_at = NULL, last_at = excluded.last_at,
             last_ms = excluded.last_ms`,
        )
        .run(plugin, delivered.cursor, delivered.events, at, delivered.ms);
      this.countSkipped(plugin, delivered.skipped, at);
    });
  }

  /** Counts a failed delivery: the cursor stays, and the plugin waits or, after too many, is paused. */
  failed(plugin: string, why: string, rule: RetryRule): DeliveryState {
    const failures = this.delivery(plugin).failures + 1;
    const now = Date.now();
    const paused =
      failures >= rule.failures ? new Date(now).toISOString() : null;
    const wait = rule.backoffMs * 2 ** Math.min(failures - 1, 16);
    this.db
      .prepare(
        `INSERT INTO deliveries (plugin, failures, retry_at, paused_at, last_error)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (plugin) DO UPDATE SET
           failures = excluded.failures, retry_at = excluded.retry_at,
           paused_at = excluded.paused_at, last_error = excluded.last_error`,
      )
      .run(plugin, failures, now + wait, paused, why);
    return this.delivery(plugin);
  }

  /** Lets deliveries to a plugin go on at once, from its cursor. Its last error stays on record. */
  resume(plugin: string): void {
    this.db
      .prepare(
        "UPDATE deliveries SET failures = 0, retry_at = NULL, paused_at = NULL WHERE plugin = ?",
      )
      .run(plugin);
  }

  /** The records kept, by their own time and then by plugin. */
  records(filter: RecordFilter = {}): StoredRecord[] {
    const { task, plugin, record, newest } = filter;
    const rows = this.db
      .prepare(
        `SELECT plugin, body, stored_at FROM (
           SELECT * FROM records
           WHERE (?1 IS NULL OR task = ?1) AND (?2 IS NULL OR plugin = ?2)
             AND (?3 IS NULL OR record = ?3)
           ORDER BY time DESC, plugin DESC, id DESC LIMIT ?4
         ) ORDER BY time, plugin, id`,
      )
      .all(task ?? null, plugin ?? null, record ?? null, newest ?? -1);
    return rows.map((given) => {
      const row = recordRow.parse(given);
      return {
        plugin: row.plugin,
        storedAt: row.stored_at,
        record: JSON.parse(row.body),
      };
    });
  }

  /** How many records are kept of each plugin. */
  counts(): { plugin: string; records: number }[] {
    const rows = this.db
      .prepare(
        "SELECT plugin, count(*) AS records FROM records GROUP BY plugin ORDER BY plugin",
      )
      .all();
    return rows.map((row) => countRow.parse(row));
  }

  /**
   * The summaries of the views of tasks, of the `newest` such views by their own time, without
   * their bodies: `summary` is JSON as the plugin gave it, to be checked by whoever shows it. A
   * view with nothing in its body says nothing: empty means absent.
   */
  summaries(newest: number): z.infer<typeof summaryRow>[] {
    const rows = this.db
      .prepare(
        `SELECT plugin, task, body ->> '$.view.id' AS id, body -> '$.view.summary' AS summary
         FROM (SELECT * FROM records WHERE record = 'view' AND task <> ''
               ORDER BY time DESC, plugin, id LIMIT ?)
         WHERE summary IS NOT NULL AND json_array_length(body, '$.view.body') > 0`,
      )
      .all(newest);
    return rows.map((row) => summaryRow.parse(row));
  }

  /** Removes what is kept for a plugin: its cursor, and its records. Returns how many records. */
  purge(plugin: string): number {
    this.db.prepare("DELETE FROM deliveries WHERE plugin = ?").run(plugin);
    const gone = this.db
      .prepare("DELETE FROM records WHERE plugin = ?")
      .run(plugin);
    return Number(gone.changes);
  }
}

/** Runs `work` on a factory's store when it has one, and closes it. */
function withStore<T>(
  [factoryId, how]: [string, "reading" | "open"],
  env: NodeJS.ProcessEnv,
  work: (store: ExtensionStore) => T,
): T | undefined {
  const store = ExtensionStore.reading(factoryId, env);
  if (store === undefined) return undefined;
  if (how === "reading") return closing(store, work);
  store.close();
  return closing(ExtensionStore.open(factoryId, env), work);
}

function closing<T>(store: ExtensionStore, work: (s: ExtensionStore) => T): T {
  try {
    return work(store);
  } finally {
    store.close();
  }
}

/**
 * What plugins handed the host for a factory: of one task, of one plugin, or all of it. This is
 * what a page reads; it starts no plugin, and it returns nothing for a factory without a store.
 */
export function readRecords(
  factoryId: string,
  filter: RecordFilter = {},
  env: NodeJS.ProcessEnv = process.env,
): StoredRecord[] {
  return withStore([factoryId, "reading"], env, (s) => s.records(filter)) ?? [];
}

/** Runs `read` on a factory's store without changing it; undefined for a factory without one. */
export function readStore<T>(
  factoryId: string,
  env: NodeJS.ProcessEnv,
  read: (store: ExtensionStore) => T,
): T | undefined {
  return withStore([factoryId, "reading"], env, read);
}

/** How deliveries to a plugin for a factory stand; undefined when none was ever tried. */
export function readDelivery(
  factoryId: string,
  plugin: string,
  env: NodeJS.ProcessEnv,
): DeliveryState | undefined {
  return withStore([factoryId, "reading"], env, (s) => s.delivery(plugin));
}

/** Lifts a pause, as enabling a plugin again does. */
export function resumeDelivery(
  factoryId: string,
  plugin: string,
  env: NodeJS.ProcessEnv,
): void {
  withStore([factoryId, "open"], env, (s) => s.resume(plugin));
}

/** Removes a plugin's records and cursors from every factory of this home. Returns how many records. */
export function purgePlugin(plugin: string, env: NodeJS.ProcessEnv): number {
  const folder = join(ofsHome(env), "factories");
  const factories = existsSync(folder) ? readdirSync(folder) : [];
  return factories.reduce(
    (all, id) =>
      all + (withStore([id, "open"], env, (s) => s.purge(plugin)) ?? 0),
    0,
  );
}
