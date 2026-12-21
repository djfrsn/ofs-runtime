/**
 * Helpers of the ticket-key tests: the key the owner names a slice of the plan by, and the two
 * fixtures that write what only another version or an agent could write — a workspace manifest
 * naming another branch, and a `task.created` without the branch name this version records.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { tamper } from "./verify-helpers.js";

/** The key the owner names a slice of the plan by. */
export const KEY = "0.2.5-2";

/**
 * The workspace manifest as `src/registry/manifest.ts` writes it. Loose, so every other field of
 * an entry survives being written again.
 */
const Manifest = z.looseObject({
  repos: z.array(z.looseObject({ branch: z.string() })),
});

/**
 * Puts `branch` into every entry of the task's workspace manifest, as an agent that writes the
 * file could: it is in the task folder, one level above the agent's worktree (decision 235).
 */
export function setManifestBranch(taskDir: string, branch: string): void {
  const file = join(taskDir, ".ofs-workspace.json");
  const manifest = Manifest.parse(JSON.parse(readFileSync(file, "utf8")));
  for (const repo of manifest.repos) repo.branch = branch;
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * Rewrites the task's `task.created` as a version before this one wrote it: without the name of
 * the task's branch. The log is append-only, so the fixture drops the trigger that says so, edits
 * the one event and puts the trigger back — nothing the runtime does can write such an event, and
 * a task queued before the upgrade is exactly what this makes (decision D-key-3).
 */
export function dropBranchFromCreated(db: string, taskId: string): void {
  tamper(db, [
    "DROP TRIGGER events_no_update",
    // A task id is letters, digits and one dash, so it is safe inside the statement's quotes.
    `UPDATE events SET body = json_remove(body, '$.payload.branch')
       WHERE task_id = '${taskId}' AND type = 'task.created'`,
    `CREATE TRIGGER events_no_update BEFORE UPDATE ON events
       BEGIN SELECT RAISE(ABORT, 'the event log is append-only'); END`,
  ]);
}
