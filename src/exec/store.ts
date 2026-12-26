import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  DatabaseSync,
  type SQLInputValue,
  type SQLOutputValue,
} from "node:sqlite";
import type { LiveThought } from "../model/conversation.js";
import type {
  Json,
  SessionRecord,
  SessionTable,
  ToolCallRecord,
  TurnKind,
  TurnUsage,
} from "../model/types.js";
import {
  EVENT_SCHEMA_VERSION,
  type EventContext,
  type EventOf,
  type GateMode,
  type EventType,
  type NewEvent,
  type OfsEvent,
  type TaskStatusValue,
  type TaskTrigger,
  type TextRef,
} from "./events.js";
import { AgentLimits } from "./agent-limits.js";
import { AUTOMATION_TABLES, AutomationState } from "./automation-state.js";
import { COMMIT_MARK_TABLE, CommitMarks } from "./commit-marks.js";
import type { FactorySourceRecord } from "./factory-source-types.js";
import {
  factoryPaths,
  type FactoryIdentity,
  type FactoryPaths,
} from "./home.js";
import { shortId } from "./ids.js";
import { PAUSE_TABLE, PauseRecord, type TaskPause } from "./pause-record.js";
import type {
  FailedInRow,
  PollCounts,
  PollKeep,
  PollRecord,
  RecentPolls,
} from "./poll-types.js";
import { projectEvent } from "./projection.js";
import type { Position } from "./position.js";
import { QUEUE_RECORD_TABLES, QueueRecord } from "./queue-record.js";
import type { GateState, TaskState } from "./rebuild.js";
import type { TaskResolution } from "./resolution.js";

export type TaskStatus = TaskStatusValue;
export const TERMINAL_STATUSES: readonly TaskStatus[] = [
  "completed",
  "failed",
  "cancelled",
];

/** The statuses of a task that has not ended. */
const OPEN_STATUSES: readonly TaskStatus[] = [
  "queued",
  "running",
  "waiting_gate",
  "waiting_retry",
];

/** A task an automation started, as far as its polls ask (`Store.startedBy`). */
export interface StartedTask {
  id: string;
  status: TaskStatus;
  ticket: string | undefined;
  trigger: TaskTrigger;
}

export interface TaskRecord {
  id: string;
  request: string;
  status: TaskStatus;
  /** The ticket key the task was started with. */
  ticket?: string;
  /** Its friendly name, as it was started or last renamed. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /** The automation that started it, and what for. */
  trigger?: TaskTrigger;
  /** Where its factory was read from. */
  factorySource?: FactorySourceRecord;
  entryStage?: string;
  failureReason?: string;
  /** Set when the task completed: the root scope's result. */
  result?: Json;
  /**
   * Set while a command stage waits to be run again (`status` is `waiting_retry`): the clock
   * value of the next run, as the task's `command.retry_scheduled` recorded it.
   */
  retryDueAt?: number;
  /**
   * What a person recorded when they finished the task by hand (`ofs resolve`, 335).
   * Set while the last `task.resolved` of the log has no `task.retried` after it.
   */
  resolved?: TaskResolution;
  createdAt: number;
  updatedAt: number;
}

export interface GateRecord {
  id: string;
  taskId: string;
  stage: string;
  gate: string;
  /** What the human is asked: the gate's `prompt`, or the worker's question for one asked mid-work. */
  prompt: string;
  /** The gate's `outputs`: the expected response. */
  expectedOutputs: string;
  /** `x-ofs.answers`, when the gate restricts the answer. */
  answers?: string[];
  /** What the worker presented: the stage's outputs; empty for a gate asked mid-work. */
  presented: string;
  mode: GateMode;
  status: "open" | "answered";
  choice?: string;
  text?: string;
  answeredAt?: number;
  /** The kind of answerer: `human` for a person, `delegate` for a delegate of one. */
  answeredBy?: string;
  /** The delegate's name, when `answeredBy` is `delegate` (docs/cli.md). */
  delegate?: string;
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
  usage?: TurnUsage;
  resumed: boolean;
  stopReason?: string;
  createdAt: number;
}

export type NewTurn = Omit<TurnRecord, "id" | "createdAt">;

export interface LiveToolCall extends ToolCallRecord {
  /** What a call that has not ended wrote last. */
  output?: string;
}

/**
 * The turn a runner is running at this moment, as that runner's process records it: one row per
 * task and conversation, written when the turn starts and whenever one of its tool calls starts
 * or ends, deleted with the step that stores the turn. It is not part of the log: a report
 * made by another process reads it to split a turn that has not ended, and a row left behind by
 * a runner that died is recognised by its `runner` no longer holding the task's lease.
 */
export interface LiveTurnRecord {
  taskId: string;
  sessionKey: string;
  /**
   * The id of the turn's `turn.started` event. A report takes the record for the turn the log
   * holds open only when the two are the same event, so a row a failed delete left behind is
   * never read as the next turn of that conversation.
   */
  startedEvent: string;
  /** The runner that is running the turn: the owner of the task's lease (`leaseOwner`). */
  runner: string;
  /**
   * When the runner started the turn, and when it last wrote this row. Both come from the
   * caller's clock, the machine's, as a turn's `durationMs` does: the store's clock may be a
   * test's or a fixture's, and recording a turn must not move the times of the task's events.
   */
  startedAt: number;
  updatedAt: number;
  toolCalls: LiveToolCall[];
  /**
   * The ids of the `message.sent` the agent has in this turn: those its prompt carried and those it
   * took since. `message.delivered` says so only once the turn is committed. Absent for none.
   */
  messages?: string[];
  /** The newest thoughts of the turn. Absent for none. */
  thoughts?: LiveThought[];
}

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
   * task list or list of gates. Lowercase letters, digits and `-`.
   */
  area?: string;
}

/** How long a write waits for another process's writer by default (`StoreOptions.busyTimeoutMs`). */
const DEFAULT_BUSY_TIMEOUT_MS = 5000;

/** Texts up to this many bytes stay inline in events; longer ones go to a blob file. */
export const INLINE_TEXT_LIMIT = 2048;
const EXCERPT = 400;

