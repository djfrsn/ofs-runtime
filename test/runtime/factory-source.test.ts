/**
 * Where a registered factory is read from (docs/config.md, D-ref-1 to D-ref-3): its working tree,
 * or the commit a branch of its folder's repository names, and the record every task keeps of
 * it. Real git repositories in temporary folders; every `ofs` call opens its own runtime, as a
 * process that resumes a task does.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseConfig } from "../../src/registry/config.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import { startUiServer } from "../../src/ui/server/server.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  parseJson,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
  type CliRun,
} from "./helpers.js";
import { readValue, tamper, Verification } from "./verify-helpers.js";

const temp = useTemp();

const REPORT = "Report what was done.";
const EDITED = "Report what was done, in one line.";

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
function factoryRepo(dir: string, name: string): string {
  gitIn(dir, "init", "-q", "-b", "main");
  writeFactory(join(dir, "factory"), { name, repositories: [] });
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", "the factory");
  return dir;
}

/** Changes the `report` prompt of the factory in `repo`, and commits it when `message` is given. */
function editReport(repo: string, message?: string): void {
  const file = join(repo, "factory", "factory.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace(REPORT, EDITED));
  if (message === undefined) return;
  gitIn(repo, "commit", "-q", "-am", message);
}

interface Machine {
  home: string;
  name: string;
  run: (args: string[]) => Promise<CliRun>;
  /** The prompts the fake agents were given for the `report` stage. */
  reportPrompts: () => string[];
  show: (taskId: string) => Promise<z.infer<typeof Shown>>;
}

function machine(prefix: string, name: string): Machine {
  const home = temp(`${prefix}-home`);
  const drivers = fakeDrivers();
  const run = (args: string[]) =>
    cli(args, {
      home,
      cwd: home,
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
async function started(
  m: Machine,
): Promise<{ taskId: string; gateId: string }> {
  const out = await m.run(["run", "a change", "--factory", m.name]);
  expect(out.code, out.err).toBe(0);
  return { taskId: taskIdFrom(out.out), gateId: gateIdFrom(out.out) };
}

async function expectVerified(m: Machine, taskId: string): Promise<void> {
  const verified = parseJson(
    Verification,
    (await m.run(["verify", taskId, "--json"])).out,
  );
  expect(verified.differences).toEqual([]);
}

describe("a factory read from a branch", () => {
  it("ignores an uncommitted edit and another branch checked out, and leaves the checkout alone", async () => {
    const repo = factoryRepo(temp("branch-repo"), "from-branch");
    const main = gitIn(repo, "rev-parse", "main");
    const m = machine("branch", "from-branch");
    const registered = await m.run([
      "register",
      join(repo, "factory"),
      "--branch",
      "main",
    ]);
    expect(registered.code, registered.err).toBe(0);
    expect(registered.out).toContain("  source: branch main");

    // Another branch checked out, a commit on it, and an edit nobody committed.
    gitIn(repo, "checkout", "-q", "-b", "feature");
    editReport(repo, "edited on feature");
    const file = join(repo, "factory", "factory.yaml");
    writeFileSync(file, `${readFileSync(file, "utf8")}\n# not committed\n`);
    gitIn(repo, "add", "factory/factory.yaml");
    const status = gitIn(repo, "status", "--porcelain");

    const task = await started(m);
    const answered = await m.run(["answer", task.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain(`task ${task.taskId} completed`);
    expect(m.reportPrompts().some((p) => p.includes(REPORT))).toBe(true);
    expect(m.reportPrompts().some((p) => p.includes(EDITED))).toBe(false);

    const shown = await m.show(task.taskId);
    expect(shown.factorySource).toEqual({
      source: "branch",
      branch: "main",
      commit: main,
    });
    const text = await m.run(["show", task.taskId]);
    expect(text.out).toContain(
      `  factory read from: branch main at ${main.slice(0, 12)}\n`,
    );
    // The user's branch, index and working tree are as they were.
    expect(gitIn(repo, "symbolic-ref", "--short", "HEAD")).toBe("feature");
    expect(gitIn(repo, "status", "--porcelain")).toBe(status);
    expect((await m.run(["list"])).out).toContain(
      "  source: branch main, read at the commit it names when a task is created",
    );
    await expectVerified(m, task.taskId);
  });

  it("keeps a task on its commit when the branch moves or the setting changes; new tasks take the new one", async () => {
    const repo = factoryRepo(temp("moves-repo"), "moves");
    const first = gitIn(repo, "rev-parse", "main");
    const m = machine("moves", "moves");
    expect(
      (await m.run(["register", join(repo, "factory"), "--branch", "main"]))
        .code,
    ).toBe(0);
    const old = await started(m);

    editReport(repo, "a later commit on main");
    const second = gitIn(repo, "rev-parse", "main");
    // A change of the setting does not move the task either.
    const reset = await m.run([
      "register",
      join(repo, "factory"),
      "--worktree",
    ]);
    expect(reset.code, reset.err).toBe(0);
    expect(
      (await m.run(["register", join(repo, "factory"), "--branch", "main"]))
        .code,
    ).toBe(0);

    const answered = await m.run(["answer", old.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain(`task ${old.taskId} completed`);
    expect(m.reportPrompts()).toHaveLength(1);
    expect(m.reportPrompts()[0]).toContain(REPORT);
    expect(m.reportPrompts()[0]).not.toContain(EDITED);
    expect((await m.show(old.taskId)).factorySource?.commit).toBe(first);

    const next = await started(m);
    expect((await m.show(next.taskId)).factorySource?.commit).toBe(second);
    const done = await m.run(["answer", next.gateId, "approve"]);
    expect(done.code, done.err).toBe(0);
    expect(m.reportPrompts()[1]).toContain(EDITED);
    await expectVerified(m, old.taskId);
    await expectVerified(m, next.taskId);
  });
});

describe("a factory read from a remote-tracking branch", () => {
  it("fetches it, and uses the commit it has when the fetch fails", async () => {
    const upstream = factoryRepo(temp("fetch-upstream"), "fetched");
    const local = join(temp("fetch-local"), "clone");
    gitIn(upstream, "clone", "-q", upstream, local);
    const m = machine("fetch", "fetched");
    expect(
      (
        await m.run([
          "register",
          join(local, "factory"),
          "--branch",
          "origin/main",
        ])
      ).code,
    ).toBe(0);

    // A commit upstream the clone has not fetched: the task fetches it.
    editReport(upstream, "upstream moves");
    const moved = gitIn(upstream, "rev-parse", "main");
    const fetched = await started(m);
    expect((await m.show(fetched.taskId)).factorySource).toEqual({
      source: "branch",
      branch: "origin/main",
      commit: moved,
    });
    // The clone's own branch and files did not move.
    expect(
      readFileSync(join(local, "factory", "factory.yaml"), "utf8"),
    ).toContain(REPORT);
    expect(gitIn(local, "rev-parse", "main")).not.toBe(moved);

    // The remote is gone: the commit already fetched is used, and the record says so.
    gitIn(local, "remote", "set-url", "origin", join(temp("gone"), "nothing"));
    const offline = await started(m);
    const source = (await m.show(offline.taskId)).factorySource;
    expect(source?.commit).toBe(moved);
    expect(source?.fetchFailed).toBeTruthy();
    expect((await m.run(["show", offline.taskId])).out).toContain(
      "so the commit already there was used",
    );
    await expectVerified(m, offline.taskId);
  });
});

describe("a source that cannot be read", () => {
  it("refuses a branch that does not exist, a folder outside git, and a commit id, naming the setting", async () => {
    const repo = factoryRepo(temp("missing-repo"), "missing");
    const m = machine("missing", "missing");
    const none = await m.run([
      "register",
      join(repo, "factory"),
      "--branch",
      "nope",
    ]);
    expect(none.code).not.toBe(0);
    expect(none.err).toContain("source.branch is nope");
    expect(none.err).toContain("has no branch nope");

    const commit = gitIn(repo, "rev-parse", "main");
    const pinned = await m.run([
      "register",
      join(repo, "factory"),
      "--branch",
      commit,
    ]);
    expect(pinned.code).not.toBe(0);
    expect(pinned.err).toContain("a commit id is not accepted");
    expect(() =>
      parseConfig({
        factories: [
          {
            id: "x-12345678",
            name: "x",
            path: repo,
            source: { branch: commit.slice(0, 12) },
          },
        ],
      }),
    ).toThrow(/factories\.0\.source\.branch: a commit id is not accepted/);

    // A branch that existed when it was set and was deleted later refuses the next task.
    gitIn(repo, "branch", "-q", "gone");
    expect(
      (await m.run(["register", join(repo, "factory"), "--branch", "gone"]))
        .code,
    ).toBe(0);
    gitIn(repo, "branch", "-q", "-D", "gone");
    const refused = await m.run(["run", "a change", "--factory", "missing"]);
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain(
      "factory missing: source.branch is gone in the machine config",
    );
    expect(refused.err).toContain("--worktree");

    const plain = writeFactory(temp("plain"), {
      name: "plain",
      repositories: [],
    });
    const outside = await m.run(["register", plain, "--branch", "main"]);
    expect(outside.code).not.toBe(0);
    expect(outside.err).toContain("is not in a git repository");
  });
});

describe("a factory read from the working tree", () => {
  it("records the branch checked out, how far behind its upstream it is, and uncommitted changes", async () => {
    const upstream = factoryRepo(temp("tree-upstream"), "tree");
    const local = join(temp("tree-local"), "clone");
    gitIn(upstream, "clone", "-q", upstream, local);
    editReport(upstream, "upstream moves");
    gitIn(local, "fetch", "-q");
    const m = machine("tree", "tree");
    expect((await m.run(["register", join(local, "factory")])).code).toBe(0);

    const clean = await started(m);
    const head = gitIn(local, "rev-parse", "HEAD");
    expect((await m.show(clean.taskId)).factorySource).toEqual({
      source: "worktree",
      commit: head,
      checkedOut: "main",
      upstream: "origin/main",
      behind: 1,
      dirty: false,
    });

    editReport(local);
    const dirty = await started(m);
    expect((await m.show(dirty.taskId)).factorySource?.dirty).toBe(true);
    expect((await m.run(["show", dirty.taskId])).out).toContain(
      `  factory read from: the working tree, on main at ${head.slice(0, 12)}, 1 commit behind origin/main as last fetched, uncommitted changes in the factory's folder\n`,
    );
    expect((await m.run(["list"])).out).toContain(
      "  source: the working tree\n",
    );

    // The control room's API carries the record.
    const home = new ReadHome({ env: personEnv({ OFS_HOME: m.home }) });
    const server = await startUiServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      offsetMinutes: () => 0,
    });
    try {
      const detail = await json<TaskResponse>(
        server.port,
        `/api/task/${dirty.taskId}`,
      );
      expect(detail.task.factorySource?.source).toBe("worktree");
      expect(detail.task.factorySource?.dirty).toBe(true);
    } finally {
      await server.close();
      home.close();
    }
    await expectVerified(m, dirty.taskId);
  });

  it("outside git records only the source", async () => {
    const m = machine("nogit", "nogit");
    const dir = writeFactory(temp("nogit"), {
      name: "nogit",
      repositories: [],
    });
    expect((await m.run(["register", dir])).code).toBe(0);
    const task = await started(m);
    expect((await m.show(task.taskId)).factorySource).toEqual({
      source: "worktree",
    });
    expect((await m.run(["show", task.taskId])).out).toContain(
      "  factory read from: the working tree (not in a git repository)\n",
    );
  });
});

describe("a task created before the source was recorded", () => {
  it("reads as not recorded, verifies clean, and runs on the working tree", async () => {
    const repo = factoryRepo(temp("older-repo"), "older");
    const m = machine("older", "older");
    const registered = await m.run([
      "register",
      join(repo, "factory"),
      "--json",
    ]);
    expect(registered.code, registered.err).toBe(0);
    const id = parseJson(
      z.object({ factory: z.object({ id: z.string() }) }),
      registered.out,
    ).factory.id;
    const task = await started(m);
    const db = join(m.home, "factories", id, "state.db");
    // What an older version wrote: a task.created without the record.
    tamper(db, [
      "DROP TRIGGER events_no_update",
      `UPDATE events SET body = json_remove(body, '$.payload.factorySource')
         WHERE task_id = '${task.taskId}' AND type = 'task.created'`,
    ]);
    expect(
      readValue(
        db,
        `SELECT json_type(body, '$.payload.factorySource') IS NULL FROM events WHERE task_id = '${task.taskId}' AND type = 'task.created'`,
      ),
    ).toBe("1");
    expect((await m.show(task.taskId)).factorySource).toBeUndefined();
    expect((await m.run(["show", task.taskId])).out).toContain(
      "  factory read from: not recorded",
    );
    await expectVerified(m, task.taskId);
    const answered = await m.run(["answer", task.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain(`task ${task.taskId} completed`);
  });
});
