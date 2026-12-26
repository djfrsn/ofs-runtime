/**
 * What was said of the commits of a factory (`ofs mark`, docs/execution.md, "Marks"), whether a
 * task has it or not: a red one that names no task is kept here alone. A task's own marks are in
 * its log, and no state of a task is read from here, so like the poll log it is outside the
 * migrations: a store opened read-only that has no such table reads as one where nothing was said.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { PayloadMap } from "./events.js";

export const COMMIT_MARK_TABLE = `
  CREATE TABLE IF NOT EXISTS commit_marks (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    body TEXT NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS commit_marks_no_update BEFORE UPDATE ON commit_marks
    BEGIN SELECT RAISE(ABORT, 'what was said of a commit is never changed'); END;
  CREATE TRIGGER IF NOT EXISTS commit_marks_no_delete BEFORE DELETE ON commit_marks
    BEGIN SELECT RAISE(ABORT, 'what was said of a commit is never removed'); END;
`;

/** One thing said of a commit, and the tasks that got the mark by it. */
export type CommitMark = PayloadMap["mark.given"] & {
  /** The repository of the commit, as the factory names it. */
  repo: string;
  tasks: string[];
};

const Kept = z.custom<CommitMark>(
  (value) =>
    z
      .looseObject({
        mark: z.string(),
        result: z.enum(["green", "red"]),
        commit: z.string(),
        tasks: z.array(z.string()),
      })
      .safeParse(value).success,
);

export class CommitMarks {
  private readonly db: DatabaseSync;
  /** Throws for a store opened read-only. */
  private readonly assertWritable: () => void;

  constructor(db: DatabaseSync, assertWritable: () => void) {
    this.db = db;
    this.assertWritable = assertWritable;
  }

  add(said: CommitMark, at: number): void {
    this.assertWritable();
    this.db
      .prepare("INSERT INTO commit_marks (at, body) VALUES (?, ?)")
      .run(at, JSON.stringify(said));
  }

  /** The last `limit` of them, the newest first; `of` keeps those of one name and commit. */
  last(
    limit: number,
    of?: Pick<CommitMark, "mark" | "commit">,
  ): (CommitMark & { at: string })[] {
    const has = this.db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get("commit_marks");
    if (has === undefined) return [];
    return this.db
      .prepare(
        `SELECT at, body FROM commit_marks
           WHERE ? IS NULL
             OR (json_extract(body, '$.mark') = ? AND json_extract(body, '$.commit') = ?)
           ORDER BY seq DESC LIMIT ?`,
      )
      .all(of?.mark ?? null, of?.mark ?? null, of?.commit ?? null, limit)
      .map((row) => ({
        ...Kept.parse(JSON.parse(String(row["body"]))),
        at: new Date(Number(row["at"])).toISOString(),
      }));
  }
}