type Row = Record<string, SQLOutputValue>;

const str = (v: unknown): string => String(v);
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
  // When the next run of a waiting command stage is due (`x-ofs.run.retry`), so that a process
  // that starts in the middle of a wait finds it without reading the task's log.
  `
  ALTER TABLE tasks ADD COLUMN retry_due_at INTEGER;
  `,
  // The delegate that answered a gate for a person, when one did (`ofs answer --as`, 331).
  // `answered_by` holds the kind (`human` or `delegate`); this column holds the delegate's name.
  `
  ALTER TABLE gates ADD COLUMN delegate TEXT;
  `,
  // The resolution a person recorded for a task they finished by hand (`ofs resolve`,
  // 335): the JSON of the last `task.resolved`, cleared again by a `task.retried`.
  `
  ALTER TABLE tasks ADD COLUMN resolved TEXT;
  `,
  // What the queue and the lists ask of a task, from its `task.created` and its last
  // `task.renamed`. `ends_to_check` is working data of `ofs start`: the ended tasks whose
  // `x-ofs.finally` steps nobody has found done yet, with the event of the end. A store from
  // before it has every ended task there, and the next runner looks at each of them once.
  `
  ALTER TABLE tasks ADD COLUMN ticket TEXT;
  ALTER TABLE tasks ADD COLUMN name TEXT;
  ALTER TABLE tasks ADD COLUMN stand_in INTEGER;
  ALTER TABLE tasks ADD COLUMN started_by TEXT;
  ALTER TABLE tasks ADD COLUMN factory_source TEXT;
  UPDATE tasks SET (ticket, name, stand_in, started_by, factory_source) = (
    SELECT json_extract(body, '$.payload.ticket'),
           json_extract(body, '$.payload.name'),
           CASE json_extract(body, '$.payload.nameFrom') WHEN 'derived' THEN 1 END,
           json_extract(body, '$.payload.trigger'),
           json_extract(body, '$.payload.factorySource')
      FROM events WHERE task_id = tasks.id AND type = 'task.created' ORDER BY seq LIMIT 1);
  UPDATE tasks SET stand_in = NULL, name = (
    SELECT json_extract(body, '$.payload.name')
      FROM events WHERE task_id = tasks.id AND type = 'task.renamed' ORDER BY seq DESC LIMIT 1)
    WHERE id IN (SELECT task_id FROM events WHERE type = 'task.renamed');
  CREATE INDEX tasks_by_ticket ON tasks (ticket);
  CREATE INDEX tasks_by_status ON tasks (status, created_at);
  CREATE INDEX tasks_by_automation ON tasks (json_extract(started_by, '$.automation'));

  CREATE TABLE ends_to_check (
    task_id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL
  );
  INSERT INTO ends_to_check
    SELECT task_id, MAX(seq) FROM events
     WHERE type IN ('task.completed', 'task.failed', 'task.cancelled')
       AND task_id IN (SELECT id FROM tasks WHERE status IN ('completed', 'failed', 'cancelled'))
     GROUP BY task_id;
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/**
 * The turn each runner is running right now, with the tool calls it has reported so far, so that
 * `ofs show <task> --times` made by another process can split a turn that has not ended
 * (394). It is **not** a migration and does not raise `SCHEMA_VERSION`: it holds no
 * state of a task, nothing is rebuilt from it, and a store without it reads exactly as before.
 * Were it a migration, every store on the machine would be a version behind until a writable
 * command opened it, and the control room, which opens stores read-only, would show no task at
 * all in the meantime. A writable open creates it; a read-only open of a store this runtime has
 * never written finds no table and reports no running turn (`liveTurns`).
 */
const LIVE_TURNS_TABLE = `
  CREATE TABLE IF NOT EXISTS live_turns (
    task_id TEXT NOT NULL,
    session_key TEXT NOT NULL,
    started_event TEXT NOT NULL,
    runner TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    tool_calls TEXT NOT NULL,
    messages TEXT,
    thoughts TEXT,
    PRIMARY KEY (task_id, session_key)
  );
