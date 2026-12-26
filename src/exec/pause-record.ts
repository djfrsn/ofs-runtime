/**
 * The tasks a person paused or stopped (`ofs pause`, `ofs stop <task>`; docs/execution.md, "A paused
 * task"). A pause is no status: the task keeps the one it has and goes on from it. The log is the
 * truth; this table holds the pause that stands, written by `projection.ts` in the transaction of its
 * event, and `ofs verify` compares the two. It is outside the migrations, as `LIVE_TURNS_TABLE` in
 * `store.ts` is: a store opened read-only that has no such table has no paused task.
 */
import type { DatabaseSync } from "node:sqlite";
import type { EventOf, OfsEvent, PayloadMap } from "./events.js";

export const PAUSE_TABLE = `
  CREATE TABLE IF NOT EXISTS paused_tasks (
    task_id TEXT PRIMARY KEY,
    body TEXT NOT NULL
  );
`;

/** The pause that stands: what its event says, and when. */
export type TaskPause = PayloadMap["task.paused"] & { since: string };

/** The events that set or end a pause. A task that ended is not paused, whatever takes it up again. */
export const PAUSE_EVENTS: ReadonlySet<string> = new Set([
  "task.paused",
  "task.resumed",
  "task.completed",
  "task.failed",
  "task.cancelled",
]);

export const pauseOf = ({
  payload,
  time,
}: EventOf<"task.paused">): TaskPause => ({ ...payload, since: time });

/** Keeps what the event says of the task's pause; one that says nothing of it changes nothing. */
export function projectPause(db: DatabaseSync, event: OfsEvent): void {
  if (!PAUSE_EVENTS.has(event.type)) return;
  if (event.type === "task.paused")
    db.prepare("REPLACE INTO paused_tasks (task_id, body) VALUES (?, ?)").run(
      event.taskId,
      JSON.stringify(pauseOf(event)),
    );
  else
    db.prepare("DELETE FROM paused_tasks WHERE task_id = ?").run(event.taskId);
}

export class PauseRecord {
  private readonly db: DatabaseSync;
  private readonly parse: (body: unknown) => TaskPause;
  /** Looked for until it is there: another process may make it. */
  private hasTable = false;

  /** `parse` reads the column `body`, which only `projectPause` writes. */
  constructor(db: DatabaseSync, parse: (body: unknown) => TaskPause) {
    this.db = db;
    this.parse = parse;
  }

  private has(): boolean {
    this.hasTable ||=
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'paused_tasks'",
        )
        .get() !== undefined;
    return this.hasTable;
  }

  /** The pause that stands on the task; undefined for one nobody paused, and once it was resumed. */
  of(taskId: string): TaskPause | undefined {
    if (!this.has()) return undefined;
    const row = this.db
      .prepare("SELECT body FROM paused_tasks WHERE task_id = ?")
      .get(taskId);
    if (row === undefined) return undefined;
    return this.parse(row["body"]);
  }
}
