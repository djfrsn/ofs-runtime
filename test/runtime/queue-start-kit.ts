/**
 * What the tests of the queue that starts tasks by itself share: the scratch home and the runner
 * processes of `take-over-kit.ts`, with queued tasks whose turn is held by a file.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { QueueView } from "../../src/queue/view.js";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { addOrigin, copyRepo } from "../helpers/repo-template.js";
import { updateConfig } from "../../src/registry/config.js";
import { startTask } from "../../src/runtime/api.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { cli, gitIn, personEnv } from "./helpers.js";
import {
  eventsOf,
  FACTORY,
  home,
  homeWith,
  status,
  temp,
} from "./take-over-kit.js";

export const ofs = async (...args: string[]): Promise<string> => {
  const { code, out, err } = await cli([...args], {
    home,
    env: { OFS_ACTOR: "sam" },
  });
  expect(code, err).toBe(0);
  return out;
};

export const queue = (...args: string[]) =>
  ofs("queue", ...args, "--factory", FACTORY);

/** Lets the machine run so many tasks at once. */
export const allow = (count: number) =>
  updateConfig({ OFS_HOME: home }, (config) => {
    config.limits.parallelRuns = count;
  });

export const list = async (): Promise<QueueView> =>
  JSON.parse(await queue("list", "--json"));

export async function taskOf(key: string) {
  const task = (await list()).tasks.find((one) => one.key === key);
  if (task === undefined) throw new Error(`no task ${key}`);
  return task;
}

/** The id of the task the queue started for a key. */
export async function idOf(key: string): Promise<string> {
  const { taskId } = await taskOf(key);
  if (taskId === null) throw new Error(`${key} was not started`);
  return taskId;
}

export interface Planned {
  key: string;
  /** Lets its turn end; the task then waits at its gate and holds no slot. */
  go: () => void;
  /** Its turn is under way. */
  asked: Promise<void>;
}

/** Puts a task into the queue whose turn is held until `go`. `check`: what its check is told. */
export async function plan(
  key: string,
  args: readonly string[],
  check = "none",
): Promise<Planned> {
  const folder = temp("plan");
  const hold = join(folder, "go");
  const criteria = join(folder, "criteria.md");
  writeFileSync(criteria, `1. Given ${key}, when it ran, then it is there\n`);
  await queue(
    "add",
    key,
    "--title",
    `Task ${key}`,
    "--criteria",
    criteria,
    "--request",
    `${key}\n@write change.txt ${check}\n@until ${hold}`,
    ...args,
  );
  return {
    key,
    go: () => writeFileSync(hold, ""),
    asked: fileWritten(`${hold}.asked`),
  };
}

/** A task that an automation started whose tasks go first; its turn is held until `go`. */
export async function repair(name: string) {
  const hold = join(temp("hold"), "go");
  const runtime = openRuntime({ env: personEnv({ OFS_HOME: home }) });
  try {
    const { task } = await startTask(runtime, {
      request: `${name}\n@write change.txt none\n@until ${hold}`,
      trigger: { automation: "mend", key: name, urgent: true },
      factory: FACTORY,
      detach: true,
    });
    return {
      id: task.id,
      go: () => writeFileSync(hold, ""),
      asked: fileWritten(`${hold}.asked`),
    };
  } finally {
    await runtime.close();
  }
}

/** The `queue.started` of a key's task. */
export async function startOf(key: string) {
  const events = await eventsOf({ id: await idOf(key) });
  const [start] = events.filter((e) => e.type === "queue.started");
  if (start?.type !== "queue.started") throw new Error(`${key}: no start`);
  return start.payload;
}

/** The keys of the tasks that hold a slot now. */
export async function runningKeys(): Promise<string[]> {
  const held = new Set(status().slots.map(({ taskId }) => taskId));
  return (await list()).tasks
    .filter(({ taskId }) => taskId !== null && held.has(taskId))
    .map(({ key }) => key)
    .toSorted();
}

/** How many tasks of the factory there are for each key. */
export async function tasksPerKey(): Promise<Map<string, number>> {
  const tasks: { ticket: string }[] = JSON.parse(await ofs("tasks", "--json"));
  const count = new Map<string, number>();
  for (const { ticket } of tasks)
    count.set(ticket, (count.get(ticket) ?? 0) + 1);
  return count;
}

/**
 * A home whose factory lies in the checkout of a repository, whose tasks end once their gate is
 * answered. `lands` puts a commit that names the key on the remote, which the runner has to fetch.
 */
export async function homeInRepo(parallelRuns: number) {
  const remote = copyRepo(temp("remote"), { "README.md": "# shop\n" });
  const checkout = copyRepo(temp("shop"), { "README.md": "# shop\n" });
  addOrigin(checkout, remote);
  gitIn(checkout, "fetch", "-q", "origin");
  await homeWith(
    { parallelRuns },
    {
      folder: join(checkout, "factory"),
      reportXOfs: "      x-ofs: { run: { command: echo done, shell: sh } }\n",
    },
  );
  return {
    /** `readme`: what the commit makes of the README. */
    lands: (key: string, readme?: string) => {
      if (readme !== undefined)
        writeFileSync(join(remote, "README.md"), readme);
      gitIn(
        remote,
        "commit",
        "-q",
        "-a",
        "--allow-empty",
        "-m",
        `Do it\n\nTicket: ${key}`,
      );
    },
    fetch: () => gitIn(checkout, "fetch", "-q", "origin"),
  };
}
