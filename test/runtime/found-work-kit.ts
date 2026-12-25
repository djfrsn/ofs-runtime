/**
 * What the tests of the runner's own resolutions share (`found-work.test.ts`,
 * `found-work-fetch.test.ts`): a failed task of a factory with one repository, its work and its
 * squash merge, and a runner that runs beside the test. The target's tip is moved as a fetch or a
 * merge moves it: by changing the ref of the checkout.
 */
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, expect } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { countLaunches } from "../helpers/count-spawns.js";
import { commitAgain, refOf } from "../helpers/repo-again.js";
import {
  cli,
  type CliRun,
  fakeDrivers,
  gitIn,
  makeRepo,
  parseJson,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

/** The bound of a poll, past every test's own limit (vitest.config.ts), which is what ends one. */
export const PATIENT = 200_000;

/** The folders of `failedTask` that a test has now. Registered first, so it runs last. */
let inUse: readonly string[] = [];
const removeInUse = () => {
  for (const dir of inUse)
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  inUse = [];
};
afterEach(removeInUse);

export const temp = useTemp();
/** Where the launches are counted: it outlives the tests, as the counter does. */
const logs = mkdtempSync(join(tmpdir(), "ofs-found-work-"));
afterAll(() => rmSync(logs, { recursive: true, force: true }));

const Shown = z.looseObject({
  status: z.string(),
  resolved: z.looseObject({ note: z.string(), by: z.string() }).optional(),
});
const LogLine = z.looseObject({
  type: z.string(),
  payload: z.looseObject({}),
});

/** An agent that never makes the file its check asks for, so its task fails. */
const failing = () =>
  fakeDrivers(
    sampleRules([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "nothing" }),
      },
    ]),
  ).factory;

export interface Failed {
  env: NodeJS.ProcessEnv;
  taskId: string;
  branch: string;
  /** The task's worktree. */
  worktree: string;
  /** The person's checkout, on `main`. */
  checkout: string;
  ofs: (args: string[], now?: () => number) => Promise<CliRun>;
  /** `ofs start --drain`: a runner that starts, looks once and ends. */
  start: (now?: () => number) => Promise<string>;
}

/** Has the agent asked again once and not three times: the stage's check fails every time. */
function failsSooner(factory: string): void {
  const file = join(factory, "factory.yaml");
  const text = readFileSync(file, "utf8");
  const checks = "      x-ofs:\n        checks:\n";
  expect(text).toContain(checks);
  writeFileSync(
    file,
    text.replace(
      checks,
      `      x-ofs:\n        maxAttempts: 1\n        checks:\n`,
    ),
  );
}

/** What a test changes before the task runs. */
interface Before {
  factory?: (dir: string) => void;
  checkout?: (dir: string) => void;
}

/** A failed task as it is on disk: its folders hold each other's paths. */
interface Made {
  home: string;
  checkout: string;
  factoryId: string;
  taskId: string;
  folders: string[];
}

/** The first failed task of this file that no test had changed anything for, and its copy. */
let kept: { made: Made; copies: string } | undefined;

/**
 * A failed task of a factory with one repository; its branch has no commit of its own yet. The
 * runner fetches nothing until the test sets an interval. The task is run once for a file; each later
 * test gets its folders back, at the same paths, as they were when the task had failed.
 */
export async function failedTask(before?: Before): Promise<Failed> {
  if (before !== undefined) return failedOf(await makeFailed(before));
  if (kept === undefined) {
    const made = await makeFailed({});
    const copies = join(logs, "failed-task");
    made.folders.forEach((dir, at) => copy(dir, join(copies, String(at))));
    kept = { made, copies };
    return failedOf(made);
  }
  const { made, copies } = kept;
  // A second one in the same test is another task.
  if (made.folders.some((dir) => existsSync(dir)))
    return failedOf(await makeFailed({}));
  inUse = made.folders;
  made.folders.forEach((dir, at) => copy(join(copies, String(at)), dir));
  return failedOf(made);
}

/** A whole folder, with the times of its files, which git keeps too. */
const copy = (from: string, to: string): void =>
  cpSync(from, to, {
    recursive: true,
    preserveTimestamps: true,
    verbatimSymlinks: true,
  });

async function makeFailed(before: Before): Promise<Made> {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const repo = temp("repo");
  const checkout = makeRepo(
    join(repo, "app"),
    "git@github.com:acme-test/app.git",
  );
  before.checkout?.(checkout);
  const factory = writeFactory(temp("factory"), {
    name: "found-factory",
    repositories: [{ owner: "acme-test", name: "app" }],
  });
  failsSooner(factory);
  before.factory?.(factory);
  const registered = await registerFactory(factory, {
    env,
    checkouts: { "acme-test/app": checkout },
  });
  updateConfig(env, (config) => {
    config.resolve.fetchMinutes = 0;
  });
  const ran = await cli(["run", "make a change"], {
    home,
    cwd: checkout,
    driverFactory: failing(),
  });
  expect(ran.code, ran.err).toBe(1);
  return {
    home,
    checkout,
    factoryId: registered.factory.id,
    taskId: taskIdFrom(ran.out),
    folders: [home, repo, factory],
  };
}

