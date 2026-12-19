import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type {
  Json,
  SessionRecord,
  SessionTable,
  ToolCallRecord,
  TurnKind,
} from "../model/types.js";
import {
  EVENT_SCHEMA_VERSION,
  type EventContext,
  type NewEvent,
  type OfsEvent,
  type TaskStatusValue,
  type TextRef,
} from "./events.js";
import {
  factoryPaths,
  type FactoryIdentity,
  type FactoryPaths,
} from "./home.js";
import { shortId } from "./ids.js";
import type { Position } from "./position.js";
import type { GateState, TaskState } from "./rebuild.js";

export type TaskStatus = TaskStatusValue;
export const TERMINAL_STATUSES: readonly TaskStatus[] = [
  "completed",
  "failed",
  "cancelled",
];

export interface TaskRecord {
  id: string;
  request: string;
  status: TaskStatus;
  entryStage?: string;
  failureReason?: string;
  /** Set when the task completed: the root scope's result. */
  result?: Json;
  createdAt: number;
  updatedAt: number;
}

export type GateMode = "requested" | "completion";

export interface GateRecord {
  id: string;
  taskId: string;
  stage: string;
  gate: string;
  /** The gate's `prompt`: what the human is asked. */
  prompt: string;
  /** The gate's `outputs`: the expected response. */
  expectedOutputs: string;
  /** `x-ofs.answers`, when the gate restricts the answer. */
  answers?: string[];
  /** What the worker presented: the stage's outputs, or its question for a gate asked mid-work. */
  presented: string;
  mode: GateMode;
  status: "open" | "answered";
  choice?: string;
  text?: string;
  answeredAt?: number;
  answeredBy?: string;
  channel?: string;
  createdAt: number;
}

export interface TurnRecord {
  id: number;
  taskId: string;
  sessionKey: string;
  sessionId?: string;
  kind: TurnKind;
  stage?: string;
  visit?: number;
  attempt?: number;
  gate?: string;
  prompt: string;
  text: string;
  toolCalls: ToolCallRecord[];
  usage?: { inputTokens?: number; outputTokens?: number; costUsd?: number };
  resumed: boolean;
  stopReason?: string;
  createdAt: number;
}

export type NewTurn = Omit<TurnRecord, "id" | "createdAt">;

export interface StoreOptions {
  /** Clock in milliseconds. Injected by tests (lease expiry, event times). Default `Date.now`. */
  now?: () => number;
  /** SQLite busy timeout. Default 5000 ms. */
  busyTimeoutMs?: number;
  /** Environment that decides `$OFS_HOME`. Default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * A separate area of the factory's state: its own database, blobs and workspaces under
   * `factories/<id>/<area>/`. Benchmarks use `bench`, so trials never appear in the factory's
   * task list or gate inbox. Lowercase letters, digits and `-`.
   */
  area?: string;
}

/** Texts up to this many bytes stay inline in events; longer ones go to a blob file. */
export const INLINE_TEXT_LIMIT = 2048;
const EXCERPT = 400;

type Row = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : String(v));
const optStr = (v: unknown): string | undefined =>
  v === null || v === undefined ? undefined : str(v);
const num = (v: unknown): number => Number(v);
const optNum = (v: unknown): number | undefined =>
  v === null || v === undefined ? undefined : num(v);
const parse = <T>(v: unknown): T => JSON.parse(str(v)) as T;
const optParse = <T>(v: unknown): T | undefined =>
  v === null || v === undefined ? undefined : parse<T>(v);

