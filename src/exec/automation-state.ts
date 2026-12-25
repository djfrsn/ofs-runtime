/**
 * What a factory's state keeps of its automations besides the poll log (docs/execution.md,
 * "Schedules that start a task"): from when the next time of each schedule is counted, and the
 * requests to run an automation now that no runner has taken yet. `Store.automations` is the way
 * to it. Like the poll log it holds no state of a task, and is outside the migrations: a store
 * opened read-only that no runtime of this version has written reads as one that holds neither.
 *
 * Each time that has come, and each request, is taken by a write that finds it as it was read, in
 * the transaction that creates the task: two runners, or one that is started again, start one.
 */
import type { DatabaseSync } from "node:sqlite";
import { type Actor, actorIn } from "./actor.js";

export const AUTOMATION_TABLES = `
  CREATE TABLE IF NOT EXISTS trigger_schedules (
    automation TEXT PRIMARY KEY,
    schedule TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS trigger_asks (
    automation TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL
  );
`;

/** A request to run an automation now, as it waits for a runner. */
export interface AutomationAsk {
  automation: string;
  /** When it was asked for, in clock ms. */
  at: number;
  /** Who asked; undefined only for a row this runtime cannot read. */
  actor: Actor | undefined;
}

/** The request that waits, and whether it is the one just made (else one waited already). */
interface AskKept {
  ask: AutomationAsk;
  kept: boolean;
}

/** A schedule as its automation writes it: the crons, one to a line. */
const asWritten = (schedule: readonly string[]) => schedule.join("\n");

function actorOf(text: unknown): Actor | undefined {
  try {
    return actorIn(JSON.parse(String(text)));
  } catch {
    return undefined;
  }
}

export class AutomationState {
  private readonly db: DatabaseSync;
  /** Throws for a store opened read-only. */
  private readonly assertWritable: () => void;

  constructor(db: DatabaseSync, assertWritable: () => void) {
    this.db = db;
    this.assertWritable = assertWritable;
  }

  private has(table: string): boolean {
    return (
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        )
        .get(table) !== undefined
    );
  }

  /**
   * From when the next time of the schedule is counted: when a runner first saw it as it is
   * written now, or last took a time of it. Undefined when none did. Reads only.
   */
  countedFrom(
    automation: string,
    schedule: readonly string[],
  ): number | undefined {
    if (!this.has("trigger_schedules")) return undefined;
    const row = this.db
      .prepare(
        "SELECT at FROM trigger_schedules WHERE automation = ? AND schedule = ?",
      )
      .get(automation, asWritten(schedule));
    return row === undefined ? undefined : Number(row["at"]);
  }

  /** Counts the times of a schedule that is new, or written anew, from `at`: none before it is due. */
  countFrom(automation: string, schedule: readonly string[], at: number): void {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO trigger_schedules (automation, schedule, at) VALUES (?, ?, ?)
           ON CONFLICT (automation) DO UPDATE SET schedule = excluded.schedule, at = excluded.at
           WHERE trigger_schedules.schedule <> excluded.schedule`,
      )
      .run(automation, asWritten(schedule), at);
  }

  /**
   * Forgets every schedule but those of `automations`: one that is switched off or gone, so that
   * the times that pass meanwhile are not late when it is back.
   */
  countOnly(automations: ReadonlySet<string>): void {
    const rows = this.db
      .prepare("SELECT automation FROM trigger_schedules")
      .all();
    for (const row of rows) {
      const automation = String(row["automation"]);
      if (automations.has(automation)) continue;
      this.assertWritable();
      this.db
        .prepare("DELETE FROM trigger_schedules WHERE automation = ?")
        .run(automation);
    }
  }

  /** The same for the polls (`Store.armTrigger`): forgets when each was first seen but `automations`. */
  armOnly(automations: ReadonlySet<string>): void {
    const rows = this.db.prepare("SELECT automation FROM trigger_armed").all();
    for (const row of rows) {
      const automation = String(row["automation"]);
      if (!automations.has(automation)) this.disarm(automation);
    }
  }

  private disarm(automation: string): void {
    this.assertWritable();
    this.db
      .prepare("DELETE FROM trigger_armed WHERE automation = ?")
      .run(automation);
  }

  /** Forgets from when one automation's times are counted: a runner counts from when it sees it. */
  forget(automation: string): void {
    this.disarm(automation);
    this.db
      .prepare("DELETE FROM trigger_schedules WHERE automation = ?")
      .run(automation);
  }

  /** Takes the time that came: counts on from `to` when it was counted from `from`; else false. */
  takeDue(automation: string, from: number, to: number): boolean {
    this.assertWritable();
    const { changes } = this.db
      .prepare(
        "UPDATE trigger_schedules SET at = ? WHERE automation = ? AND at = ?",
      )
      .run(to, automation, from);
    return changes === 1;
  }

  /**
   * Keeps a request to run the automation now, for a runner to take. One waits at most: another
   * one before it is taken changes nothing. Returns the one that waits, and whether it is this one.
   */
  ask(automation: string, at: number, actor: Actor): AskKept {
    this.assertWritable();
    const { changes } = this.db
      .prepare(
        "INSERT OR IGNORE INTO trigger_asks (automation, at, actor) VALUES (?, ?, ?)",
      )
      .run(automation, at, JSON.stringify(actor));
    const waiting = this.asks().find((one) => one.automation === automation);
    return {
      ask: waiting ?? { automation, at, actor },
      kept: changes === 1,
    };
  }

  /** The requests that no runner has taken yet, oldest first. Reads only. */
  asks(): AutomationAsk[] {
    if (!this.has("trigger_asks")) return [];
    return this.db
      .prepare(
        "SELECT automation, at, actor FROM trigger_asks ORDER BY at, automation",
      )
      .all()
      .map((row) => ({
        automation: String(row["automation"]),
        at: Number(row["at"]),
        actor: actorOf(row["actor"]),
      }));
  }

  /** Takes a request: false when another runner took it already. */
  takeAsk({ automation, at }: AutomationAsk): boolean {
    this.assertWritable();
    const { changes } = this.db
      .prepare("DELETE FROM trigger_asks WHERE automation = ? AND at = ?")
      .run(automation, at);
    return changes === 1;
  }
}
