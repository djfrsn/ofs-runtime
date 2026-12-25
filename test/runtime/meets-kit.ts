/**
 * What the tests of `ofs meets` share: open tasks of a factory, each stopped at its gate with a
 * worktree in which it has changed nothing, and the work a test then puts there. `main` of the
 * checkout is the target, as `origin` was never fetched.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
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
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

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

/** `count` open tasks of a factory that drives `repos`; the first is the checkout. */
export async function openTasks(
  count: number,
  repos: readonly string[] = ["app"],
): Promise<Open> {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const folder = temp("repo");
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
  const checkout = join(folder, "app");
  const factory = writeFactory(temp("factory"), {
    name: "meets-factory",
    repositories: repos.map((name) => ({ owner: "acme-test", name })),
  });
  const registered = await registerFactory(factory, { env, checkouts });
  const { factory: driverFactory } = fakeDrivers();
  const ofs = (args: string[], cwd = checkout) =>
    cli(args, { home, cwd, driverFactory });
  const ids: string[] = [];
  for (let n = 0; n < count; n += 1) {
    const ran = await ofs(["run", `change ${n}`, "--ticket", `K-${n}`]);
    expect(ran.code, ran.err).toBe(0);
    ids.push(taskIdFrom(ran.out));
  }
  const spaces = join(home, "factories", registered.factory.id, "workspaces");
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
        .store(registered.factory)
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