/** Schema migrations. Index `i` migrates from version `i` to `i + 1`. Never edit a released entry. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  -- The log: append-only, the source of truth. Everything below it is a cache of the log,
  -- written in the same transaction as the events it is derived from.
  CREATE TABLE events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    task_id TEXT NOT NULL,
    type TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE INDEX events_by_task ON events (task_id, seq);
  CREATE TRIGGER events_no_update BEFORE UPDATE ON events
    BEGIN SELECT RAISE(ABORT, 'the event log is append-only'); END;
  CREATE TRIGGER events_no_delete BEFORE DELETE ON events
    BEGIN SELECT RAISE(ABORT, 'the event log is append-only'); END;

  CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    request TEXT NOT NULL,
    status TEXT NOT NULL,
    entry_stage TEXT,
    failure_reason TEXT,
    result TEXT,
    position TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE visits (
    task_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (task_id, stage)
  );
  CREATE TABLE stage_outputs (
    task_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    visit INTEGER NOT NULL,
    outputs TEXT NOT NULL,
    PRIMARY KEY (task_id, stage)
  );
  CREATE TABLE gates (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    gate TEXT NOT NULL,
    prompt TEXT NOT NULL,
    expected_outputs TEXT NOT NULL,
    answers TEXT,
    presented TEXT NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    answer_choice TEXT,
    answer_text TEXT,
    answered_at INTEGER,
    answered_by TEXT,
    answered_via TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX gates_by_task ON gates (task_id, status);

  -- Transcript of completed turns (full prompt and reply), for replaying a conversation.
  CREATE TABLE turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL,
    session_key TEXT NOT NULL,
    session_id TEXT,
    kind TEXT NOT NULL,
    stage TEXT,
    visit INTEGER,
    attempt INTEGER,
    gate TEXT,
    prompt TEXT NOT NULL,
    text TEXT NOT NULL,
    tool_calls TEXT NOT NULL,
    usage TEXT,
    resumed INTEGER NOT NULL,
    stop_reason TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX turns_by_session ON turns (task_id, session_key, id);
  CREATE TABLE sessions (
    session_key TEXT PRIMARY KEY,
    adapter TEXT NOT NULL,
    session_id TEXT NOT NULL,
    cwd TEXT NOT NULL,
    turns INTEGER NOT NULL
  );
  CREATE TABLE leases (
    task_id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** A store opened read-only whose schema this runtime cannot read: none yet, older (not migrated) or newer. */
export class StoreSchemaError extends Error {
  /** The version found in the file (0 when it has no schema table). */
  readonly found: number;
  constructor(message: string, found: number) {
    super(message);
    this.found = found;
  }
}

/** One event row as stored: `body` is the event's JSON text, never parsed here. */
export interface RawEventRow {
  seq: number;
  taskId: string;
  type: string;
  body: string;
}

/**
 * The state store of one factory: `$OFS_HOME/factories/<id>/state.db` plus content-addressed
 * blobs in `$OFS_HOME/factories/<id>/blobs/`.
 *
 * A store is opened for a factory, never for a path. Every query runs against that factory's
 * own database file, so one store cannot read or change another factory's tasks, gates or sessions.
 */
export class Store {
  readonly paths: FactoryPaths;
  readonly sessions: SessionTable;
  readonly now: () => number;
  /** True when opened with `openReadOnly`: every write method throws. */
  readonly readOnly: boolean;
  private readonly db: DatabaseSync;
  private depth = 0;

  private constructor(
    paths: FactoryPaths,
    db: DatabaseSync,
    now: () => number,
    readOnly = false,
  ) {
    this.paths = paths;
    this.db = db;
    this.now = now;
    this.readOnly = readOnly;
    this.sessions = {
      get: (key) => this.getSession(key),
      put: (record) => this.putSession(record),
      delete: (key) => {
        this.assertWritable();
        this.db.prepare("DELETE FROM sessions WHERE session_key = ?").run(key);
      },
    };
  }

  /** Opens (and creates or migrates) the store of `factory` under `$OFS_HOME`. */
  static open(factory: FactoryIdentity, options: StoreOptions = {}): Store {
    const base = factoryPaths(factory, options.env);
    const paths =
      options.area === undefined ? base : areaPaths(base, options.area);
    mkdirSync(paths.dir, { recursive: true });
    const db = new DatabaseSync(paths.stateDb, {
      timeout: options.busyTimeoutMs ?? 5000,
    });
    const store = new Store(paths, db, options.now ?? Date.now);
    try {
      db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
      store.migrate();
      store.checkIdentity(factory.name);
    } catch (error) {
      db.close();
      throw error;
    }
    return store;
  }

