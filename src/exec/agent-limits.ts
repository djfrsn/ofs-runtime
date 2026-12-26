/**
 * The agents of this machine that have reached a usage limit, one row each in
 * `$OFS_HOME/runtime.db` (docs/execution.md, "An agent at its usage limit"). Every task whose next
 * turn needs that agent waits on the one row, whatever factory it is of: when its time has come
 * one task tries, and its turn ends the wait for all or sets the next time. The row outlives the
 * runner, so a restart neither loses the wait nor starts the tries again.
 *
 * Reading makes nothing: without the file or the table no agent is at a limit.
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { AgentLimit } from "../model/agent-limit.js";

const MINUTE = 60_000;
/** After the time the agent gave: its clock and this one differ, and its limit resets no sooner. */
const MARGIN_MS = MINUTE;
/** The first wait for an agent that gave no time; each one after it is twice as long, up to the last. */
const FIRST_WAIT_MS = 5 * MINUTE;
const LONGEST_WAIT_MS = 60 * MINUTE;
/** No window of a limit is longer than a month: a time further off was misread. */
const FARTHEST_RESET_MS = 35 * 24 * 60 * MINUTE;
/** A task that tries and is heard of no more, because its runner died, keeps the others this long. */
const TRY_MS = 10 * MINUTE;

const TABLE = `
  CREATE TABLE IF NOT EXISTS agent_limits (
    agent TEXT PRIMARY KEY,
    what TEXT NOT NULL,
    since INTEGER NOT NULL,
    resets_at INTEGER,
    due_at INTEGER NOT NULL,
    tries INTEGER NOT NULL,
    trying TEXT,
    trying_until INTEGER
  )`;

const rowSchema = z.object({
  what: z.string(),
  since: z.number(),
  resets_at: z.number().nullable(),
  due_at: z.number(),
  tries: z.number(),
  trying: z.string().nullable(),
  trying_until: z.number().nullable(),
});

type Row = z.output<typeof rowSchema>;

/** An agent at its limit, and until when its tasks wait. */
export interface LimitWait {
  /** Which agent with which sign-in (`AgentDriver.limitKey`). */
  agent: string;
  /** Which limit, in words: `weekly limit`. */
  what: string;
  /** Clock ms at which the first turn was refused for it. */
  since: number;
  /** Clock ms at which the agent said it resets; absent when it did not say. */
  resetsAt?: number;
  /** Clock ms at which one task tries again. */
  dueAt: number;
  /** Whether a task is trying at this moment. */
  trying: boolean;
}

/** Whether a task may ask the agent: nothing is in the way, it is the one that tries, or it waits. */
export type LimitTurn = "free" | "try" | "wait";

/** Whether a task has the try, and its time to be heard of is not over. */
const isTrying = (row: Row, now: number): boolean =>
  row.trying !== null && (row.trying_until ?? 0) > now;

function waitOf(agent: string, row: Row, now: number): LimitWait {
  const { what, since, due_at: dueAt } = row;
  const trying = isTrying(row, now);
  const wait: LimitWait = { agent, what, since, dueAt, trying };
  if (row.resets_at !== null) wait.resetsAt = row.resets_at;
  return wait;
}

export class AgentLimits {
  private readonly file: string;
  private readonly now: () => number;
  private readonly readOnly: boolean;
  private db: DatabaseSync | undefined;

  constructor(file: string, options: { now: () => number; readOnly: boolean }) {
    this.file = file;
    this.now = options.now;
    this.readOnly = options.readOnly;
  }

  close(): void {
    this.db?.close();
    this.db = undefined;
  }

  /** Whether any agent of the machine is at a limit. */
  any(): boolean {
    const db = this.withTable();
    return (
      db?.prepare("SELECT 1 FROM agent_limits LIMIT 1").get() !== undefined
    );
  }

  /** The limit the agent is at; undefined while it takes turns. */
  standing(agent: string): LimitWait | undefined {
    const row = this.row(agent);
    return row && waitOf(agent, row, this.now());
  }

