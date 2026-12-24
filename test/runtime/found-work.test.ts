/**
 * The runner resolves a failed task whose work reached its target branch by another road
 * (docs/cli.md, "Resolved by the runtime"; D-found-work-1). The target's tip is moved here as a
 * fetch or a merge moves it: by changing the ref of the checkout.
 */
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { countLaunches } from "../helpers/count-spawns.js";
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

const temp = useTemp();
/** Where the launches are counted: it outlives the tests, as the counter does. */
const logs = mkdtempSync(join(tmpdir(), "ofs-found-work-"));
afterAll(() => rmSync(logs, { recursive: true, force: true }));

const DAY_MS = 24 * 60 * 60 * 1000;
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

interface Failed {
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

/** A failed task of a factory with one repository; its branch has no commit of its own yet. */
async function failedTask(change?: (factory: string) => void): Promise<Failed> {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const checkout = makeRepo(
    join(temp("repo"), "app"),
    "git@github.com:acme-test/app.git",
  );
  const factory = writeFactory(temp("factory"), {
    name: "found-factory",
    repositories: [{ owner: "acme-test", name: "app" }],
  });
  change?.(factory);
  const registered = await registerFactory(factory, {
    env,
    checkouts: { "acme-test/app": checkout },
  });
  const driverFactory = failing();
  const ofs = (args: string[], now = Date.now) =>
    cli(args, { home, cwd: checkout, driverFactory, runtime: { now } });
  const ran = await ofs(["run", "make a change"]);
  expect(ran.code, ran.err).toBe(1);
  const taskId = taskIdFrom(ran.out);
  const id = registered.factory.id;
  return {
    env,
    taskId,
    branch: `ofs/${taskId}`,
    worktree: join(home, "factories", id, "workspaces", taskId, "app"),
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
function commit(dir: string, files: Record<string, string>): string {
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(dir, name), text);
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", "work");
  return gitIn(dir, "rev-parse", "HEAD");
}

/** The task's own work: two files, in two commits. */
function work(s: Failed): void {
  commit(s.worktree, { "one.txt": "one\n" });
  commit(s.worktree, { "two.txt": "two\n" });
}

/** Puts the task's branch into `main` as one new commit, as a forge squashes a pull request. */
function squash(s: Failed): string {
  gitIn(s.checkout, "merge", "--squash", "-q", s.branch);
  gitIn(s.checkout, "commit", "-q", "-m", "squashed");
  return gitIn(s.checkout, "rev-parse", "HEAD");
}

/** The payloads of the task's `task.resolved` events. */
async function resolutions(s: Failed) {
  const { out } = await s.ofs(["log", s.taskId, "--json"]);
  return out
    .trim()
    .split("\n")
    .map((line) => parseJson(LogLine, line))
    .filter((event) => event.type === "task.resolved")
    .map((event) => event.payload);
}

async function expectUnresolved(s: Failed): Promise<void> {
  expect(await resolutions(s)).toEqual([]);
  const shown = await s.ofs(["show", s.taskId, "--json"]);
  const task = parseJson(Shown, shown.out);
  expect([task.status, task.resolved]).toEqual(["failed", undefined]);
}

describe("a failed task whose work is in its target when the runner starts", () => {
  it("is resolved by the runtime after a squash merge, once", async () => {
    const s = await failedTask();
    work(s);
    const tip = squash(s);
    const note = `its work is in main at ${tip.slice(0, 12)}`;

    expect(await s.start()).toContain(
      `found-factory ${s.taskId} resolved: ${note}`,
    );
    const recorded = [
      {
        note,
        commit: tip,
        repo: "acme-test/app",
        by: "runtime",
        channel: "runtime",
        actor: { kind: "runtime", name: "runtime", via: "runtime" },
      },
    ];
    expect(await resolutions(s)).toEqual(recorded);
    const shown = await s.ofs(["show", s.taskId]);
    expect(shown.out).toContain("status: failed");
    expect(shown.out).toContain(
      `resolved: commit ${tip} in acme-test/app; ${note} (by runtime at `,
    );
    expect((await s.ofs(["verify", s.taskId])).code).toBe(0);

    // A second runner, also after the target moved on, adds nothing.
    commit(s.checkout, { "later.txt": "later\n" });
    await s.start();
    expect(await resolutions(s)).toEqual(recorded);
  });

  it("is resolved when commits were added on top of its work before the merge", async () => {
    const s = await failedTask();
    work(s);
    gitIn(s.checkout, "checkout", "-q", "-b", "finish", s.branch);
    commit(s.checkout, { "three.txt": "three\n" });
    gitIn(s.checkout, "checkout", "-q", "main");
    gitIn(s.checkout, "merge", "--squash", "-q", "finish");
    const tip = commit(s.checkout, {});
    await s.start();
    expect(await resolutions(s)).toMatchObject([{ commit: tip }]);
  });

  it("is resolved after a cancel too, and with a merge commit", async () => {
    const s = await failedTask();
    work(s);
    gitIn(s.checkout, "merge", "-q", "--no-ff", "-m", "merge", s.branch);
    const waiting = await cli(["run", "second"], {
      home: String(s.env["OFS_HOME"]),
      cwd: s.checkout,
      driverFactory: fakeDrivers().factory,
    });
    const cancelled = taskIdFrom(waiting.out);
    expect((await s.ofs(["cancel", cancelled])).code).toBe(0);
    gitIn(s.checkout, "merge", "-q", "--squash", `ofs/${cancelled}`);
    commit(s.checkout, {});
    await s.start();
    const shown = await s.ofs(["tasks"]);
    expect(shown.out).toMatch(
      new RegExp(`${cancelled} +cancelled \\(resolved\\)`),
    );
    expect(shown.out).toMatch(new RegExp(`${s.taskId} +failed \\(resolved\\)`));
  });
});

describe("a failed task the runtime leaves as it is", () => {
  it("whose work is not in the target, only partly in it, or in conflict with it", async () => {
    const s = await failedTask();
    work(s);
    // The person's branch with the work is checked out and is not the target.
    gitIn(s.checkout, "checkout", "-q", "-b", "finish", s.branch);
    await s.start();
    await expectUnresolved(s);
    gitIn(s.checkout, "checkout", "-q", "main");
    commit(s.checkout, { "one.txt": "one\n" });
    await s.start();
    await expectUnresolved(s);
    commit(s.checkout, { "two.txt": "another\n" });
    await s.start();
    await expectUnresolved(s);
  });

  it("with no commit beyond its base, or none that changes anything", async () => {
    const s = await failedTask();
    commit(s.checkout, { "other.txt": "other\n" });
    await s.start();
    await expectUnresolved(s);
    commit(s.worktree, { "one.txt": "one\n" });
    gitIn(s.worktree, "revert", "--no-edit", "HEAD");
    await s.start();
    await expectUnresolved(s);
  });

  it("that a person already resolved", async () => {
    const s = await failedTask();
    work(s);
    squash(s);
    const by = await s.ofs(["resolve", s.taskId, "--note", "merged by hand"]);
    expect(by.code, by.err).toBe(0);
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { note: "merged by hand", by: "human" },
    ]);
  });

  it("while the machine config turns it off", async () => {
    const s = await failedTask();
    work(s);
    squash(s);
    updateConfig(s.env, (config) => {
      config.resolve = { auto: false };
    });
    await s.start();
    await expectUnresolved(s);
  });

  it("older than 14 days, and not one a little younger", async () => {
    const s = await failedTask();
    work(s);
    squash(s);
    await s.start(() => Date.now() + 14 * DAY_MS + 1000);
    await expectUnresolved(s);
    await s.start(() => Date.now() + 13 * DAY_MS);
    expect(await resolutions(s)).toHaveLength(1);
  });
});