/** What a test does with a failed task. */
function failedOf({ home, checkout, factoryId, taskId }: Made): Failed {
  const driverFactory = failing();
  const ofs = (args: string[], now = Date.now) =>
    cli(args, { home, cwd: checkout, driverFactory, runtime: { now } });
  return {
    env: personEnv({ OFS_HOME: home }),
    taskId,
    branch: `ofs/${taskId}`,
    worktree: join(home, "factories", factoryId, "workspaces", taskId, "app"),
    checkout,
    ofs,
    start: async (now) => {
      const started = await ofs(["start", "--drain"], now);
      expect(started.code, started.err).toBe(0);
      return started.out;
    },
  };
}

/** Commits files in a folder and returns the commit. */
export function commit(
  dir: string,
  files: Record<string, string>,
  message = "work",
): string {
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(dir, name), text);
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", message);
  return refOf(dir);
}

/**
 * A commit made `minutes` from now by its own date, which git keeps in whole seconds: one that
 * names a task counts only when it is later than the end of the task.
 */
export function commitLater(
  minutes: number,
  ...what: Parameters<typeof commit>
): string {
  const seconds = Math.floor(Date.now() / 1000) + minutes * 60;
  process.env["GIT_COMMITTER_DATE"] = `@${seconds} +0000`;
  try {
    return commit(...what);
  } finally {
    delete process.env["GIT_COMMITTER_DATE"];
  }
}

/** The task's own work: two files, in two commits. The task left its worktree clean. */
export function work(s: Failed): void {
  commitAgain(s.worktree, { "one.txt": "one\n" }, "work");
  commitAgain(s.worktree, { "two.txt": "two\n" }, "work");
}

/** Puts the task's branch into `main` as one new commit, as a forge squashes a pull request. */
export function squash(s: Failed): string {
  gitIn(s.checkout, "merge", "--squash", "-q", s.branch);
  gitIn(s.checkout, "commit", "-q", "-m", "squashed");
  return refOf(s.checkout);
}

/** The note of work that the merge test found in `branch`. */
export const mergedNote = (branch: string, at: string) =>
  `its work is in ${branch} at ${at.slice(0, 12)}: merging the task's branch there changes nothing`;

/** The payloads of the task's `task.resolved` events. */
export async function resolutions(s: Failed) {
  const { out } = await s.ofs(["log", s.taskId, "--json"]);
  return out
    .trim()
    .split("\n")
    .map((line) => parseJson(LogLine, line))
    .filter((event) => event.type === "task.resolved")
    .map((event) => event.payload);
}

export async function expectUnresolved(s: Failed): Promise<void> {
  expect(await resolutions(s)).toEqual([]);
  const shown = await s.ofs(["show", s.taskId, "--json"]);
  const task = parseJson(Shown, shown.out);
  expect([task.status, task.resolved]).toEqual(["failed", undefined]);
}

const launchLog = join(logs, "launches.tsv");
let counting = false;

/** The programs `src/` started since the first runner of `withRunner`, as `git <words>`. */
const launchedSoFar = () =>
  existsSync(launchLog)
    ? readFileSync(launchLog, "utf8")
        .split("\n")
        .map((line) => line.split("\t"))
        .filter(([, , caller]) => caller === "src")
        .map(([, , , command = ""]) => command)
    : [];

interface Runner {
  /** What the runner printed. */
  lines: string[];
  /** The programs it started. */
  launches: () => string[];
  /** Waits for twenty more passes of its loop. */
  morePasses: () => Promise<void>;
  /** Waits for a line that holds `text`. */
  said: (text: string) => Promise<void>;
  /** Moves the clock of its stores on. */
  advance: (minutes: number) => void;
}

/** Runs `use` beside a runner that polls every 5 ms, and stops it. */
export async function withRunner(
  s: Failed,
  use: (runner: Runner) => Promise<void>,
): Promise<void> {
  if (!counting) countLaunches(launchLog);
  counting = true;
  const before = launchedSoFar().length;
  let ahead = 0;
  const runtime = openRuntime({
    env: s.env,
    driverFactory: failing(),
    pollMs: 5,
    now: () => Date.now() + ahead,
  });
  const stop = new AbortController();
  const lines: string[] = [];
  let passes = 0;
  const loop = runStartLoop(runtime, {
    signal: stop.signal,
    log: (line) => void lines.push(line),
    // Told once in every pass of the loop, after the look.
    deliveries: () => ({
      busy: 0,
      look: () => void (passes += 1),
      end: () => Promise.resolve(),
    }),
  });
  try {
    await use({
      lines,
      launches: () => launchedSoFar().slice(before),
      morePasses: async () => {
        const until = passes + 20;
        await expect
          .poll(() => passes, { timeout: PATIENT, interval: 5 })
          .toBeGreaterThan(until);
      },
      said: async (text) => {
        await expect
          .poll(() => lines.join("\n"), { timeout: PATIENT })
          .toContain(text);
      },
      advance: (minutes) => void (ahead += minutes * 60_000),
    });
  } finally {
    stop.abort();
    await loop;
    await runtime.close();
  }
}
