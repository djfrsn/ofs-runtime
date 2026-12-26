/**
 * The queue of a factory as its store keeps it (docs/queue.md): the fields it has now, every change
 * of them, which agents' sessions write a draft at this moment, and since when each lane is owed a
 * slot. What the fields mean is in
 * `src/queue/`. No state of a task is read from here, so like the poll log it is outside the
 * migrations: a store opened read-only that has no such table reads as one with an empty queue.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Json } from "../model/types.js";
import { type Actor, actorIn } from "./actor.js";

export const QUEUE_RECORD_TABLES = `
  CREATE TABLE IF NOT EXISTS queue_fields (
    thing TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (thing, field)
  );
  CREATE TABLE IF NOT EXISTS queue_changes (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL,
    diffs TEXT NOT NULL,
    aside INTEGER NOT NULL,
    undoes INTEGER
  );
  CREATE TRIGGER IF NOT EXISTS queue_changes_no_update BEFORE UPDATE ON queue_changes
    BEGIN SELECT RAISE(ABORT, 'a change of the queue is never rewritten'); END;
  CREATE TRIGGER IF NOT EXISTS queue_changes_no_delete BEFORE DELETE ON queue_changes
    BEGIN SELECT RAISE(ABORT, 'a change of the queue is never removed'); END;
  CREATE TABLE IF NOT EXISTS queue_editing (
    draft TEXT NOT NULL,
    session TEXT NOT NULL,
    task TEXT,
    at INTEGER NOT NULL,
    PRIMARY KEY (draft, session)
  );
  CREATE TABLE IF NOT EXISTS queue_owed (
    lane TEXT PRIMARY KEY,
    since INTEGER NOT NULL
  );
`;

const diffSchema = z.object({
  /** `queue`, or a kind and a name: `task:X-search`, `lane:l-3k2m9q`, `draft:…`, `plan:…`. */
  thing: z.string(),
  field: z.string(),
  /** `null` where the field had, or has, no value of its own. */
  old: z.json(),
  new: z.json(),
});

/** One field a change gave another value. */
export type QueueDiff = z.infer<typeof diffSchema>;

export interface QueueField {
  thing: string;
  field: string;
  value: QueueDiff["new"];
  /** When it was last written. */
  at: number;
}

export interface NewQueueChange {
  actor: Actor;
  /** What was done, in one word (`src/queue/write.ts`). */
  kind: string;
  /** What was done, in a sentence. */
  summary: string;
  diffs: QueueDiff[];
  /** It says nothing of what is planned (a draft was seen, a task was found started): no write is refused for it. */
  aside: boolean;
  /** The change it took back. */
  undoes: number | null;
}

export interface QueueChange extends NewQueueChange {
  /** Its number, which is the version of the queue after it. */
  seq: number;
  at: number;
}

/** A session that writes a draft, and the task it wrote last. */
export interface QueueEditing {
  draft: string;
  session: string;
  task: string | null;
  at: number;
}

const parsed = z.string().transform((text): Json => JSON.parse(text));

const changeRow = z.object({
  seq: z.number(),
  at: z.number(),
  actor: parsed.pipe(
    z.json().transform((value, ctx): Actor => {
      const actor = actorIn(value);
      if (actor !== undefined) return actor;
      ctx.addIssue("not an actor");
      return z.NEVER;
    }),
  ),
  kind: z.string(),
  summary: z.string(),
  diffs: parsed.pipe(z.array(diffSchema)),
  aside: z.number().transform((aside) => aside === 1),
  undoes: z.number().nullable(),
});

const fieldRow = z.object({
  thing: z.string(),
  field: z.string(),
  value: parsed,
  at: z.number(),
});

const editingRow = z.object({
  draft: z.string(),
  session: z.string(),
  task: z.string().nullable(),
  at: z.number(),
});

export class QueueRecord {
  private readonly db: DatabaseSync;
  /** Throws for a store opened read-only. */
  private readonly assertWritable: () => void;

  constructor(db: DatabaseSync, assertWritable: () => void) {
    this.db = db;
    this.assertWritable = assertWritable;
  }

