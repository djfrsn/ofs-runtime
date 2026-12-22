/**
 * Helpers for the tests of where a registered factory is read from (`factory-source*.test.ts`):
 * a git repository holding a factory, a machine with the fake agents, and the record as
 * `ofs show --json` prints it.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  parseJson,
  taskIdFrom,
  writeFactory,
  type CliRun,
} from "./helpers.js";
import { Verification } from "./verify-helpers.js";

export const REPORT = "Report what was done.";
export const EDITED = "Report what was done, in one line.";

const Source = z.object({
  source: z.enum(["worktree", "branch"]),
  branch: z.string().optional(),
  commit: z.string().optional(),
  fetchFailed: z.string().optional(),
  checkedOut: z.string().optional(),
  upstream: z.string().optional(),
  behind: z.number().optional(),
  dirty: z.boolean().optional(),
});

const Shown = z.object({
  status: z.string(),
  factoryDigest: z.string().optional(),
  factorySource: Source.optional(),
});

/** A repository holding a factory in `factory/`, committed on `main`. */
export function factoryRepo(dir: string, name: string): string {
  gitIn(dir, "init", "-q", "-b", "main");
  writeFactory(join(dir, "factory"), { name, repositories: [] });
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", "the factory");
  return dir;
}

/** Changes the `report` prompt of the factory in `repo`, and commits it when `message` is given. */
export function editReport(repo: string, message?: string): void {
  const file = join(repo, "factory", "factory.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace(REPORT, EDITED));
  if (message === undefined) return;
  gitIn(repo, "commit", "-q", "-am", message);
}

export interface Machine {
  home: string;
  name: string;
  run: (args: string[], cwd?: string) => Promise<CliRun>;
  /** The prompts the fake agents were given for the `report` stage. */
  reportPrompts: () => string[];
  show: (taskId: string) => Promise<z.infer<typeof Shown>>;
}

/** A machine with its own `OFS_HOME` (from `temp`), whose agents are the fake ones. */
export function machine(
  temp: (prefix: string) => string,
  prefix: string,
  name: string,
): Machine {
  const home = temp(`${prefix}-home`);
  const drivers = fakeDrivers();
  const run = (args: string[], cwd = home) =>
    cli(args, {
      home,
      cwd,
      driverFactory: drivers.factory,
      env: {},
      interactive: true,
    });
  return {
    home,
    name,
    run,
    reportPrompts: () =>
      drivers
        .calls()
        .filter((c) => c.meta.stage === "report")
        .map((c) => c.prompt),
    show: async (taskId) =>
      parseJson(Shown, (await run(["show", taskId, "--json"])).out),
  };
}

/** Starts a task, which stops at its `ship` gate. */
export async function started(
  m: Machine,
): Promise<{ taskId: string; gateId: string }> {
  const out = await m.run(["run", "a change", "--factory", m.name]);
  expect(out.code, out.err).toBe(0);
  return { taskId: taskIdFrom(out.out), gateId: gateIdFrom(out.out) };
}

export async function expectVerified(
  m: Machine,
  taskId: string,
): Promise<void> {
  const verified = parseJson(
    Verification,
    (await m.run(["verify", taskId, "--json"])).out,
  );
  expect(verified.differences).toEqual([]);
}

/** Registers the factory of `repo` on `m`, with the source flags given. */
export async function register(
  m: Machine,
  repo: string,
  ...flags: string[]
): Promise<CliRun> {
  return m.run(["register", join(repo, "factory"), ...flags]);
}

/**
 * Makes the commit `main` names in `repo` one whose files cannot be read: git loses the object of
 * its `factory/factory.yaml`, so its copy can be neither verified nor copied again.
 */
export function loseCommittedFactoryYaml(repo: string): void {
  const id = gitIn(repo, "rev-parse", "main:factory/factory.yaml");
  rmSync(join(repo, ".git", "objects", id.slice(0, 2), id.slice(2)));
}

/**
 * Writes `text` over the copy's file at `file` (from the copy's `tree/`), keeping its size: an
 * edit a check by size does not see.
 */
export function editKeepingSize(
  copy: string,
  file: string,
  text: string,
): void {
  const path = join(copy, "tree", ...file.split("/"));
  const size = readFileSync(path).length;
  expect(Buffer.byteLength(text)).toBe(size);
  writeFileSync(path, text);
}

/** Adds `file` (relative to the repository) to the index as `mode`, holding `text`, and commits it. */
export function commitEntry(
  repo: string,
  file: string,
  mode: string,
  text: string,
): void {
  const scratch = join(repo, ".git", "scratch-blob");
  writeFileSync(scratch, text);
  const blob = gitIn(repo, "hash-object", "-w", scratch);
  // Case kept as given, also on a file system that ignores it (two names may differ by case only).
  gitIn(
    repo,
    "-c",
    "core.ignorecase=false",
    "update-index",
    "--add",
    "--cacheinfo",
    `${mode},${blob},${file}`,
  );
  gitIn(repo, "commit", "-q", "-m", `add ${file}`);
}
