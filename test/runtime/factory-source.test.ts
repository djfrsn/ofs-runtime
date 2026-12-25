/**
 * Where a registered factory is read from (docs/config.md, 414 to 417): its working tree,
 * or the commit a branch of its folder's repository names, and the record every task keeps of
 * it. Real git repositories in temporary folders; every `ofs` call opens its own runtime, as a
 * process that resumes a task does. `factory-source-git.test.ts` has the cases of git itself.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseConfig } from "../../src/registry/config.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { BESIDE } from "../helpers/beside.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  EDITED,
  REPORT,
  editReport,
  expectVerified,
  factoryRepo,
  machine,
  register,
  started,
} from "./factory-source-helpers.js";
import {
  gitIn,
  parseJson,
  personEnv,
  useTemp,
  writeFactory,
  saysOf,
} from "./helpers.js";
import { olderStore, readValue, tamper } from "./verify-helpers.js";

const temp = useTemp("file");

describe("a factory read from a branch", BESIDE, () => {
  it("ignores an uncommitted edit and another branch checked out, and leaves the checkout alone", async () => {
    const repo = factoryRepo(temp("branch-repo"), "from-branch");
    const main = gitIn(repo, "rev-parse", "main");
    const m = machine(temp, "branch", "from-branch");
    const registered = await register(m, repo, "--branch", "main");
    expect(registered.code, registered.err).toBe(0);
    expect(registered.out).toContain("  source: branch main");

    // Another branch checked out, a commit on it, and an edit nobody committed.
    gitIn(repo, "checkout", "-q", "-b", "feature");
    editReport(repo, "edited on feature");
    const file = join(repo, "factory", "factory.yaml");
    const uncommitted = "Report what was done, never committed.";
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(EDITED, uncommitted),
    );
    gitIn(repo, "add", "factory/factory.yaml");
    const status = gitIn(repo, "status", "--porcelain");

    const task = await started(m);
    const answered = await m.run(["answer", task.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toMatch(saysOf(task.taskId, "completed"));
    expect(m.reportPrompts().some((p) => p.includes(REPORT))).toBe(true);
    expect(m.reportPrompts().some((p) => p.includes(EDITED))).toBe(false);
    expect(m.reportPrompts().some((p) => p.includes(uncommitted))).toBe(false);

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

  it("keeps a task on its commit when the branch moves and while another source is set; new tasks take the setting", async () => {
    const repo = factoryRepo(temp("moves-repo"), "moves");
    const first = gitIn(repo, "rev-parse", "main");
    const m = machine(temp, "moves", "moves");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const old = await started(m);

    // The branch moves, and then the setting goes to the working tree, which has the new prompt.
    editReport(repo, "a later commit on main");
    const second = gitIn(repo, "rev-parse", "main");
    const reset = await register(m, repo, "--worktree");
    expect(reset.code, reset.err).toBe(0);

    // Resumed while the working tree is the setting: the task stays on its commit.
    const answered = await m.run(["answer", old.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toMatch(saysOf(old.taskId, "completed"));
    expect(m.reportPrompts()).toHaveLength(1);
    expect(m.reportPrompts()[0]).toContain(REPORT);
    expect(m.reportPrompts()[0]).not.toContain(EDITED);
    expect((await m.show(old.taskId)).factorySource?.commit).toBe(first);

    // A new task takes the setting as it is now: the working tree.
    const tree = await started(m);
    expect((await m.show(tree.taskId)).factorySource?.source).toBe("worktree");
    // And back to the branch: the working-tree task stays on the working tree.
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const next = await started(m);
    expect((await m.show(next.taskId)).factorySource?.commit).toBe(second);
    for (const t of [tree, next]) {
      const done = await m.run(["answer", t.gateId, "approve"]);
      expect(done.code, done.err).toBe(0);
    }
    expect((await m.show(tree.taskId)).factorySource?.source).toBe("worktree");
    expect(
      m
        .reportPrompts()
        .slice(1)
        .every((p) => p.includes(EDITED)),
    ).toBe(true);
    for (const t of [old, tree, next]) await expectVerified(m, t.taskId);
  });
});

describe("a factory read from a remote-tracking branch", BESIDE, () => {
  it("fetches it, and uses the commit it has when the fetch fails, saying so without the remote's address", async () => {
    const upstream = factoryRepo(temp("fetch-upstream"), "fetched");
    const local = join(temp("fetch-local"), "clone");
    gitIn(upstream, "clone", "-q", upstream, local);
    const m = machine(temp, "fetch", "fetched");
    expect((await register(m, local, "--branch", "origin/main")).code).toBe(0);

    // A commit upstream the clone has not fetched: the task fetches it.
    editReport(upstream, "upstream moves");
    const moved = gitIn(upstream, "rev-parse", "main");
    const fetched = await started(m);
    expect((await m.show(fetched.taskId)).factorySource).toEqual({
      source: "branch",
      branch: "origin/main",
      commit: moved,
    });
    // The clone's own branch and files did not move, and no FETCH_HEAD was written.
    expect(
      readFileSync(join(local, "factory", "factory.yaml"), "utf8"),
    ).toContain(REPORT);
    expect(gitIn(local, "rev-parse", "main")).not.toBe(moved);
    expect(existsSync(join(local, ".git", "FETCH_HEAD"))).toBe(false);

    // The remote is gone: the commit already fetched is used, and the record says so.
    const gone = join(temp("gone"), "secret-host-name");
    gitIn(local, "remote", "set-url", "origin", gone);
    const offline = await started(m);
    const source = (await m.show(offline.taskId)).factorySource;
    expect(source?.commit).toBe(moved);
    expect(source?.fetchFailed).toMatch(
      /^the fetch from origin failed \(git exit \d+\)$/,
    );
    const text = (await m.run(["show", offline.taskId])).out;
    expect(text).toContain("so the commit already there was used");
    expect(text).not.toContain("secret-host-name");
    await expectVerified(m, offline.taskId);
  });
});

describe("a source that cannot be read", BESIDE, () => {
  it("refuses a branch that does not exist, a folder outside git, and a commit id, naming the setting", async () => {
    const repo = factoryRepo(temp("missing-repo"), "missing");
    const m = machine(temp, "missing", "missing");
    const none = await register(m, repo, "--branch", "nope");
    expect(none.code).not.toBe(0);
    expect(none.err).toContain("source.branch is nope");
    expect(none.err).toContain("has no branch nope");

    const commit = gitIn(repo, "rev-parse", "main");
    const pinned = await register(m, repo, "--branch", commit);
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
    expect((await register(m, repo, "--branch", "gone")).code).toBe(0);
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

describe("a factory read from the working tree", BESIDE, () => {
  it("records the branch checked out, how far behind its upstream it is, and uncommitted changes", async () => {
    const upstream = factoryRepo(temp("tree-upstream"), "tree");
    const local = join(temp("tree-local"), "clone");
    gitIn(upstream, "clone", "-q", upstream, local);
    editReport(upstream, "upstream moves");
    gitIn(local, "fetch", "-q");
    const m = machine(temp, "tree", "tree");
    expect((await register(m, local)).code).toBe(0);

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
    const server = await startAppServer({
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

  it("outside git records only the source; in a repository with no commit, the branch and the changes", async () => {
    const m = machine(temp, "nogit", "nogit");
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

    const fresh = temp("unborn");
    gitIn(fresh, "init", "-q", "-b", "main");
    writeFactory(join(fresh, "factory"), { name: "unborn", repositories: [] });
    const u = machine(temp, "unborn", "unborn");
    expect((await register(u, fresh)).code).toBe(0);
    const first = await started(u);
    expect((await u.show(first.taskId)).factorySource).toEqual({
      source: "worktree",
      checkedOut: "main",
      dirty: true,
    });
    expect((await u.run(["show", first.taskId])).out).toContain(
      "  factory read from: the working tree, on main (no commit yet), no upstream, uncommitted changes in the factory's folder\n",
    );
  });
});

describe("a task created before the source was recorded", BESIDE, () => {
  it("reads as not recorded, verifies clean, and runs on the working tree", async () => {
    const repo = factoryRepo(temp("older-repo"), "older");
    const m = machine(temp, "older", "older");
    const registered = await register(m, repo, "--json");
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
    olderStore(db);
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
    expect(answered.out).toMatch(saysOf(task.taskId, "completed"));
  });
});
