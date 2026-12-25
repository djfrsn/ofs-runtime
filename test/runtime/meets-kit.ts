/**
 * What the tests of `ofs meets` share: open tasks of a factory, each stopped at its gate with a
 * worktree in which it has changed nothing, and the work a test then puts there. `main` of the
 * checkout is the target, as `origin` was never fetched.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import { newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { addOrigin, copyRepo } from "../helpers/repo-template.js";
import {
  cli,
  type CliRun,
  fakeDrivers,
  gitIn,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp("file");

/** `lines.txt`: twelve lines, with those that `changed` names in place of their own. */
export const lines = (changed: Record<number, string> = {}): string =>
  Array.from(
    { length: 12 },
    (_, i) => `${changed[i + 1] ?? `line ${i + 1}`}\n`,
  ).join("");

const Report = z.looseObject({
  asked: z.string().optional(),
  landing: z
    .array(
      z.looseObject({
        repository: z.string(),
        commit: z.string().optional(),
        conflicts: z.array(z.string()),
        reason: z.string().optional(),
      }),
    )
    .optional(),
  tasks: z.array(
    z.looseObject({
      id: z.string(),
      repositories: z.array(
        z.object({
          repository: z.string(),
          target: z
            .object({ branch: z.string(), commit: z.string() })
            .optional(),
          state: z.string(),
          reason: z.string().optional(),
          uncommitted: z.boolean(),
          conflicts: z.array(z.string()),
          meets: z.array(
            z.object({ task: z.string(), files: z.array(z.string()) }),
          ),
          notCompared: z.array(z.string()),
          onceLanded: z.array(z.string()),
        }),
      ),
    }),
  ),
});
type Report = z.output<typeof Report>;
type Place = Report["tasks"][number]["repositories"][number];

export interface Open {
  /** The person's checkout, on `main`. */
  checkout: string;
  /** The ids of the open tasks, in the order they were started. */
  ids: string[];
  /** The worktree of the task started as number `n`, from 0. */
  tree: (n: number, repo?: string) => string;
  ofs: (args: string[], cwd?: string) => Promise<CliRun>;
  /** Records that the task started as number `n` was synced with a commit of `main`. */
  synced: (n: number, target: string) => Promise<void>;
  /** `ofs meets --json`, which has to succeed. */
  report: (commit?: string, cwd?: string) => Promise<Report>;
}

/** A factory's home, its checkouts and its files, in one folder. */
interface Machine {
  root: string;
  home: string;
  checkout: string;
  factory: Registered["factory"];
  /** The tasks started so far, by any test. */
  ids: string[];
  /** The folder as it was with no task, with one, and so on. */
  copies: string[];
}
type Registered = Awaited<ReturnType<typeof registerFactory>>;

/**
 * One for each set of repositories. Starting a task is most of what these tests do, and each starts
 * the same ones: so a task is started once, and a test gets the folder as it was with its number of
 * them, at the same path (as `keptStart` does). The tests run one after another.
 */
const machines = new Map<string, Machine>();

const COPY = { recursive: true, preserveTimestamps: true } as const;

/** Keeps the folder as it is with the tasks started so far. */
function keep(machine: Machine): void {
  const copy = join(temp("kept"), "copy");
  cpSync(machine.root, copy, COPY);
  machine.copies.push(copy);
}

/** A machine whose factory drives `repos`, with no task. */
async function newMachine(repos: readonly string[]): Promise<Machine> {
  const root = temp("machine");
  const under = (name: string) => {
    mkdirSync(join(root, name));
    return join(root, name);
  };
  const home = under("home");
  const folder = under("repo");
  const env = personEnv({ OFS_HOME: home });
  const checkouts: Record<string, string> = {};
  for (const name of repos) {
    const dir = copyRepo(join(folder, name), {
      "lines.txt": lines(),
      "other.txt": "other\n",
      // What the sample agent writes is there already, so its turn changes nothing.
      "change.txt": "ready\n",
    });
    addOrigin(dir, `git@github.com:acme-test/${name}.git`);
    checkouts[`acme-test/${name}`] = dir;
  }
  const files = writeFactory(under("factory"), {
    name: "meets-factory",
    repositories: repos.map((name) => ({ owner: "acme-test", name })),
  });
  const { factory } = await registerFactory(files, { env, checkouts });
  const checkout = join(folder, "app");
  const machine = { root, home, checkout, factory, ids: [], copies: [] };
  keep(machine);
  return machine;
}

/** `count` open tasks of a factory that drives `repos`; the first is the checkout. */
export async function openTasks(
  count: number,
  repos: readonly string[] = ["app"],
): Promise<Open> {
  const key = repos.join(" ");
  const machine = machines.get(key) ?? (await newMachine(repos));
  machines.set(key, machine);
  const { root, home, checkout, copies } = machine;
  const env = personEnv({ OFS_HOME: home });
  const { factory: driverFactory } = fakeDrivers();
  const ofs = (args: string[], cwd = checkout) =>
    cli(args, { home, cwd, driverFactory });
  const known = Math.min(count, machine.ids.length);
  remove(root);
  cpSync(present(copies[known], "a copy"), root, COPY);
  for (let n = known; n < count; n += 1) {
    const ran = await ofs(["run", `change ${n}`, "--ticket", `K-${n}`]);
    expect(ran.code, ran.err).toBe(0);
    machine.ids.push(taskIdFrom(ran.out));
    keep(machine);
  }
  const ids = machine.ids.slice(0, count);
  const spaces = join(home, "factories", machine.factory.id, "workspaces");
  return {
    checkout,
    ids,
    tree: (n, repo = "app") => join(spaces, ids[n] ?? "", repo),
    ofs,
    synced: async (n, target) => {
      const runtime = openRuntime({ env, driverFactory });
      const id = ids[n] ?? "";
      const event = newEvent("deliver.synced", {
        visit: 1,
        attempt: 1,
        outcome: "merged",
        base: "main",
        head: target,
        target,
        durationMs: 1,
      });
      runtime
        .store(machine.factory)
        .append(id, [event], { runId: rootRunId(id) });
      await runtime.close();
    },
    report: async (asked, cwd) => {
      const args = asked === undefined ? [] : [asked];
      const ran = await ofs(
        ["meets", ...args, "--factory", "meets-factory", "--json"],
        cwd,
      );
      expect(ran.code, ran.err).toBe(0);
      return parseJson(Report, ran.out);
    },
  };
}

/** Writes files in a folder. */
export function write(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

/** Writes files and commits them; the new commit. */
export function commit(dir: string, files: Record<string, string>): string {
  write(dir, files);
  gitIn(dir, "add", "--all");
  gitIn(dir, "commit", "-q", "-m", "work");
  return gitIn(dir, "rev-parse", "HEAD");
}

export const remove = (path: string) =>
  rmSync(path, { recursive: true, force: true });

/** What a report says of the first repository of each task, in their order. */
export const places = (report: Report): (Place | undefined)[] =>
  report.tasks.map((task) => task.repositories[0]);
