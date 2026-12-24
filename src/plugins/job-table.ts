/**
 * The jobs of plugins in a factory's extension store: for each the checkpoint it last returned,
 * when it was last started and how that ended (docs/plugins.md, "Jobs"). The steps that also touch
 * a plugin's records or its count of failures are those of `ExtensionStore`, in its transactions.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Json } from "../model/types.js";

export const JOBS_SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  plugin TEXT NOT NULL,
  job TEXT NOT NULL,
  checkpoint TEXT NOT NULL DEFAULT 'null',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  ms INTEGER,
  error TEXT,
  PRIMARY KEY (plugin, job)
);
`;

const jobRow = z.object({
  job: z.string(),
  checkpoint: z.string(),
  started_at: z.string(),
  ended_at: z.string().nullable(),
  ms: z.number().nullable(),
  error: z.string().nullable(),
});

/** What is kept of a job that was started at least once. */
export interface JobState {
  /** What it returned last, as it returned it; null before it returned anything. */
  checkpoint: Json;
  startedAt: string;
  /** Absent while it runs, and when its runner was stopped before it had answered. */
  endedAt?: string;
  /** How long it took to answer the last time it worked. */
  ms?: number;
  /** Why it failed, until it works again. */
  error?: string;
}

function stateOf(row: z.infer<typeof jobRow>): JobState {
  const state: JobState = {
    checkpoint: JSON.parse(row.checkpoint),
    startedAt: row.started_at,
  };
  if (row.ended_at !== null) state.endedAt = row.ended_at;
  if (row.ms !== null) state.ms = row.ms;
  if (row.error !== null) state.error = row.error;
  return state;
}

/** A run of a job that worked. */
export interface JobRun {
  readonly job: string;
  /** What it returned, as JSON. */
  readonly checkpoint: string;
  readonly at: string;
  readonly ms: number;
}

export class JobTable {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** The jobs of a plugin that were ever started, by their ids. */
  of(plugin: string): ReadonlyMap<string, JobState> {
    // A store from before jobs ran, that was only read since, has no such table.
    const made = this.db
      .prepare("SELECT 1 FROM sqlite_master WHERE name = 'jobs'")
      .get();
    if (made === undefined) return new Map();
    const rows = this.db
      .prepare("SELECT * FROM jobs WHERE plugin = ?")
      .all(plugin)
      .map((row) => jobRow.parse(row));
    return new Map(rows.map((row) => [row.job, stateOf(row)]));
  }

  /** Keeps that a job was started. Its checkpoint stays, and so does the error it is tried again for. */
  start(plugin: string, job: string, at: string): void {
    this.db
      .prepare(
        `INSERT INTO jobs (plugin, job, started_at) VALUES (?, ?, ?)
         ON CONFLICT (plugin, job) DO UPDATE SET
           started_at = excluded.started_at, ended_at = NULL`,
      )
      .run(plugin, job, at);
  }

  /** Keeps that a started job answered, and its checkpoint. */
  worked(plugin: string, run: JobRun): void {
    this.db
      .prepare(
        `UPDATE jobs SET checkpoint = ?, ended_at = ?, ms = ?, error = NULL
         WHERE plugin = ? AND job = ?`,
      )
      .run(run.checkpoint, run.at, run.ms, plugin, run.job);
  }

  /** Keeps that a started job failed; its checkpoint stays. */
  failed(plugin: string, run: { job: string; why: string; at: string }): void {
    this.db
      .prepare(
        "UPDATE jobs SET ended_at = ?, error = ? WHERE plugin = ? AND job = ?",
      )
      .run(run.at, run.why, plugin, run.job);
  }

  /** Forgets the failures of jobs the plugin declares no more: no run would ever clear them. */
  declared(plugin: string, jobs: readonly string[]): void {
    this.db
      .prepare(
        `UPDATE jobs SET error = NULL WHERE plugin = ? AND error IS NOT NULL
         AND job NOT IN (SELECT value FROM json_each(?))`,
      )
      .run(plugin, JSON.stringify(jobs));
  }

  purge(plugin: string): void {
    this.db.prepare("DELETE FROM jobs WHERE plugin = ?").run(plugin);
  }
}