`;

/**
 * The factory's poll log (docs/execution.md, "Poll triggers"): when `ofs start` first saw each
 * poll trigger, the polls it ran, and the reason each item still refused was last logged with.
 * Outside the migrations for the reason `LIVE_TURNS_TABLE` gives: it holds no state of a task and
 * nothing of a task is rebuilt from it, so a store without it (one a runtime before poll triggers
 * wrote, opened read-only) reads as one with no poll. A poll's record is working data: it is
 * never changed, and `recordPoll` removes the old ones (`PollKeep`), so the trigger that once
 * kept rows from being deleted is dropped. Which keys a trigger has started a task for is not
 * kept here: it is on the row of each task (`Store.startedBy`).
 */
const POLL_TABLES = `
  CREATE TABLE IF NOT EXISTS trigger_armed (
    automation TEXT PRIMARY KEY,
    at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS trigger_polls (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    automation TEXT NOT NULL,
    at INTEGER NOT NULL,
    body TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS trigger_polls_by_automation ON trigger_polls (automation, seq);
  CREATE TRIGGER IF NOT EXISTS trigger_polls_no_update BEFORE UPDATE ON trigger_polls
    BEGIN SELECT RAISE(ABORT, 'a poll record is never changed'); END;
  DROP TRIGGER IF EXISTS trigger_polls_no_delete;
  CREATE TABLE IF NOT EXISTS trigger_claim_ends (
    task_id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS trigger_claimant (
    id TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS trigger_refusals (
    automation TEXT NOT NULL,
    key TEXT NOT NULL,
    reason TEXT NOT NULL,
    PRIMARY KEY (automation, key)
  );
`;

const DAY_MS = 86_400_000;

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

/** Which events `Store.rawEvents` reads. */
interface RawEventsOptions {
  afterSeq?: number;
  types?: readonly string[];
}

/** How many events of a log `Store.rawEvents` has in memory at a time. */
const EVENT_PAGE = 500;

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
  /** The schedules and the requests to run an automation now (`automation-state.ts`). */
  readonly automations: AutomationState;
  /** What was said of the commits of this factory (`commit-marks.ts`). */
  readonly commitMarks: CommitMarks;
  /** The tasks that are planned and not started, and every change of them (`queue-record.ts`). */
  readonly queue: QueueRecord;
  /** The tasks a person paused or stopped (`pause-record.ts`). */
  readonly pauses: PauseRecord;
  /** The agents of this machine that are at a usage limit (`agent-limits.ts`). */
  readonly agentLimits: AgentLimits;
  readonly now: () => number;
  /** True when opened with `openReadOnly`: every write method throws. */
  readonly readOnly: boolean;
  private readonly db: DatabaseSync;
  /** The busy timeout the connection was opened with, restored after a write that may not wait. */
  private readonly busyTimeoutMs: number;
  private depth = 0;

  private constructor(
    paths: FactoryPaths,
    db: DatabaseSync,
    now: () => number,
    readOnly = false,
    busyTimeoutMs = DEFAULT_BUSY_TIMEOUT_MS,
  ) {
    this.paths = paths;
    this.db = db;
    this.busyTimeoutMs = busyTimeoutMs;
    this.now = now;
    this.readOnly = readOnly;
    this.automations = new AutomationState(db, () => this.assertWritable());
    this.commitMarks = new CommitMarks(db, () => this.assertWritable());
    this.queue = new QueueRecord(db, () => this.assertWritable());
    this.pauses = new PauseRecord(db, parse<TaskPause>);
    const machine = join(paths.home, "runtime.db");
    this.agentLimits = new AgentLimits(machine, { now, readOnly });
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
    const busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
    const db = new DatabaseSync(paths.stateDb, { timeout: busyTimeoutMs });
    const store = new Store(
      paths,
      db,
      options.now ?? Date.now,
      false,
      busyTimeoutMs,
    );
    try {
      db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
      store.migrate();
      // Outside the migrations on purpose: see `LIVE_TURNS_TABLE`.
      db.exec(LIVE_TURNS_TABLE);
      store.addLiveColumns();
      const seedRefusals = !store.hasPollTable("trigger_refusals");
      db.exec(POLL_TABLES);
      db.exec(AUTOMATION_TABLES);
      db.exec(COMMIT_MARK_TABLE);
      db.exec(QUEUE_RECORD_TABLES);
      db.exec(PAUSE_TABLE);
      if (seedRefusals) store.seedRefusals();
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
    const busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
    const db = new DatabaseSync(paths.stateDb, {
      readOnly: true,
      timeout: busyTimeoutMs,
    });
    try {
      const table = db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'",
        )
        .get();
      const row = table
        ? db.prepare("SELECT version FROM schema_version").get()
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
    return new Store(paths, db, options.now ?? Date.now, true, busyTimeoutMs);
  }

  get factoryId(): string {
    return this.paths.id;
  }

  get blobDir(): string {
    return join(this.paths.dir, "blobs");
  }

  close(): void {
    this.agentLimits.close();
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
      const row = this.db.prepare("SELECT version FROM schema_version").get();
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

  /**
   * The table of an earlier runtime has no column for the messages of a turn, or for its thoughts.
   * An earlier runtime names the columns it writes, so it goes on writing to the table with more.
   */
  private addLiveColumns(): void {
    const missing = () =>
      ["messages", "thoughts"].filter(
        (name) =>
          this.db
            .prepare(
              "SELECT 1 FROM pragma_table_info('live_turns') WHERE name = ?",
            )
            .get(name) === undefined,
      );
    if (missing().length === 0) return;
    // Looked at again inside: another process may be opening the store at this moment.
    this.transaction(() => {
      for (const name of missing())
        this.db.exec(`ALTER TABLE live_turns ADD COLUMN ${name} TEXT`);
    });
  }

  schemaVersion(): number {
    const row = this.db.prepare("SELECT version FROM schema_version").get();
    return row ? num(row["version"]) : 0;
  }

  private checkIdentity(name: string): void {
    this.transaction(() => {
      const row = this.db
        .prepare("SELECT value FROM meta WHERE key = 'factory_id'")
        .get();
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

  /**
   * Runs `fn` with one consistent read of the database (`BEGIN DEFERRED`, which WAL serves from
   * one snapshot), so that two reads of a running task cannot disagree: a report that read the
   * turn a runner is running and then the task's log would otherwise be able to see the record of
   * one turn beside the `turn.started` of the next. Writes nothing, and works on a store opened
   * read-only. `fn` must be synchronous, as in `transaction`; nested calls join the outer one.
   */
  snapshot<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.db.exec("BEGIN DEFERRED");
    this.depth += 1;
    try {
      const result = fn();
      if (result instanceof Promise)
        throw new Error("store snapshots must be synchronous");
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
  putText(
    text: string,
    options: { blob?: boolean; mode?: number } = {},
  ): TextRef {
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
      writeFileSync(tmp, bytes, { mode: options.mode ?? 0o666 });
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
        const seq = num(last.get()?.["seq"]) + 1;
        const context = { ...base, ...e.context };
        const about: Partial<Omit<EventContext, "runId">> = {};
        for (const key of ["stage", "worker", "adapter", "model"] as const) {
          if (context[key] !== undefined) about[key] = context[key];
        }
        if (context.reasoning !== undefined)
          about.reasoning = context.reasoning;
        // SAFETY: `e` is a NewEvent, so its type and payload belong together; the envelope
        // around them is the one every OfsEvent has.
        const event = {
          schemaVersion: EVENT_SCHEMA_VERSION,
          id: shortId("e", 10),
          seq,
          time,
          factoryId: this.factoryId,
          taskId,
          runId: context.runId,
          ...about,
          type: e.type,
          payload: e.payload,
        } as OfsEvent;
        insert.run(seq, event.id, taskId, e.type, JSON.stringify(event));
        projectEvent(this.db, event, at);
        written.push(event);
      }
      return written;
    });
  }

  /** Every event of a task, in log order. */
  events(taskId: string): OfsEvent[] {
    const rows = this.db
      .prepare("SELECT seq, body FROM events WHERE task_id = ? ORDER BY seq")
      .all(taskId);
    return rows.map((r) => parse<OfsEvent>(r["body"]));
  }

  /** The task's events of the given types only, in log order. */
  eventsOf<T extends EventType>(
    taskId: string,
    types: readonly T[],
  ): Array<EventOf<T>> {
    return this.rawTaskEvents(taskId, { types }).map((r) =>
      parse<EventOf<T>>(r.body),
    );
  }

  /** Every event of these types in the factory's log, of all its tasks, in log order. */
  factoryEventsOf<T extends EventType>(types: readonly T[]): Array<EventOf<T>> {
    return Array.from(this.rawEvents({ types }), (r) =>
      parse<EventOf<T>>(r.body),
    );
  }

  /**
   * Whether this factory's log holds an event of `type` whose stored JSON holds `text`. One row
   * at most is read, so a check over a whole factory costs the same on a log of any size
   * (`ofs doctor` asks whether any task of the factory was started with `--onto`).
   */
  anyEventWith(type: EventType, text: string): boolean {
    const row = this.db
      .prepare(
        "SELECT 1 AS hit FROM events WHERE type = ? AND body LIKE ? LIMIT 1",
      )
      .get(type, `%${text}%`);
    return row !== undefined;
  }

  /** The sequence number of the task's last event of `type` (0 when it has none). */
  lastSeqOf(taskId: string, type: EventType): number {
    return num(
      this.db
        .prepare(
          "SELECT COALESCE(MAX(seq), 0) AS seq FROM events WHERE task_id = ? AND type = ?",
        )
        .get(taskId, type)?.["seq"],
    );
  }

  /** The whole log of this factory, in order. */
  allEvents(): OfsEvent[] {
    const rows = this.db.prepare("SELECT body FROM events ORDER BY seq").all();
    return rows.map((r) => parse<OfsEvent>(r["body"]));
  }

  /** The highest sequence number of this factory's log (0 when empty). */
  maxSeq(): number {
    return num(
      this.db
        .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events")
        .get()?.["seq"],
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
      .all(taskId, options.afterSeq ?? 0, ...types, options.limit ?? -1);
    return rows.map(rawRow);
  }

  /** The newest event of one task, as stored; undefined for a task without any. */
  lastRawTaskEvent(taskId: string): RawEventRow | undefined {
    const row = this.db
      .prepare(
        "SELECT seq, task_id, type, body FROM events WHERE task_id = ? ORDER BY seq DESC LIMIT 1",
      )
      .get(taskId);
    return row ? rawRow(row) : undefined;
  }

  /**
   * Events of the whole factory after `afterSeq`, optionally only of `types`, as stored. With a
   * `limit` they are a list. Without one they are read in pages while they are looped over, so
   * that a long log is never in memory at once, and end with the last event the log held when the
   * loop began: one appended meanwhile is for the next read.
   */
  rawEvents(options: RawEventsOptions & { limit: number }): RawEventRow[];
  rawEvents(options?: RawEventsOptions): Iterable<RawEventRow>;
  rawEvents({
    limit,
    ...from
  }: RawEventsOptions & { limit?: number } = {}): Iterable<RawEventRow> {
    return limit === undefined
      ? this.pagesOfEvents(from)
      : this.pageOfEvents(from, this.maxSeq(), limit).map(rawRow);
  }

  private *pagesOfEvents(from: RawEventsOptions): Generator<RawEventRow, void> {
    const to = this.maxSeq();
    let after = from.afterSeq ?? 0;
    while (after < to) {
      const page = this.pageOfEvents(
        { ...from, afterSeq: after },
        to,
        EVENT_PAGE,
      );
      after = page.length < EVENT_PAGE ? to : num(page.at(-1)?.["seq"]);
      // Each is made when it is asked for. Made a page at a time, a collection in the middle finds
      // them all in use; V8 then took every later one for long-lived, and some 200 MB of bodies
      // stood until a full collection (one start in fifteen).
      for (const row of page) yield rawRow(row);
    }
  }

  /** At most `limit` of the events up to `to`, in log order. */
  private pageOfEvents(
    { afterSeq = 0, types = [] }: RawEventsOptions,
    to: number,
    limit: number,
  ): Row[] {
    const where =
      types.length > 0
        ? ` AND type IN (${types.map(() => "?").join(", ")})`
        : "";
    return this.db
      .prepare(
        `SELECT seq, task_id, type, body FROM events WHERE seq > ? AND seq <= ?${where} ORDER BY seq LIMIT ?`,
      )
      .all(afterSeq, to, ...types, limit);
  }

  /** One event by id, as stored. */
  rawEvent(id: string): RawEventRow | undefined {
    const row = this.db
      .prepare("SELECT seq, task_id, type, body FROM events WHERE id = ?")
      .get(id);
    return row ? rawRow(row) : undefined;
  }

  /**
   * Sequence numbers from `from` to `to` (both included) that no event row holds: rows deleted
   * from the append-only log. The numbering is per factory, so a gap found between two events of
   * one task may be a row of another task of the same factory.
   */
  missingSeq(from: number, to: number): number[] {
    const rows = this.db
      .prepare(
        "SELECT seq FROM events WHERE seq >= ? AND seq <= ? ORDER BY seq",
      )
      .all(from, to);
    const missing: number[] = [];
    let expected = from;
    for (const row of rows) {
      const seq = num(row["seq"]);
      for (; expected < seq; expected += 1) missing.push(expected);
      expected = seq + 1;
    }
    for (; expected <= to; expected += 1) missing.push(expected);
    return missing;
  }

  /** Number of events of one task. */
  countTaskEvents(taskId: string): number {
    return num(
      this.db
        .prepare("SELECT COUNT(*) AS n FROM events WHERE task_id = ?")
        .get(taskId)?.["n"],
    );
  }

  /** Tasks per status. */
  countTasksByStatus(): Record<string, number> {
    const rows = this.db
      .prepare("SELECT status, COUNT(*) AS n FROM tasks GROUP BY status")
      .all();
    return Object.fromEntries(rows.map((r) => [str(r["status"]), num(r["n"])]));
  }

  private assertWritable(): void {
    if (this.readOnly) throw new Error("this state store is open read-only");
  }

  // -------------------------------------------------------------------------
  // Reads (caches of the log)
  // -------------------------------------------------------------------------

  getTask(id: string): TaskRecord | undefined {
    const row = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
    return row ? taskFromRow(row) : undefined;
  }

  /** Tasks in creation order; `since` keeps those created then or later, in clock ms. */
  listTasks(
    filter: {
      status?: TaskStatus | undefined;
      ticket?: string | undefined;
      since?: number;
    } = {},
  ): TaskRecord[] {
    const { sql, values } = whereOf([
      ["status = ?", filter.status],
      ["ticket = ?", filter.ticket],
      ["created_at >= ?", filter.since],
    ]);
    return this.db
      .prepare(`SELECT * FROM tasks ${sql} ORDER BY rowid`)
      .all(...values)
      .map(taskFromRow);
  }

  /**
   * The tasks a runner has to look at, in creation order: those that have not ended, and the ended
   * ones that may still owe steps of their end (`settleEnds`).
   */
  tasksToLookAt(): TaskRecord[] {
    return this.db
      .prepare(
        `SELECT * FROM tasks WHERE status IN (${OPEN_STATUSES.map(() => "?").join(", ")})
            OR id IN (SELECT task_id FROM ends_to_check) ORDER BY rowid`,
      )
      .all(...OPEN_STATUSES)
      .map(taskFromRow);
  }

  /**
   * Keeps that the ends of these tasks up to event `seq` owe no step, so that no runner looks at
   * them again. An end the task reached after that event stays to be looked at.
   */
  settleEnds(taskIds: readonly string[], seq: number): void {
    this.transaction(() => {
      const settle = this.db.prepare(
        "DELETE FROM ends_to_check WHERE task_id = ? AND seq <= ?",
      );
      for (const id of taskIds) settle.run(id, seq);
    });
  }

  /** The tasks `automation` started, whatever became of them, in creation order. */
  startedBy(automation: string): StartedTask[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks
          WHERE json_extract(started_by, '$.automation') = ? ORDER BY rowid`,
      )
      .all(automation);
    return rows
      .map(taskFromRow)
      .flatMap(({ id, status, ticket, trigger }) =>
        trigger === undefined ? [] : [{ id, status, ticket, trigger }],
      );
  }

  getPosition(taskId: string): Position {
    const row = this.db
      .prepare("SELECT position FROM tasks WHERE id = ?")
      .get(taskId);
    if (!row) throw new Error(`unknown task ${taskId}`);
    return parse<Position>(row["position"]);
  }

  visitCount(taskId: string, stage: string): number {
    const row = this.db
      .prepare("SELECT count FROM visits WHERE task_id = ? AND stage = ?")
      .get(taskId, stage);
    return row ? num(row["count"]) : 0;
  }

  visits(taskId: string): Record<string, number> {
    const rows = this.db
      .prepare(
        "SELECT stage, count FROM visits WHERE task_id = ? ORDER BY stage",
      )
      .all(taskId);
    return Object.fromEntries(
      rows.map((r) => [str(r["stage"]), num(r["count"])]),
    );
  }

  outputs(taskId: string): Record<string, { visit: number; outputs: Json }> {
    const rows = this.db
      .prepare(
        "SELECT stage, visit, outputs FROM stage_outputs WHERE task_id = ? ORDER BY stage",
      )
      .all(taskId);
    return Object.fromEntries(
      rows.map((r) => [
        str(r["stage"]),
        { visit: num(r["visit"]), outputs: parse<Json>(r["outputs"]) },
      ]),
    );
  }

  getGate(id: string): GateRecord | undefined {
    const row = this.db.prepare("SELECT * FROM gates WHERE id = ?").get(id);
    return row ? gateFromRow(row) : undefined;
  }

  /** Gates in the order they were opened. */
  listGates(
    filter: { taskId?: string; status?: "open" | "answered" } = {},
  ): GateRecord[] {
    const { sql, values } = whereOf([
      ["task_id = ?", filter.taskId],
      ["status = ?", filter.status],
    ]);
    return this.db
      .prepare(`SELECT * FROM gates ${sql} ORDER BY rowid`)
      .all(...values)
      .map(gateFromRow);
  }

  /** The task's state as cached in the tables (compare with `rebuildTaskState(store.events(id))`). */
  taskState(taskId: string): TaskState | undefined {
    const task = this.getTask(taskId);
    if (!task) return undefined;
    const state: TaskState = {
      taskId,
      request: task.request,
      status: task.status,
      ticket: task.ticket,
      name: task.name,
      standIn: task.standIn,
      trigger: task.trigger,
      factorySource: task.factorySource,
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
        if (g.delegate !== undefined) gate.delegate = g.delegate;
        if (g.channel !== undefined) gate.channel = g.channel;
        return gate;
      }),
      outputs: this.outputs(taskId),
    };
    if (task.entryStage !== undefined) state.entryStage = task.entryStage;
    if (task.failureReason !== undefined)
      state.failureReason = task.failureReason;
    if (task.result !== undefined) state.result = task.result;
    if (task.retryDueAt !== undefined) state.retryDueAt = task.retryDueAt;
    if (task.resolved !== undefined) state.resolved = task.resolved;
    const paused = this.pauses.of(taskId);
    if (paused !== undefined) state.paused = paused;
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
    const rows =
      sessionKey === undefined
        ? this.db
            .prepare("SELECT * FROM turns WHERE task_id = ? ORDER BY id")
            .all(taskId)
        : this.db
            .prepare(
              "SELECT * FROM turns WHERE task_id = ? AND session_key = ? ORDER BY id",
            )
            .all(taskId, sessionKey);
    return rows.map(turnFromRow);
  }

  // -------------------------------------------------------------------------
  // The turn running now (not part of the log; see `LiveTurnRecord`)
  // -------------------------------------------------------------------------

  /**
   * Records the turn the runner is running now, with the tool calls it has so far. Only the
   * **owner** of the task's lease writes: a runner that was paused past its lease and comes back
   * with a late tool call must not overwrite the record of the runner that took the task over.
   * Returns false when it did not write.
   *
   * Ownership, not an unexpired lease: the check reads no clock, because the store's clock is
   * injectable and counted (recording a turn must not move the times of a task's events), and a
   * runner whose lease has expired with no successor is still the runner of the task and still
   * records the truth about what it is doing. Whether that record is a *running* turn is decided
   * where a clock is at hand: in the report (`runningTurnOf`, 394).
   *
   * The write **never waits** for another process's writer: the busy timeout is zero for the
   * length of it, and a database another runner is writing to gives up at once and returns false.
   * A turn is the agent's work; the recording of it must not hold the runner's event loop, which
   * answers the agent's permission requests and reads whether the task was cancelled.
   */
  putLiveTurn(turn: LiveTurnRecord): boolean {
    this.assertWritable();
    this.db.exec("PRAGMA busy_timeout = 0");
    try {
      return this.transaction(() => {
        if (this.leaseOwner(turn.taskId)?.owner !== turn.runner) return false;
        this.db
          .prepare(
            `INSERT INTO live_turns (task_id, session_key, started_event, runner, started_at, updated_at, tool_calls, messages, thoughts)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (task_id, session_key) DO UPDATE SET started_event = excluded.started_event,
               runner = excluded.runner, started_at = excluded.started_at,
               updated_at = excluded.updated_at, tool_calls = excluded.tool_calls,
               messages = excluded.messages, thoughts = excluded.thoughts`,
          )
          .run(
            turn.taskId,
            turn.sessionKey,
            turn.startedEvent,
            turn.runner,
            turn.startedAt,
            turn.updatedAt,
            JSON.stringify(turn.toolCalls),
            turn.messages === undefined ? null : JSON.stringify(turn.messages),
            turn.thoughts === undefined ? null : JSON.stringify(turn.thoughts),
          );
        return true;
      });
    } catch {
      // Another process holds the writer: the next flush of the record tries again.
      return false;
    } finally {
      this.db.exec(`PRAGMA busy_timeout = ${this.busyTimeoutMs}`);
    }
  }

  /**
   * Forgets the turn this runner was running in this conversation: it has returned, however it
   * ended. A runner deletes only its own record, never the one of a runner that took the task
   * over while it was away.
   */
  clearLiveTurn(taskId: string, sessionKey: string, runner: string): void {
    this.assertWritable();
    this.db
      .prepare(
        "DELETE FROM live_turns WHERE task_id = ? AND session_key = ? AND runner = ?",
      )
      .run(taskId, sessionKey, runner);
  }

  /**
   * The turns of the task that no runner has finished writing, oldest start first. Empty for a
   * store this runtime has never opened writable, which has no such table (`LIVE_TURNS_TABLE`):
   * an older runtime's store reads as one with no runner at work, not as an error.
   */
  liveTurns(taskId: string): LiveTurnRecord[] {
    if (!this.hasLiveTurns()) return [];
    const rows = this.db
      .prepare(
        "SELECT * FROM live_turns WHERE task_id = ? ORDER BY started_at, session_key",
      )
      .all(taskId);
    return rows.map((r) => {
      const turn: LiveTurnRecord = {
        taskId: str(r["task_id"]),
        sessionKey: str(r["session_key"]),
        startedEvent: str(r["started_event"]),
        runner: str(r["runner"]),
        startedAt: num(r["started_at"]),
        updatedAt: num(r["updated_at"]),
        toolCalls: parse<LiveToolCall[]>(r["tool_calls"]),
      };
      // A store an earlier runtime wrote, opened read-only, has no such columns.
      const messages = r["messages"] ?? null;
      if (messages !== null) turn.messages = parse<string[]>(messages);
      const thoughts = r["thoughts"] ?? null;
      if (thoughts !== null) turn.thoughts = parse<LiveThought[]>(thoughts);
      return turn;
    });
  }

  /** When the record of each task's running turn was last written, in clock ms, by task. */
  liveTurnTimes(): Map<string, number> {
    if (!this.hasLiveTurns()) return new Map();
    const rows = this.db
      .prepare(
        "SELECT task_id, MAX(updated_at) AS at FROM live_turns GROUP BY task_id",
      )
      .all();
    return new Map(rows.map((r) => [str(r["task_id"]), num(r["at"])]));
  }

  /**
   * The newest tool calls of every turn a runner has under way at this moment, by task, newest
   * first and four at most: a list says what each agent does without a read of whole turns.
   */
  newestCalls(): Map<string, ToolCallRecord[]> {
    if (!this.hasLiveTurns()) return new Map();
    const rows = this.db
      .prepare(
        `SELECT live.task_id,
            json_extract(tool_calls, '$[#-1]', '$[#-2]', '$[#-3]', '$[#-4]') AS calls
           FROM live_turns AS live JOIN leases ON leases.task_id = live.task_id
            AND leases.owner = live.runner AND leases.expires_at > ?
          ORDER BY live.started_at, live.session_key`,
      )
      .all(this.now());
    return new Map(
      rows.map((r) => [
        str(r["task_id"]),
        parse<(ToolCallRecord | null)[]>(r["calls"]).filter(
          (call) => call !== null,
        ),
      ]),
    );
  }

  private hasLiveTurns(): boolean {
    return (
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'live_turns'",
        )
        .get() !== undefined
    );
  }

  // -------------------------------------------------------------------------
  // The poll log (`POLL_TABLES`)
  // -------------------------------------------------------------------------

  /** Whether a table of the poll log exists: a store opened read-only may have none. */
  private hasPollTable(name: string): boolean {
    return (
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        )
        .get(name) !== undefined
    );
  }

  private hasPollLog(): boolean {
    return this.hasPollTable("trigger_polls");
  }

  /**
   * When `ofs start` first saw the poll trigger of `automation`: recorded at `at` the first time
   * and kept, so a trigger that has never polled comes due on its schedule across restarts.
   */
  armTrigger(automation: string, at: number): number {
    this.assertWritable();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO trigger_armed (automation, at) VALUES (?, ?)",
      )
      .run(automation, at);
    return num(
      this.db
        .prepare("SELECT at FROM trigger_armed WHERE automation = ?")
        .get(automation)?.["at"],
    );
  }

  /**
   * Appends one poll to the poll log and, in the same transaction, removes the records of its
   * automation that are older than `keep.days` on the store's clock and not among its last
   * `keep.polls`. Nothing else is removed: no task, no event, no key.
   *
   * `refusals`, given for a poll that did not fail, are the items it refused, with the reason
   * last logged for each (`pollRefusals`): their rows are written, and the rows of the keys it
   * started are removed. A refusal's row does not share the records' lifetime: it stays until its
   * key starts a task, also while listings leave the item out.
   */
  recordPoll(
    poll: PollRecord,
    options: { keep: PollKeep; refusals?: ReadonlyMap<string, string> },
  ): void {
    this.assertWritable();
    const { keep } = options;
    const { automation } = poll;
    const at = Date.parse(poll.at);
    const before = this.now() - keep.days * DAY_MS;
    this.transaction(() => {
      this.db
        .prepare(
          "INSERT INTO trigger_polls (automation, at, body) VALUES (?, ?, ?)",
        )
        .run(automation, at, JSON.stringify(poll));
      this.db
        .prepare(
          `DELETE FROM trigger_polls WHERE automation = ? AND at < ? AND seq NOT IN
             (SELECT seq FROM trigger_polls WHERE automation = ? ORDER BY seq DESC LIMIT ?)`,
        )
        .run(automation, before, automation, keep.polls);
      if (options.refusals === undefined) return;
      this.writeRefusals(
        automation,
        options.refusals,
        poll.started.map((s) => s.key),
      );
    });
  }

  /** Writes the reasons of the items refused, and removes those of the keys `started`. */
  private writeRefusals(
    automation: string,
    refusals: ReadonlyMap<string, string>,
    started: readonly string[],
  ): void {
    const write = this.db.prepare(
      `INSERT INTO trigger_refusals (automation, key, reason) VALUES (?, ?, ?)
         ON CONFLICT (automation, key) DO UPDATE SET reason = excluded.reason`,
    );
    for (const [key, reason] of refusals) write.run(automation, key, reason);
    const remove = this.db.prepare(
      "DELETE FROM trigger_refusals WHERE automation = ? AND key = ?",
    );
    for (const key of started) remove.run(automation, key);
  }

  /**
   * Fills the refusals table the first time it is made, in a store whose poll records were
   * written before it: each item's last logged reason, unless a later poll started it. Read once,
   * when the store is upgraded; afterwards the reasons are read from the table alone.
   */
  private seedRefusals(): void {
    const last = new Map<string, Map<string, string>>();
    const rows = this.db
      .prepare("SELECT automation, body FROM trigger_polls ORDER BY seq")
      .all();
    for (const row of rows) {
      const automation = str(row["automation"]);
      const said = last.get(automation) ?? new Map<string, string>();
      last.set(automation, said);
      const poll = parse<PollRecord>(row["body"]);
      for (const r of poll.refused) said.set(r.key, r.reason);
      for (const s of poll.started) said.delete(s.key);
    }
    this.transaction(() => {
      for (const [automation, said] of last)
        this.writeRefusals(automation, said, []);
    });
  }

  /**
   * What tells this runtime's claims from another's with the same person's name: a random word
   * made the first time a claim is asked for and kept with the factory's state (the record).
   */
  claimantId(): string {
    this.assertWritable();
    return this.transaction(() => {
      const read = () =>
        this.db.prepare("SELECT id FROM trigger_claimant LIMIT 1").get();
      const held = read();
      if (held !== undefined) return str(held["id"]);
      this.db
        .prepare("INSERT INTO trigger_claimant (id) VALUES (?)")
        .run(shortId("r"));
      return str(read()?.["id"]);
    });
  }

  /** The word `claimantId` made, or undefined when no claim was ever asked for. Reads only. */
  claimant(): string | undefined {
    if (!this.hasPollTable("trigger_claimant")) return undefined;
    const held = this.db
      .prepare("SELECT id FROM trigger_claimant LIMIT 1")
      .get();
    return held === undefined ? undefined : str(held["id"]);
  }

  /**
   * How many polls of `automation` the log keeps that started at `since` (clock ms) or later, and
   * how many of them failed: counted by the database, no record is read. Reads only.
   */
  pollCounts(automation: string, since: number): PollCounts {
    if (!this.hasPollLog()) return { polls: 0, failed: 0 };
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS polls,
                COALESCE(SUM(json_extract(body, '$.result') = 'failed'), 0) AS failed
           FROM trigger_polls WHERE automation = ? AND at >= ?`,
      )
      .get(automation, since);
    return { polls: num(row?.["polls"]), failed: num(row?.["failed"]) };
  }

  /**
   * The end of the task its source has not been told yet: the sequence number of its last
   * `task.completed`, `task.failed`, `task.cancelled` or `task.resolved`, when that is newer than
   * the one `noteClaimEnd` kept. Undefined for a task that has no end or whose end was told.
   */
  claimEndOwed(taskId: string): number | undefined {
    const last = this.eventsOf(taskId, [
      "task.completed",
      "task.failed",
      "task.cancelled",
      "task.resolved",
    ]).at(-1)?.seq;
    if (last === undefined) return undefined;
    const told = this.db
      .prepare("SELECT seq FROM trigger_claim_ends WHERE task_id = ?")
      .get(taskId);
    return told !== undefined && Number(told["seq"]) >= last ? undefined : last;
  }

  /** Keeps that the task's end at `seq` was written back to its source (the record). */
  noteClaimEnd(taskId: string, seq: number): void {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO trigger_claim_ends (task_id, seq) VALUES (?, ?)
           ON CONFLICT (task_id) DO UPDATE SET seq = excluded.seq`,
      )
      .run(taskId, seq);
  }

  /**
   * The reason each of `keys` of `automation` still refused was last logged with, by key: one row
   * looked up per key a poll lists, whatever the number of polls or refused keys behind it.
   */
  pollRefusals(
    automation: string,
    keys: readonly string[],
  ): Map<string, string> {
    const said = new Map<string, string>();
    if (!this.hasPollTable("trigger_refusals")) return said;
    const read = this.db.prepare(
      "SELECT reason FROM trigger_refusals WHERE automation = ? AND key = ?",
    );
    for (const key of keys) {
      const row = read.get(automation, key);
      if (row !== undefined) said.set(key, str(row["reason"]));
    }
    return said;
  }

  /** The number of the newest poll recorded, of any automation (0 when none): one index lookup. */
  maxPollSeq(): number {
    if (!this.hasPollLog()) return 0;
    return num(
      this.db
        .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM trigger_polls")
        .get()?.["seq"],
    );
  }

  /** When the last poll of `automation` started, in clock ms; undefined when it never polled. */
  lastPollAt(automation: string): number | undefined {
    if (!this.hasPollLog()) return undefined;
    return optNum(
      this.db
        .prepare("SELECT MAX(at) AS at FROM trigger_polls WHERE automation = ?")
        .get(automation)?.["at"],
    );
  }

  /** When `ofs start` first saw the poll trigger of `automation`; undefined when it never did. Reads only. */
  armedAt(automation: string): number | undefined {
    if (!this.hasPollLog()) return undefined;
    return optNum(
      this.db
        .prepare("SELECT at FROM trigger_armed WHERE automation = ?")
        .get(automation)?.["at"],
    );
  }

  /** The last `limit` polls of `automation`, newest first, and how many it has in all. Reads only. */
  recentPolls(automation: string, limit: number): RecentPolls {
    if (!this.hasPollLog()) return { polls: [], total: 0 };
    const rows = this.db
      .prepare(
        "SELECT body FROM trigger_polls WHERE automation = ? ORDER BY seq DESC LIMIT ?",
      )
      .all(automation, limit);
    const total = num(
      this.db
        .prepare("SELECT COUNT(*) AS n FROM trigger_polls WHERE automation = ?")
        .get(automation)?.["n"],
    );
    return { polls: rows.map((r) => parse<PollRecord>(r["body"])), total };
  }

  /** The newest kept poll of `automation` that started a task, if one did. Reads only. */
  lastStartingPoll(automation: string): PollRecord | undefined {
    if (!this.hasPollLog()) return undefined;
    const row = this.db
      .prepare(
        `SELECT body FROM trigger_polls
          WHERE automation = ? AND json_array_length(json_extract(body, '$.started')) > 0
          ORDER BY seq DESC LIMIT 1`,
      )
      .get(automation);
    return row === undefined ? undefined : parse<PollRecord>(row["body"]);
  }

  /**
   * How many of `automation`'s newest kept polls failed in a row, and whether every kept poll
   * failed (then the run may be longer: older polls were removed). Reads only.
   */
  failedInRow(automation: string): FailedInRow {
    if (!this.hasPollLog()) return { polls: 0, everyKept: false };
    const rows = this.db
      .prepare(
        "SELECT body FROM trigger_polls WHERE automation = ? ORDER BY seq DESC",
      )
      .iterate(automation);
    let polls = 0;
    for (const row of rows) {
      if (parse<PollRecord>(row["body"]).result !== "failed")
        return { polls, everyKept: false };
      polls += 1;
    }
    return { polls, everyKept: polls > 0 };
  }

  /** The polls of the factory, or of one automation, oldest first. */
  polls(automation?: string): PollRecord[] {
    if (!this.hasPollLog()) return [];
    const rows =
      automation === undefined
        ? this.db.prepare("SELECT body FROM trigger_polls ORDER BY seq").all()
        : this.db
            .prepare(
              "SELECT body FROM trigger_polls WHERE automation = ? ORDER BY seq",
            )
            .all(automation);
    return rows.map((r) => parse<PollRecord>(r["body"]));
  }

  // -------------------------------------------------------------------------
  // Sessions (SessionTable)
  // -------------------------------------------------------------------------

  private getSession(sessionKey: string): SessionRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM sessions WHERE session_key = ?")
      .get(sessionKey);
    return row ? sessionFromRow(row) : undefined;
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
      .prepare("SELECT * FROM sessions ORDER BY session_key")
      .all();
    return rows.map(sessionFromRow);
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
        .get(taskId);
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
      .get(taskId);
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