  /**
   * Opens an existing store read-only (`node:sqlite` `readOnly`): creates no folder, runs no
   * migration, sets no pragma and writes nothing. Throws `StoreSchemaError` when the file's
   * schema version is not this runtime's (an older store is not migrated, a newer one is
   * reported), and an ordinary error when the file does not exist.
   *
   * SQLite itself may create the `-shm` and `-wal` files next to a WAL database when the first
   * connection to it is a reader; it never changes the database file.
   */
  static openReadOnly(
    paths: FactoryPaths,
    options: Pick<StoreOptions, "now" | "busyTimeoutMs"> = {},
  ): Store {
    if (!existsSync(paths.stateDb))
      throw new Error(`no state store at ${paths.stateDb}`);
    const db = new DatabaseSync(paths.stateDb, {
      readOnly: true,
      timeout: options.busyTimeoutMs ?? 5000,
    });
    try {
      const table = db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'",
        )
        .get();
      const row = table
        ? (db.prepare("SELECT version FROM schema_version").get() as
            | Row
            | undefined)
        : undefined;
      const version = row ? num(row["version"]) : 0;
      if (version > SCHEMA_VERSION) {
        throw new StoreSchemaError(
          `state store schema version ${version} is newer than this runtime (${SCHEMA_VERSION}); upgrade ofs-runtime to read it`,
          version,
        );
      }
      if (version < SCHEMA_VERSION) {
        throw new StoreSchemaError(
          `state store schema version ${version} is older than this runtime (${SCHEMA_VERSION}); the runtime migrates it on its next run`,
          version,
        );
      }
    } catch (error) {
      db.close();
      throw error;
    }
    return new Store(paths, db, options.now ?? Date.now, true);
  }

  get factoryId(): string {
    return this.paths.id;
  }

  get blobDir(): string {
    return join(this.paths.dir, "blobs");
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }

  // -------------------------------------------------------------------------
  // Schema
  // -------------------------------------------------------------------------

  private migrate(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)",
    );
    this.transaction(() => {
      const row = this.db.prepare("SELECT version FROM schema_version").get() as
        | Row
        | undefined;
      let version = row ? num(row["version"]) : 0;
      if (!row)
        this.db
          .prepare("INSERT INTO schema_version (version) VALUES (0)")
          .run();
      if (version > SCHEMA_VERSION) {
        throw new Error(
          `state store schema version ${version} is newer than this runtime (${SCHEMA_VERSION})`,
        );
      }
      while (version < SCHEMA_VERSION) {
        this.db.exec(MIGRATIONS[version] ?? "");
        version += 1;
        this.db.prepare("UPDATE schema_version SET version = ?").run(version);
      }
    });
  }

  schemaVersion(): number {
    const row = this.db.prepare("SELECT version FROM schema_version").get() as
      | Row
      | undefined;
    return row ? num(row["version"]) : 0;
  }

  private checkIdentity(name: string): void {
    this.transaction(() => {
      const row = this.db
        .prepare("SELECT value FROM meta WHERE key = 'factory_id'")
        .get() as Row | undefined;
      if (!row) {
        this.db
          .prepare(
            "INSERT INTO meta (key, value) VALUES ('factory_id', ?), ('factory_name', ?)",
          )
          .run(this.paths.id, name);
      } else if (str(row["value"]) !== this.paths.id) {
        throw new Error(
          `state store belongs to factory ${str(row["value"])}, not ${this.paths.id}`,
        );
      }
    });
  }

  // -------------------------------------------------------------------------
  // Transactions
  // -------------------------------------------------------------------------

  /**
   * Runs `fn` in one `BEGIN IMMEDIATE` transaction (nested calls join the outer one).
   * `fn` must be synchronous: never await inside a transaction.
   */
  transaction<T>(fn: () => T): T {
    this.assertWritable();
    if (this.depth > 0) return fn();
    this.db.exec("BEGIN IMMEDIATE");
    this.depth += 1;
    try {
      const result = fn();
      if (result instanceof Promise)
        throw new Error("store transactions must be synchronous");
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    } finally {
      this.depth -= 1;
    }
  }

  // -------------------------------------------------------------------------
  // Ids and blobs
  // -------------------------------------------------------------------------

  newTaskId(): string {
    return this.unusedId("t", "SELECT 1 FROM tasks WHERE id = ?");
  }

  newGateId(): string {
    return this.unusedId("g", "SELECT 1 FROM gates WHERE id = ?");
  }

  /**
   * Keeps a text by digest. Short texts are returned inline; long ones (or all, with
   * `blob: true`) are written once to `blobs/<sha256>` and referenced with an excerpt.
   */
  putText(text: string, options: { blob?: boolean } = {}): TextRef {
    this.assertWritable();
    const bytes = Buffer.from(text, "utf8");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const ref: TextRef = { sha256, size: bytes.length };
    if (!options.blob && bytes.length <= INLINE_TEXT_LIMIT) {
      ref.text = text;
      return ref;
    }
    mkdirSync(this.blobDir, { recursive: true });
    const file = join(this.blobDir, sha256);
    if (!existsSync(file)) {
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, bytes);
      renameSync(tmp, file);
    }
    ref.blob = `blobs/${sha256}`;
    ref.excerpt =
      text.length <= EXCERPT * 2
        ? { head: text, tail: "" }
        : { head: text.slice(0, EXCERPT), tail: text.slice(-EXCERPT) };
    return ref;
  }

  /** Reads the full text of a reference (inline or from its blob). */
  readText(ref: TextRef): string {
    if (ref.text !== undefined) return ref.text;
    if (!ref.blob || !/^blobs\/[0-9a-f]{64}$/.test(ref.blob))
      throw new Error("not a blob reference");
    return readFileSync(join(this.paths.dir, ref.blob), "utf8");
  }

  // -------------------------------------------------------------------------
  // The log
  // -------------------------------------------------------------------------

  /**
   * Appends events to the log in one transaction and updates the caches derived from them.
   * The only way to write task state.
   */
  append(
    taskId: string,
    events: readonly NewEvent[],
    base: EventContext,
  ): OfsEvent[] {
    return this.transaction(() => {
      const at = this.now();
      const time = new Date(at).toISOString();
      const insert = this.db.prepare(
        "INSERT INTO events (seq, id, task_id, type, body) VALUES (?, ?, ?, ?, ?)",
      );
      const last = this.db.prepare(
        "SELECT COALESCE(MAX(seq), 0) AS seq FROM events",
      );
      const written: OfsEvent[] = [];
      for (const e of events) {
        // Safe: BEGIN IMMEDIATE holds the write lock, and rows are never deleted.
        const seq = num((last.get() as Row)["seq"]) + 1;
        const context = { ...base, ...e.context };
        const envelope: Record<string, unknown> = {
          schemaVersion: EVENT_SCHEMA_VERSION,
          id: shortId("e", 10),
          seq,
          time,
          factoryId: this.factoryId,
          taskId,
          runId: context.runId,
        };
        for (const key of ["stage", "worker", "adapter", "model"] as const) {
          if (context[key] !== undefined) envelope[key] = context[key];
        }
        envelope["type"] = e.type;
        envelope["payload"] = e.payload;
        const event = envelope as unknown as OfsEvent;
        insert.run(seq, event.id, taskId, e.type, JSON.stringify(event));
        this.project(event, at);
        written.push(event);
      }
      return written;
    });
  }

  /** Every event of a task, in log order. */
  events(taskId: string): OfsEvent[] {
    const rows = this.db
      .prepare("SELECT seq, body FROM events WHERE task_id = ? ORDER BY seq")
      .all(taskId) as Row[];
    return rows.map((r) => parse<OfsEvent>(r["body"]));
  }

  /** The whole log of this factory, in order. */
  allEvents(): OfsEvent[] {
    const rows = this.db
      .prepare("SELECT body FROM events ORDER BY seq")
      .all() as Row[];
    return rows.map((r) => parse<OfsEvent>(r["body"]));
  }

  /** The highest sequence number of this factory's log (0 when empty). */
  maxSeq(): number {
    return num(
      (
        this.db
          .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events")
          .get() as Row
      )["seq"],
    );
  }

  /**
   * Events of one task after `afterSeq`, in log order, at most `limit`, optionally only of
   * `types`, as stored (the JSON text is not parsed, so a reader can cope with event types and
   * versions it does not know).
   */
  rawTaskEvents(
    taskId: string,
    options: {
      afterSeq?: number;
      limit?: number;
      types?: readonly string[];
    } = {},
  ): RawEventRow[] {
    const types = options.types ?? [];
    const where =
      types.length > 0
        ? ` AND type IN (${types.map(() => "?").join(", ")})`
        : "";
    const rows = this.db
      .prepare(
        `SELECT seq, task_id, type, body FROM events WHERE task_id = ? AND seq > ?${where} ORDER BY seq LIMIT ?`,
      )
      .all(
        taskId,
        options.afterSeq ?? 0,
        ...types,
        options.limit ?? -1,
      ) as Row[];
    return rows.map(rawRow);
  }

  /** Events of the whole factory after `afterSeq`, optionally only of `types`, as stored. */
  rawEvents(
    options: {
      afterSeq?: number;
      limit?: number;
      types?: readonly string[];
    } = {},
  ): RawEventRow[] {
    const types = options.types ?? [];
    const where =
      types.length > 0
        ? ` AND type IN (${types.map(() => "?").join(", ")})`
        : "";
    const rows = this.db
      .prepare(
        `SELECT seq, task_id, type, body FROM events WHERE seq > ?${where} ORDER BY seq LIMIT ?`,
      )
      .all(options.afterSeq ?? 0, ...types, options.limit ?? -1) as Row[];
    return rows.map(rawRow);
  }

  /** One event by id, as stored. */
  rawEvent(id: string): RawEventRow | undefined {
    const row = this.db
      .prepare("SELECT seq, task_id, type, body FROM events WHERE id = ?")
      .get(id) as Row | undefined;
    return row ? rawRow(row) : undefined;
  }

  /** Number of events of one task. */
  countTaskEvents(taskId: string): number {
    return num(
      (
        this.db
          .prepare("SELECT COUNT(*) AS n FROM events WHERE task_id = ?")
          .get(taskId) as Row
      )["n"],
    );
  }

  /** Tasks per status. */
  countTasksByStatus(): Record<string, number> {
    const rows = this.db
      .prepare("SELECT status, COUNT(*) AS n FROM tasks GROUP BY status")
      .all() as Row[];
    return Object.fromEntries(rows.map((r) => [str(r["status"]), num(r["n"])]));
  }

  private assertWritable(): void {
    if (this.readOnly) throw new Error("this state store is open read-only");
  }

  /** Updates the cache tables from one event (called inside `append`'s transaction). */
  private project(event: OfsEvent, at: number): void {
    switch (event.type) {
      case "task.created":
        this.db
          .prepare(
            `INSERT INTO tasks (id, request, status, entry_stage, position, created_at, updated_at)
             VALUES (?, ?, 'queued', ?, ?, ?, ?)`,
          )
          .run(
            event.taskId,
            event.payload.request,
            event.payload.entryStage ?? null,
            JSON.stringify(event.payload.position),
            at,
            at,
          );
        break;
      case "step.committed":
        this.setTask(
          event.taskId,
          {
            status: event.payload.status,
            position: JSON.stringify(event.payload.position),
          },
          at,
        );
        break;
      case "task.failed":
        this.setTask(
          event.taskId,
          { failure_reason: event.payload.reason },
          at,
        );
        break;
      case "task.completed":
        this.setTask(
          event.taskId,
          { result: JSON.stringify(event.payload.result) },
          at,
        );
        break;
      case "task.cancelled":
        this.setTask(
          event.taskId,
          { status: "cancelled", failure_reason: event.payload.reason },
          at,
        );
        break;
      case "task.retried":
        this.setTask(
          event.taskId,
          {
            status: "queued",
            failure_reason: null,
            position: JSON.stringify(event.payload.position),
          },
          at,
        );
        break;
      case "visit.counted":
        this.db
          .prepare(
            `INSERT INTO visits (task_id, stage, count) VALUES (?, ?, ?)
             ON CONFLICT (task_id, stage) DO UPDATE SET count = excluded.count`,
          )
          .run(event.taskId, event.stage ?? "", event.payload.visit);
        break;
      case "output.accepted":
        this.db
          .prepare(
            `INSERT INTO stage_outputs (task_id, stage, visit, outputs) VALUES (?, ?, ?, ?)
             ON CONFLICT (task_id, stage) DO UPDATE SET visit = excluded.visit, outputs = excluded.outputs`,
          )
          .run(
            event.taskId,
            event.stage ?? "",
            event.payload.visit,
            JSON.stringify(event.payload.outputs),
          );
        break;
      case "gate.opened": {
        const p = event.payload;
        this.db
          .prepare(
            `INSERT INTO gates (id, task_id, stage, gate, prompt, expected_outputs, answers, presented, mode, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
          )
          .run(
            p.gateId,
            event.taskId,
            event.stage ?? "",
            p.gate,
            p.prompt,
            p.expectedOutputs,
            p.answers ? JSON.stringify(p.answers) : null,
            p.presented,
            p.mode,
            at,
          );
        break;
      }
      case "gate.answered": {
        const p = event.payload;
        const info = this.db
          .prepare(
            `UPDATE gates SET status = 'answered', answer_choice = ?, answer_text = ?, answered_at = ?, answered_by = ?,
               answered_via = ? WHERE id = ? AND status = 'open'`,
          )
          .run(p.choice ?? null, p.text ?? null, at, p.by, p.channel, p.gateId);
        if (num(info.changes) !== 1)
          throw new Error(`gate ${p.gateId} is not open`);
        break;
      }
      default:
        break;
    }
  }

  private setTask(
    taskId: string,
    fields: Record<string, SQLInputValue>,
    at: number,
  ): void {
    const keys = Object.keys(fields);
    const sql = `UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`;
    const info = this.db
      .prepare(sql)
      .run(...keys.map((k) => fields[k] as SQLInputValue), at, taskId);
    if (num(info.changes) !== 1) throw new Error(`unknown task ${taskId}`);
  }

  // -------------------------------------------------------------------------
  // Reads (caches of the log)
  // -------------------------------------------------------------------------

  getTask(id: string): TaskRecord | undefined {
    const row = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as
      | Row
      | undefined;
    return row ? taskFromRow(row) : undefined;
  }

  /** Tasks in creation order. */
  listTasks(filter: { status?: TaskStatus } = {}): TaskRecord[] {
    const rows = (
      filter.status
        ? this.db
            .prepare("SELECT * FROM tasks WHERE status = ? ORDER BY rowid")
            .all(filter.status)
        : this.db.prepare("SELECT * FROM tasks ORDER BY rowid").all()
    ) as Row[];
    return rows.map(taskFromRow);
  }

  getPosition(taskId: string): Position {
    const row = this.db
      .prepare("SELECT position FROM tasks WHERE id = ?")
      .get(taskId) as Row | undefined;
    if (!row) throw new Error(`unknown task ${taskId}`);
    return parse<Position>(row["position"]);
  }

  visitCount(taskId: string, stage: string): number {
    const row = this.db
      .prepare("SELECT count FROM visits WHERE task_id = ? AND stage = ?")
      .get(taskId, stage) as Row | undefined;
    return row ? num(row["count"]) : 0;
  }

  visits(taskId: string): Record<string, number> {
    const rows = this.db
      .prepare(
        "SELECT stage, count FROM visits WHERE task_id = ? ORDER BY stage",
      )
      .all(taskId) as Row[];
    return Object.fromEntries(
      rows.map((r) => [str(r["stage"]), num(r["count"])]),
    );
  }

  outputs(taskId: string): Record<string, { visit: number; outputs: Json }> {
    const rows = this.db
      .prepare(
        "SELECT stage, visit, outputs FROM stage_outputs WHERE task_id = ? ORDER BY stage",
      )
      .all(taskId) as Row[];
    return Object.fromEntries(
      rows.map((r) => [
        str(r["stage"]),
        { visit: num(r["visit"]), outputs: parse<Json>(r["outputs"]) },
      ]),
    );
  }

  getGate(id: string): GateRecord | undefined {
    const row = this.db.prepare("SELECT * FROM gates WHERE id = ?").get(id) as
      | Row
      | undefined;
    return row ? gateFromRow(row) : undefined;
  }

  /** Gates in the order they were opened. */
  listGates(
    filter: { taskId?: string; status?: "open" | "answered" } = {},
  ): GateRecord[] {
    const where: string[] = [];
    const values: SQLInputValue[] = [];
    if (filter.taskId !== undefined) {
      where.push("task_id = ?");
      values.push(filter.taskId);
    }
    if (filter.status !== undefined) {
      where.push("status = ?");
      values.push(filter.status);
    }
    const sql = `SELECT * FROM gates ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY rowid`;
    return (this.db.prepare(sql).all(...values) as Row[]).map(gateFromRow);
  }

  /** The task's state as cached in the tables (compare with `rebuildTaskState(store.events(id))`). */
  taskState(taskId: string): TaskState | undefined {
    const task = this.getTask(taskId);
    if (!task) return undefined;
    const state: TaskState = {
      taskId,
      request: task.request,
      status: task.status,
      position: this.getPosition(taskId),
      visits: this.visits(taskId),
      gates: this.listGates({ taskId }).map((g) => {
        const gate: GateState = {
          id: g.id,
          stage: g.stage,
          gate: g.gate,
          mode: g.mode,
          status: g.status,
        };
        if (g.choice !== undefined) gate.choice = g.choice;
        if (g.text !== undefined) gate.text = g.text;
        if (g.answeredBy !== undefined) gate.answeredBy = g.answeredBy;
        if (g.channel !== undefined) gate.channel = g.channel;
        return gate;
      }),
      outputs: this.outputs(taskId),
    };
    if (task.entryStage !== undefined) state.entryStage = task.entryStage;
    if (task.failureReason !== undefined)
      state.failureReason = task.failureReason;
    if (task.result !== undefined) state.result = task.result;
    return state;
  }

  // -------------------------------------------------------------------------
  // Turns (transcript)
  // -------------------------------------------------------------------------

  insertTurn(turn: NewTurn): number {
    this.assertWritable();
    const info = this.db
      .prepare(
        `INSERT INTO turns (task_id, session_key, session_id, kind, stage, visit, attempt, gate, prompt, text, tool_calls,
                            usage, resumed, stop_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        turn.taskId,
        turn.sessionKey,
        turn.sessionId ?? null,
        turn.kind,
        turn.stage ?? null,
        turn.visit ?? null,
        turn.attempt ?? null,
        turn.gate ?? null,
        turn.prompt,
        turn.text,
        JSON.stringify(turn.toolCalls),
        turn.usage ? JSON.stringify(turn.usage) : null,
        turn.resumed ? 1 : 0,
        turn.stopReason ?? null,
        this.now(),
      );
    return num(info.lastInsertRowid);
  }

  /** Completed turns of a task, oldest first; only those of `sessionKey` when given. */
  turns(taskId: string, sessionKey?: string): TurnRecord[] {
    const rows = (
      sessionKey === undefined
        ? this.db
            .prepare("SELECT * FROM turns WHERE task_id = ? ORDER BY id")
            .all(taskId)
        : this.db
            .prepare(
              "SELECT * FROM turns WHERE task_id = ? AND session_key = ? ORDER BY id",
            )
            .all(taskId, sessionKey)
    ) as Row[];
    return rows.map(turnFromRow);
  }

  // -------------------------------------------------------------------------
  // Sessions (SessionTable)
  // -------------------------------------------------------------------------

  private getSession(sessionKey: string): SessionRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM sessions WHERE session_key = ?")
      .get(sessionKey) as Row | undefined;
    if (!row) return undefined;
    return {
      sessionKey: str(row["session_key"]),
      adapter: str(row["adapter"]),
      sessionId: str(row["session_id"]),
      cwd: str(row["cwd"]),
      turns: num(row["turns"]),
    };
  }

  private putSession(record: SessionRecord): void {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO sessions (session_key, adapter, session_id, cwd, turns) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (session_key) DO UPDATE SET adapter = excluded.adapter, session_id = excluded.session_id,
           cwd = excluded.cwd, turns = excluded.turns`,
      )
      .run(
        record.sessionKey,
        record.adapter,
        record.sessionId,
        record.cwd,
        record.turns,
      );
  }

  /** Every session record of this factory, by key. */
  listSessions(): SessionRecord[] {
    const rows = this.db
      .prepare("SELECT session_key FROM sessions ORDER BY session_key")
      .all() as Row[];
    return rows.map(
      (r) => this.getSession(str(r["session_key"])) as SessionRecord,
    );
  }

  // -------------------------------------------------------------------------
  // Leases (one runner per task)
  // -------------------------------------------------------------------------

  /**
   * Takes the task's lease for `owner` if it is free, expired, or already held by `owner`.
   * `ok` is false when another live runner holds it; `previous` names a stale owner taken over.
   */
  acquireLease(
    taskId: string,
    owner: string,
    ttlMs: number,
  ): { ok: boolean; previous?: string } {
    return this.transaction(() => {
      const now = this.now();
      const row = this.db
        .prepare("SELECT owner, expires_at FROM leases WHERE task_id = ?")
        .get(taskId) as Row | undefined;
      if (row && str(row["owner"]) !== owner && num(row["expires_at"]) > now)
        return { ok: false };
      this.db
        .prepare(
          `INSERT INTO leases (task_id, owner, expires_at) VALUES (?, ?, ?)
           ON CONFLICT (task_id) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at`,
        )
        .run(taskId, owner, now + ttlMs);
      return row && str(row["owner"]) !== owner
        ? { ok: true, previous: str(row["owner"]) }
        : { ok: true };
    });
  }

  /** Extends the lease. Returns false (and changes nothing) when `owner` no longer holds it. */
  renewLease(taskId: string, owner: string, ttlMs: number): boolean {
    this.assertWritable();
    const info = this.db
      .prepare(
        "UPDATE leases SET expires_at = ? WHERE task_id = ? AND owner = ?",
      )
      .run(this.now() + ttlMs, taskId, owner);
    return num(info.changes) === 1;
  }

  releaseLease(taskId: string, owner: string): void {
    this.assertWritable();
    this.db
      .prepare("DELETE FROM leases WHERE task_id = ? AND owner = ?")
      .run(taskId, owner);
  }

  leaseOwner(taskId: string): { owner: string; expiresAt: number } | undefined {
    const row = this.db
      .prepare("SELECT owner, expires_at FROM leases WHERE task_id = ?")
      .get(taskId) as Row | undefined;
    return row
      ? { owner: str(row["owner"]), expiresAt: num(row["expires_at"]) }
      : undefined;
  }

  // -------------------------------------------------------------------------

  private unusedId(prefix: string, existsSql: string): string {
    const exists = this.db.prepare(existsSql);
    for (let i = 0; i < 20; i += 1) {
      const id = shortId(prefix);
      if (!exists.get(id)) return id;
    }
    throw new Error(`could not allocate a unique ${prefix}- id`);
  }
}

/** The paths of a separate area of a factory's state (see `StoreOptions.area`). */
export function areaPaths(paths: FactoryPaths, area: string): FactoryPaths {
  if (
    !/^[a-z][a-z0-9-]{0,31}$/.test(area) ||
    area === "blobs" ||
    area === "workspaces"
  ) {
    throw new Error(`invalid store area: ${JSON.stringify(area)}`);
  }
  const dir = join(paths.dir, area);
  return {
    ...paths,
    dir,
    stateDb: join(dir, "state.db"),
    workspaces: join(dir, "workspaces"),
  };
}

function rawRow(r: Row): RawEventRow {
  return {
    seq: num(r["seq"]),
    taskId: str(r["task_id"]),
    type: str(r["type"]),
    body: str(r["body"]),
  };
}

function taskFromRow(r: Row): TaskRecord {
  const task: TaskRecord = {
    id: str(r["id"]),
    request: str(r["request"]),
    status: str(r["status"]) as TaskStatus,
    createdAt: num(r["created_at"]),
    updatedAt: num(r["updated_at"]),
  };
  const entryStage = optStr(r["entry_stage"]);
  if (entryStage !== undefined) task.entryStage = entryStage;
  const failure = optStr(r["failure_reason"]);
  if (failure !== undefined) task.failureReason = failure;
  const result = optParse<Json>(r["result"]);
  if (result !== undefined) task.result = result;
  return task;
}

function gateFromRow(r: Row): GateRecord {
  const gate: GateRecord = {
    id: str(r["id"]),
    taskId: str(r["task_id"]),
    stage: str(r["stage"]),
    gate: str(r["gate"]),
    prompt: str(r["prompt"]),
    expectedOutputs: str(r["expected_outputs"]),
    presented: str(r["presented"]),
    mode: str(r["mode"]) as GateMode,
    status: str(r["status"]) as "open" | "answered",
    createdAt: num(r["created_at"]),
  };
  const answers = optParse<string[]>(r["answers"]);
  if (answers !== undefined) gate.answers = answers;
  const choice = optStr(r["answer_choice"]);
  if (choice !== undefined) gate.choice = choice;
  const text = optStr(r["answer_text"]);
  if (text !== undefined) gate.text = text;
  const answeredAt = optNum(r["answered_at"]);
  if (answeredAt !== undefined) gate.answeredAt = answeredAt;
  const answeredBy = optStr(r["answered_by"]);
  if (answeredBy !== undefined) gate.answeredBy = answeredBy;
  const channel = optStr(r["answered_via"]);
  if (channel !== undefined) gate.channel = channel;
  return gate;
}

function turnFromRow(r: Row): TurnRecord {
  const turn: TurnRecord = {
    id: num(r["id"]),
    taskId: str(r["task_id"]),
    sessionKey: str(r["session_key"]),
    kind: str(r["kind"]) as TurnKind,
    prompt: str(r["prompt"]),
    text: str(r["text"]),
    toolCalls: parse<ToolCallRecord[]>(r["tool_calls"]),
    resumed: num(r["resumed"]) === 1,
    createdAt: num(r["created_at"]),
  };
  const sessionId = optStr(r["session_id"]);
  if (sessionId !== undefined) turn.sessionId = sessionId;
  const stage = optStr(r["stage"]);
  if (stage !== undefined) turn.stage = stage;
  const visit = optNum(r["visit"]);
  if (visit !== undefined) turn.visit = visit;
  const attempt = optNum(r["attempt"]);
  if (attempt !== undefined) turn.attempt = attempt;
  const gate = optStr(r["gate"]);
  if (gate !== undefined) turn.gate = gate;
  const usage = optParse<TurnRecord["usage"]>(r["usage"]);
  if (usage !== undefined) turn.usage = usage;
  const stopReason = optStr(r["stop_reason"]);
  if (stopReason !== undefined) turn.stopReason = stopReason;
  return turn;
}
