/**
 * Helpers of the ticket-key tests: the key the owner names a slice of the plan by, and the two
 * fixtures that write what only another version or an agent could write — a workspace manifest
 * naming another branch, and a `task.created` without the branch name this version records.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import { factoryPaths } from "../../src/exec/home.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  sampleRules,
  taskIdFrom,
  writeFactory,
  type CliRun,
} from "./helpers.js";
import { tamper, type Temp } from "./verify-helpers.js";

/** The key the owner names a slice of the plan by. */
export const KEY = "0.2.5-2";

/** A scratch home with one factory whose tasks wait at the `ship` gate. */
export interface Scratch {
  home: string;
  factory: string;
  /** The factory's folder, to change its files (what `ofs accept` accepts). */
  dir: string;
  run: (args: string[]) => Promise<CliRun>;
}

/** Registers that factory on a home of its own. The current directory is the home itself. */
export async function scratchHome(
  temp: Temp,
  prefix: string,
): Promise<Scratch> {
  const home = temp(`${prefix}-home`);
  const name = `${prefix}-factory`;
  const dir = writeFactory(temp(prefix), { name, repositories: [] });
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const drivers = fakeDrivers(sampleRules());
  return {
    home,
    factory: name,
    dir,
    run: (args) =>
      cli(args, { home, cwd: home, driverFactory: drivers.factory }),
  };
}

/** The `state.db` of the scratch factory, for a fixture that writes what no runtime writes. */
export function stateDbOf(s: Scratch): string {
  return factoryPaths({ name: s.factory, root: s.dir }, { OFS_HOME: s.home })
    .stateDb;
}

/** Starts a task with `--ticket key` (or without one) and returns its id. */
export async function startKeyed(
  s: Scratch,
  request: string,
  key?: string,
): Promise<string> {
  const args = ["run", request, "--factory", s.factory];
  if (key !== undefined) args.push("--ticket", key);
  const run = await s.run(args);
  expect(run.code, run.err).toBe(0);
  return taskIdFrom(run.out);
}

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