  /** What `take` would answer; changes nothing. */
  look(agent: string, taskId: string): LimitTurn {
    return this.turnOf(this.row(agent), taskId);
  }

  /** Whether the task may ask the agent now. Of the tasks that ask once it is time, one gets `try`. */
  take(agent: string, taskId: string): LimitTurn {
    const seen = this.look(agent, taskId);
    if (seen !== "try") return seen;
    return this.write((db) => {
      // Again, now that no other process can take it in between.
      const turn = this.look(agent, taskId);
      if (turn === "try")
        db.prepare(
          "UPDATE agent_limits SET trying = ?, trying_until = ? WHERE agent = ?",
        ).run(taskId, this.now() + TRY_MS, agent);
      return turn;
    });
  }

  /** The agent refused a turn of the task: how long everybody waits now. */
  reached(agent: string, limit: AgentLimit, taskId: string): LimitWait {
    return this.write((db) => {
      const before = this.row(agent);
      const now = this.now();
      const { resetsAt } = limit;
      const known =
        resetsAt !== undefined &&
        resetsAt > now &&
        resetsAt < now + FARTHEST_RESET_MS;
      // A turn that was under way when another task met the limit, or that a person asked for:
      // it says nothing new, so it must not put the next try off.
      if (before && !known && before.trying !== taskId)
        return waitOf(agent, before, now);
      const tries = known ? 0 : (before?.tries ?? 0) + 1;
      const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (tries - 1));
      const row: Row = {
        what: limit.what,
        since: before?.since ?? now,
        resets_at: known ? resetsAt : null,
        due_at: known ? resetsAt + MARGIN_MS : now + wait,
        tries,
        trying: null,
        trying_until: null,
      };
      db.prepare(
        `INSERT OR REPLACE INTO agent_limits
           (agent, what, since, resets_at, due_at, tries, trying, trying_until)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`,
      ).run(agent, row.what, row.since, row.resets_at, row.due_at, tries);
      return waitOf(agent, row, now);
    });
  }

  /** The agent took a turn: nobody waits for it any more. */
  over(agent: string): void {
    if (this.row(agent) === undefined) return;
    this.write((db) =>
      db.prepare("DELETE FROM agent_limits WHERE agent = ?").run(agent),
    );
  }

  /** The task's try ended without an answer to whether the limit is over: another one may try. */
  release(agent: string, taskId: string): void {
    if (this.row(agent)?.trying !== taskId) return;
    this.write((db) =>
      db
        .prepare(
          "UPDATE agent_limits SET trying = NULL, trying_until = NULL WHERE agent = ? AND trying = ?",
        )
        .run(agent, taskId),
    );
  }

  private turnOf(row: Row | undefined, taskId: string): LimitTurn {
    if (row === undefined) return "free";
    const now = this.now();
    if (row.due_at > now) return "wait";
    return isTrying(row, now) && row.trying !== taskId ? "wait" : "try";
  }

  /** The database, once a limit was written to it. */
  private withTable(): DatabaseSync | undefined {
    const db = this.open();
    const table = db
      ?.prepare("SELECT 1 FROM sqlite_master WHERE name = 'agent_limits'")
      .get();
    return table === undefined ? undefined : db;
  }

  private row(agent: string): Row | undefined {
    const row = this.withTable()
      ?.prepare("SELECT * FROM agent_limits WHERE agent = ?")
      .get(agent);
    return row && rowSchema.parse(row);
  }

  /** The database when there is one; `create` makes it, for the first limit of a home. */
  private open(create = false): DatabaseSync | undefined {
    if (this.db !== undefined) return this.db;
    if (!create && !existsSync(this.file)) return undefined;
    if (create) mkdirSync(dirname(this.file), { recursive: true });
    this.db = new DatabaseSync(this.file, {
      timeout: 5000,
      readOnly: this.readOnly,
    });
    return this.db;
  }

  private write<T>(change: (db: DatabaseSync) => T): T {
    const db = this.open(true);
    if (db === undefined || this.readOnly)
      throw new Error("the limits of the agents are open read-only");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(TABLE);
      const out = change(db);
      db.exec("COMMIT");
      return out;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}
