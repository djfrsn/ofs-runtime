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
  last_ms INTEGER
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

const deliveryRow = z.object({
  cursor: z.string().nullable(),
  delivered: z.number(),
  failures: z.number(),
  retry_at: z.number().nullable(),
  paused_at: z.string().nullable(),
  last_error: z.string().nullable(),
  last_at: z.string().nullable(),
  last_ms: z.number().nullable(),
});

/** How far one plugin has been delivered one factory's events, and how that went. */
export interface DeliveryState {
  /** The cursor of the last event of the last delivery it answered. */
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
}

const recordRow = z.object({
  plugin: z.string(),
  body: z.string(),
  stored_at: z.string(),
});

/** A record as kept: what the plugin supplied, the plugin, and when the host stored it. */
export interface StoredRecord {
  readonly plugin: string;
  readonly storedAt: string;
  readonly record: PluginRecord;
}

export interface RecordFilter {
  readonly task?: string;
  readonly plugin?: string;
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

const fileOf = (factoryId: string, env: NodeJS.ProcessEnv) =>
  join(ofsHome(env), "factories", factoryId, "extension.db");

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
    db.exec(`BEGIN IMMEDIATE;${SCHEMA}COMMIT;`);
    return new ExtensionStore(db);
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
    const tables = db
      .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'")
      .get();
    if (tables?.["n"] === 2) return new ExtensionStore(db);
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

  /** Keeps the records of an answered delivery and moves the cursor past it, as one step. */
  commit(
    plugin: string,
    delivered: { cursor: string; events: number; ms: number },
    records: readonly PluginRecord[],
  ): void {
    const at = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const put = this.db.prepare(
        `INSERT INTO records (plugin, record, id, task, time, body, stored_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (plugin, record, id) DO UPDATE SET
           task = excluded.task, time = excluded.time, body = excluded.body,
           stored_at = excluded.stored_at`,
      );
      for (const record of records)
        put.run(
          plugin,
          record.record,
          record.id,
          record.task,
          record.time,
          JSON.stringify(record),
          at,
        );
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
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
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
    const rows = this.db
      .prepare(
        `SELECT plugin, body, stored_at FROM records
         WHERE (?1 IS NULL OR task = ?1) AND (?2 IS NULL OR plugin = ?2)
         ORDER BY time, plugin, id`,
      )
      .all(filter.task ?? null, filter.plugin ?? null);
    return rows.map((given) => {
      const row = recordRow.parse(given);
      return {
        plugin: row.plugin,
        storedAt: row.stored_at,
        record: JSON.parse(row.body),
      };
    });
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