/** The WHERE clause of the conditions that have a value, and their values; empty for none. */
function whereOf(
  conditions: ReadonlyArray<readonly [string, SQLInputValue | undefined]>,
) {
  const terms: string[] = [];
  const values: SQLInputValue[] = [];
  for (const [term, value] of conditions) {
    if (value === undefined) continue;
    terms.push(term);
    values.push(value);
  }
  return {
    sql: terms.length === 0 ? "" : `WHERE ${terms.join(" AND ")}`,
    values,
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

function sessionFromRow(r: Row): SessionRecord {
  return {
    sessionKey: str(r["session_key"]),
    adapter: str(r["adapter"]),
    sessionId: str(r["session_id"]),
    cwd: str(r["cwd"]),
    turns: num(r["turns"]),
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
  const ticket = optStr(r["ticket"]);
  if (ticket !== undefined) task.ticket = ticket;
  const name = optStr(r["name"]);
  if (name !== undefined) task.name = name;
  if (r["stand_in"] === 1) task.standIn = true;
  const trigger = optParse<TaskTrigger>(r["started_by"]);
  if (trigger !== undefined) task.trigger = trigger;
  const source = optParse<FactorySourceRecord>(r["factory_source"]);
  if (source !== undefined) task.factorySource = source;
  const entryStage = optStr(r["entry_stage"]);
  if (entryStage !== undefined) task.entryStage = entryStage;
  const failure = optStr(r["failure_reason"]);
  if (failure !== undefined) task.failureReason = failure;
  const due = optNum(r["retry_due_at"]);
  if (due !== undefined) task.retryDueAt = due;
  const resolved = optParse<TaskResolution>(r["resolved"]);
  if (resolved !== undefined) task.resolved = resolved;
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
  const delegate = optStr(r["delegate"]);
  if (delegate !== undefined) gate.delegate = delegate;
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