  private has(table = "queue_changes"): boolean {
    return (
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        )
        .get(table) !== undefined
    );
  }

  /** The number of the last change; 0 for a queue nobody wrote. */
  version(): number {
    if (!this.has()) return 0;
    const row = this.db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM queue_changes")
      .get();
    return Number(row?.["seq"]);
  }

  /** Every field, or those of one thing. */
  fields(thing?: string): QueueField[] {
    if (!this.has()) return [];
    return z
      .array(fieldRow)
      .parse(
        this.db
          .prepare(
            "SELECT thing, field, value, at FROM queue_fields WHERE ? IS NULL OR thing = ?",
          )
          .all(thing ?? null, thing ?? null),
      );
  }

  /** Since when each lane that is owed a slot is owed it (`src/queue/choose.ts`), by its id. */
  owed(): Map<string, number> {
    if (!this.has("queue_owed")) return new Map();
    return new Map(
      this.db
        .prepare("SELECT lane, since FROM queue_owed")
        .all()
        .map(({ lane, since }) => [String(lane), Number(since)]),
    );
  }

  /** Writes down which lanes are owed a slot now, inside the caller's transaction. */
  setOwed(lanes: ReadonlyMap<string, number>): void {
    this.assertWritable();
    this.db.exec("DELETE FROM queue_owed");
    const put = this.db.prepare(
      "INSERT INTO queue_owed (lane, since) VALUES (?, ?)",
    );
    for (const [lane, since] of lanes) put.run(lane, since);
  }

  /** Those after change `after`, oldest first. */
  changes(after = 0): QueueChange[] {
    if (!this.has()) return [];
    const rows = this.db
      .prepare("SELECT * FROM queue_changes WHERE seq > ? ORDER BY seq")
      .all(after);
    return z.array(changeRow).parse(rows);
  }

  change(seq: number): QueueChange | undefined {
    if (!this.has()) return undefined;
    const row = this.db
      .prepare("SELECT * FROM queue_changes WHERE seq = ?")
      .get(seq);
    return row === undefined ? undefined : changeRow.parse(row);
  }

  /** The change that took back change `seq`, if one did. */
  undoneBy(seq: number): number | undefined {
    const row = this.db
      .prepare("SELECT seq FROM queue_changes WHERE undoes = ?")
      .get(seq);
    return row === undefined ? undefined : Number(row["seq"]);
  }

  /** Writes a change and the fields it gives, inside the caller's transaction. */
  add(change: NewQueueChange, at: number): number {
    this.assertWritable();
    const { actor, kind, summary, diffs, aside, undoes } = change;
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO queue_changes (at, actor, kind, summary, diffs, aside, undoes)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        at,
        JSON.stringify(actor),
        kind,
        summary,
        JSON.stringify(diffs),
        aside ? 1 : 0,
        undoes,
      );
    const put = this.db.prepare(
      "REPLACE INTO queue_fields (thing, field, value, at) VALUES (?, ?, ?, ?)",
    );
    const drop = this.db.prepare(
      "DELETE FROM queue_fields WHERE thing = ? AND field = ?",
    );
    for (const { thing, field, new: value } of diffs)
      if (value === null) drop.run(thing, field);
      else put.run(thing, field, JSON.stringify(value), at);
    return Number(lastInsertRowid);
  }

  /** The sessions that wrote a draft after `since`. */
  editing(since: number): QueueEditing[] {
    if (!this.has()) return [];
    return z
      .array(editingRow)
      .parse(
        this.db
          .prepare(
            "SELECT * FROM queue_editing WHERE at > ? ORDER BY at, draft",
          )
          .all(since),
      );
  }

  /** Marks a draft as written by a session; what lapsed before `since` is removed. */
  mark({ draft, session, task, at }: QueueEditing, since: number): void {
    this.assertWritable();
    this.db.prepare("DELETE FROM queue_editing WHERE at <= ?").run(since);
    this.db
      .prepare(
        "REPLACE INTO queue_editing (draft, session, task, at) VALUES (?, ?, ?, ?)",
      )
      .run(draft, session, task, at);
  }

  /** Ends the mark of a session on a draft, or every mark on it. */
  unmark(draft: string, session?: string): void {
    this.assertWritable();
    this.db
      .prepare(
        "DELETE FROM queue_editing WHERE draft = ? AND (? IS NULL OR session = ?)",
      )
      .run(draft, session ?? null, session ?? null);
  }
}