describe("the target branch", () => {
  it("is the remote's default branch as last fetched, before a local one", async () => {
    const s = await failedTask();
    work(s);
    const start = gitIn(s.checkout, "rev-parse", "main");
    const origin = "refs/remotes/origin";
    gitIn(s.checkout, "update-ref", `${origin}/trunk`, start);
    gitIn(s.checkout, "symbolic-ref", `${origin}/HEAD`, `${origin}/trunk`);
    const tip = squash(s);
    await s.start();
    await expectUnresolved(s);
    gitIn(s.checkout, "update-ref", `${origin}/trunk`, tip);
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { note: `its work is in trunk at ${tip.slice(0, 12)}` },
    ]);
  });

  it("is the one the factory delivers to, when it names one", async () => {
    const s = await failedTask((factory) => {
      const file = join(factory, "factory.yaml");
      const text = readFileSync(file, "utf8");
      const report = "      outputs: A one-line report.\n";
      expect(text).toContain(report);
      writeFileSync(
        file,
        text.replace(
          report,
          `${report}      x-ofs:\n        deliver: { base: release }\n`,
        ),
      );
    });
    work(s);
    gitIn(s.checkout, "branch", "release");
    const tip = squash(s);
    await s.start();
    await expectUnresolved(s);
    gitIn(s.checkout, "branch", "-f", "release", tip);
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { note: `its work is in release at ${tip.slice(0, 12)}` },
    ]);
  });
});

describe("a running runner", () => {
  it("resolves the task when the target moves, and starts no program while it does not", async () => {
    const s = await failedTask();
    work(s);
    const log = join(logs, "launches.tsv");
    countLaunches(log);
    /** The programs `src/` started so far, as `git <words>`. */
    const launches = () =>
      existsSync(log)
        ? readFileSync(log, "utf8")
            .split("\n")
            .map((line) => line.split("\t"))
            .filter(([, , caller]) => caller === "src")
            .map(([, , , command = ""]) => command)
        : [];
    const runtime = openRuntime({
      env: s.env,
      driverFactory: failing(),
      pollMs: 5,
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
    const morePasses = async () => {
      const until = passes + 20;
      await expect
        .poll(() => passes, { timeout: 20_000, interval: 5 })
        .toBeGreaterThan(until);
    };
    try {
      // The look of the start: the work is not there yet.
      await expect
        .poll(() => launches().filter((c) => c.includes("merge-tree")).length, {
          timeout: 20_000,
        })
        .toBe(1);
      await morePasses();
      const settled = launches();
      await morePasses();
      expect(launches()).toEqual(settled);

      const tip = squash(s);
      await expect
        .poll(() => lines.join("\n"), { timeout: 20_000 })
        .toContain(`${s.taskId} resolved: its work is in main at`);
      await morePasses();
      const all = launches();
      // Two looks, and nothing in them but reads of this repository: no fetch and no forge.
      expect(all.filter((c) => c.includes("merge-tree"))).toHaveLength(2);
      // Windows finds the program as `git.EXE`, with the suffix as PATHEXT writes it.
      for (const command of all)
        expect(command).toMatch(
          /git(?:\.exe)? (?:config|rev-parse|merge-tree)\b/i,
        );
      await morePasses();
      expect(launches()).toEqual(all);
      expect(
        runtime.store(runtime.factories()[0]!).getTask(s.taskId),
      ).toMatchObject({
        status: "failed",
        resolved: { by: "runtime", commit: tip },
      });
    } finally {
      stop.abort();
      await loop;
      await runtime.close();
    }
  });
});
