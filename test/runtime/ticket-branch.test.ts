/**
 * The branch of a task that carries a ticket key: `ofs/<key>-<task id>` (decision D-key-3), in
 * the user's checkout and in every reader of it — cleaning, `--onto`, `ofs show`'s hint — each of
 * which takes the name from the task's log rather than rebuilding it from the task id.
 *
 * A task **created** before this version has no name in its log and is on `ofs/<task id>`, key or
 * no key, however long after the change its workspace is first prepared; one whose workspace was
 * already prepared keeps the branch its commits are on. Both are checked against the workspace
 * provider itself, which is where the name is used, and against the reader of the log.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  EVENT_SCHEMA_VERSION,
  type OfsEvent,
  type PayloadMap,
} from "../../src/exec/events.js";
import { factoryPaths, taskWorkspacePath } from "../../src/exec/home.js";
import { taskCreatedBranch } from "../../src/exec/task-branch.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  makeRepo,
  parseJson,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
  type CliRun,
} from "./helpers.js";
import { tamper, Verification } from "./verify-helpers.js";

const temp = useTemp();

const KEY = "0.2.5-2";

const ShownTask = z.looseObject({
  id: z.string(),
  ticket: z.string().optional(),
  repositories: z.array(z.looseObject({ branch: z.string() })),
});

/**
 * The workspace manifest as `src/registry/manifest.ts` writes it, read back by the fixture below.
 * Loose, so every other field of an entry survives being written again.
 */
const Manifest = z.looseObject({
  repos: z.array(z.looseObject({ branch: z.string() })),
});

interface Checkout {
  home: string;
  /** The user's checkout the task's worktree is added to. */
  checkout: string;
  /** The factory's paths under `$OFS_HOME`: its `state.db` and its workspaces. */
  paths: ReturnType<typeof factoryPaths>;
  run: (args: string[]) => Promise<CliRun>;
}

/**
 * Puts `branch` into every entry of the task's workspace manifest, as an agent that writes the
 * file could: it is in the task folder, one level above the agent's worktree (decision 235).
 */
function setManifestBranch(taskDir: string, branch: string): void {
  const file = join(taskDir, ".ofs-workspace.json");
  const manifest = parseJson(Manifest, readFileSync(file, "utf8"));
  for (const repo of manifest.repos) repo.branch = branch;
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * Rewrites the task's `task.created` as a version before this one wrote it: without the name of
 * the task's branch. The log is append-only, so the fixture drops the trigger that says so, edits
 * the one event and puts the trigger back — nothing the runtime does can write such an event, and
 * a task queued before the upgrade is exactly what this makes (decision D-key-3).
 */
function dropBranchFromCreated(db: string, taskId: string): void {
  tamper(db, [
    "DROP TRIGGER events_no_update",
    // A task id is letters, digits and one dash, so it is safe inside the statement's quotes.
    `UPDATE events SET body = json_remove(body, '$.payload.branch')
       WHERE task_id = '${taskId}' AND type = 'task.created'`,
    `CREATE TRIGGER events_no_update BEFORE UPDATE ON events
       BEGIN SELECT RAISE(ABORT, 'the event log is append-only'); END`,
  ]);
}

/**
 * A task's `task.created` as its log holds it, with the branch name this version records and
 * without it — which is what a log written before this version looks like (decision D-key-3).
 */
function createdEvent(taskId: string, branch?: string): OfsEvent {
  const payload: PayloadMap["task.created"] = {
    request: "the slice",
    ticket: KEY,
    position: {
      stack: [
        {
          scope: "root",
          worker: "foreman",
          runId: `${taskId}/root`,
          results: {},
          gateAnswers: {},
        },
      ],
      phase: { kind: "edges", attempt: 1 },
    },
  };
  if (branch !== undefined) payload.branch = branch;
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: "e-000000000",
    seq: 1,
    time: "2026-12-19T00:00:00.000Z",
    factoryId: "demo-0000",
    runId: `${taskId}/root`,
    taskId,
    type: "task.created",
    payload,
  };
}

/** A home with one factory driving a real checkout, and the checkout. */
async function homeWithCheckout(prefix: string): Promise<Checkout> {
  const home = temp(`${prefix}-home`);
  const checkout = makeRepo(
    join(temp(`${prefix}-repo`), prefix),
    `git@github.com:acme-test/${prefix}.git`,
  );
  const factory = writeFactory(temp(prefix), {
    name: `${prefix}-factory`,
    repositories: [{ owner: "acme-test", name: prefix }],
  });
  const drivers = fakeDrivers(sampleRules());
  // The current directory is the checkout, which is the one the factory drives.
  const opts = { home, cwd: checkout, driverFactory: drivers.factory };
  const runner = (args: string[]) => cli(args, opts);
  const registered = await cli(
    ["register", factory, "--checkout", `acme-test/${prefix}=${checkout}`],
    { home, cwd: home, driverFactory: drivers.factory },
  );
  expect(registered.code, registered.err).toBe(0);
  const paths = factoryPaths(
    { name: `${prefix}-factory`, root: factory },
    { OFS_HOME: home },
  );
  return { home, checkout, paths, run: runner };
}

describe("the branch of a task with a ticket key", () => {
  // One home and one checkout for the whole end-to-end path: the branch git makes, every reader
  // of it, the task started on top of it, and cleaning. Each `ofs run` drives the fake agent
  // through a stage and a commit, so the cases share a home rather than each building one.
  it("carries the key, and cleaning and --onto read the recorded name", async () => {
    const s = await homeWithCheckout("keyed");
    const run = await s.run(["run", "the slice", "--ticket", KEY]);
    expect(run.code, run.err).toBe(0);
    const taskId = taskIdFrom(run.out);
    const branch = `ofs/${KEY}-${taskId}`;

    // The branch git made in the user's checkout, with the task's commit on it.
    expect(gitIn(s.checkout, "branch", "--list", branch)).toContain(branch);
    expect(gitIn(s.checkout, "log", "-1", "--format=%s", branch)).toContain(
      "ofs: implement",
    );
    // No branch named after the task id alone was made.
    expect(gitIn(s.checkout, "branch", "--list", `ofs/${taskId}`)).toBe("");

    // The gate the run stopped at names the key beside the task id, as the inbox does.
    expect(run.out).toContain(
      `task ${taskId} (ticket ${KEY}) / stage implement`,
    );

    // The run that finishes the task says where the result is, by the recorded branch.
    const answered = await s.run(["answer", gateIdFrom(run.out), "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain(`branch ${branch}`);
    expect(answered.out).toContain(`..${branch}`);

    // `ofs show` names the same branch, and the hint uses it.
    const shown = await s.run(["show", taskId]);
    expect(shown.out).toContain(`branch ${branch}`);
    expect(shown.out).toContain(`..${branch}`);
    const detail = parseJson(
      ShownTask,
      (await s.run(["show", taskId, "--json"])).out,
    );
    expect(detail.ticket).toBe(KEY);
    expect(detail.repositories.map((r) => r.branch)).toEqual([branch]);

    // A task on top of it is prepared from that branch, named from the parent's own log.
    const tip = gitIn(s.checkout, "rev-parse", branch);
    const second = await s.run([
      "run",
      "on top of the slice",
      "--onto",
      taskId,
      "--ticket",
      `${KEY}a`,
    ]);
    expect(second.code, second.err).toBe(0);
    const child = taskIdFrom(second.out);
    expect((await s.run(["show", child])).out).toContain(
      `on top of: task ${taskId} (branch ${branch})`,
    );
    expect(gitIn(s.checkout, "merge-base", `ofs/${KEY}a-${child}`, tip)).toBe(
      tip,
    );

    // A rewritten manifest does not move the branch any reader names: `ofs show` and `ofs clean`
    // take it from the task's log, as the delivery does.
    setManifestBranch(
      taskWorkspacePath(s.paths, taskId),
      "ofs/written-by-an-agent",
    );
    const afterRewrite = await s.run(["show", taskId]);
    expect(afterRewrite.out).toContain(`branch ${branch}`);
    expect(afterRewrite.out).not.toContain("written-by-an-agent");

    // `ofs clean` removes the worktree by the recorded branch and keeps that branch.
    const cleaned = await s.run(["clean", taskId]);
    expect(cleaned.code, cleaned.err).toBe(0);
    expect(cleaned.out).toContain(`branch ${branch} kept`);
    expect(cleaned.out).not.toContain("written-by-an-agent");
    expect(gitIn(s.checkout, "branch", "--list", branch)).toContain(branch);
  });

  it("names the parent of --onto by a ticket key of its own factory, and refuses a shared one", async () => {
    const s = await homeWithCheckout("ontokey");
    const parent = await s.run(["run", "the slice", "--ticket", KEY]);
    expect(parent.code, parent.err).toBe(0);
    const parentId = taskIdFrom(parent.out);
    const answered = await s.run(["answer", gateIdFrom(parent.out), "approve"]);
    expect(answered.code, answered.err).toBe(0);

    // The parent is named by its key: the record says which task it is, by task id.
    const child = await s.run([
      "run",
      "on top of the slice, named by key",
      "--onto",
      KEY,
      "--detach",
    ]);
    expect(child.code, child.err).toBe(0);
    const childId = taskIdFrom(child.out);
    expect((await s.run(["show", childId])).out).toContain(
      `on top of: task ${parentId} (branch ofs/${KEY}-${parentId})`,
    );

    // A key two tasks of the factory carry names neither, and the refusal lists them.
    const second = await s.run([
      "run",
      "the slice, redone",
      "--ticket",
      KEY,
      "--detach",
    ]);
    expect(second.code, second.err).toBe(0);
    const refused = await s.run([
      "run",
      "on top of an ambiguous key",
      "--onto",
      KEY,
      "--detach",
    ]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(`carry the ticket key "${KEY}"`);
    expect(refused.err).toContain(parentId);
    expect(refused.err).toContain(taskIdFrom(second.out));
  });
});

describe("a task created before the rule", () => {
  it("is put on ofs/<task id> by the run that first prepares its workspace", async () => {
    const s = await homeWithCheckout("legacy");
    // Queued with a key and no workspace yet, then its `task.created` is rewritten as a version
    // before this one wrote it: the task is in flight across the upgrade.
    const queued = await s.run([
      "run",
      "the slice, queued before the upgrade",
      "--ticket",
      KEY,
      "--detach",
    ]);
    expect(queued.code, queued.err).toBe(0);
    const taskId = taskIdFrom(queued.out);
    dropBranchFromCreated(s.paths.stateDb, taskId);

    // The run that prepares its workspace puts it on the old name, key or no key.
    const resumed = await s.run(["resume", taskId]);
    expect(resumed.code, resumed.err).toBe(0);
    const old = `ofs/${taskId}`;
    expect(gitIn(s.checkout, "branch", "--list", old)).toContain(old);
    expect(gitIn(s.checkout, "branch", "--list", `ofs/${KEY}-${taskId}`)).toBe(
      "",
    );
    // Every reader says the same, and the key is still shown as the task's own.
    const shown = await s.run(["show", taskId]);
    expect(shown.out).toContain(`ticket: ${KEY}`);
    expect(shown.out).toContain(`branch ${old}`);
    expect(shown.out).toContain(`..${old}`);
    const detail = parseJson(
      ShownTask,
      (await s.run(["show", taskId, "--json"])).out,
    );
    expect(detail.repositories.map((r) => r.branch)).toEqual([old]);
    // A log without the name is a log the rows still agree with.
    expect(
      parseJson(Verification, (await s.run(["verify", KEY, "--json"])).out)
        .differences,
    ).toEqual([]);
  });

  it("is on ofs/<task id> whether its workspace was prepared before the change or not", async () => {
    const home = temp("inflight-home");
    const checkout = makeRepo(
      join(temp("inflight-repo"), "inflight"),
      "git@github.com:acme-test/inflight.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => checkout });
    const paths = factoryPaths(
      { name: "inflight-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-abcdef";
    const repositories = [{ owner: "acme-test", name: "inflight" }];
    const old = `ofs/${taskId}`;

    // A task created before this version has no branch name in its `task.created`, so `branch`
    // is absent here however long after the change it is first prepared — key or no key.
    const first = await provider.prepare({
      paths,
      repositories,
      taskId,
      request: "x",
    });
    expect(first.branch).toBe(old);
    const recorded = present(first.repos, "the prepared repositories");
    expect(recorded.map((r) => r.branch)).toEqual([old]);
    gitIn(first.cwd, "commit", "-q", "--allow-empty", "-m", "work in flight");
    const head = gitIn(first.cwd, "rev-parse", "HEAD");

    // A task already prepared keeps the branch its log records, even if a name reaches the
    // provider now: a branch its commits are on is never swapped for another.
    const again = await provider.prepare({
      paths,
      repositories,
      taskId,
      request: "x",
      branch: `ofs/${KEY}-${taskId}`,
      recorded,
    });
    expect(again.branch).toBe(old);
    expect(gitIn(first.cwd, "rev-parse", old)).toBe(head);
    // The old branch is the only one the checkout has: no branch with the key was made.
    expect(
      gitIn(checkout, "branch", "--list", "ofs/*", "--format=%(refname:short)"),
    ).toBe(old);

    // A task whose creation recorded a name is prepared on that name.
    const fresh = await provider.prepare({
      paths,
      repositories,
      taskId: "t-ghjkmn",
      request: "x",
      branch: `ofs/${KEY}-t-ghjkmn`,
    });
    expect(fresh.branch).toBe(`ofs/${KEY}-t-ghjkmn`);
  });

  it("has no branch name in its log, so nothing names one for it", () => {
    const taskId = "t-abcdef";
    // What a log written by this version holds, and what one written before it holds: the same
    // key, and a name only in the newer one.
    expect(
      taskCreatedBranch([createdEvent(taskId, `ofs/${KEY}-${taskId}`)]),
    ).toBe(`ofs/${KEY}-${taskId}`);
    expect(taskCreatedBranch([createdEvent(taskId)])).toBeUndefined();
    expect(taskCreatedBranch([])).toBeUndefined();
  });
});

describe("the branch the workspace provider is given", () => {
  it("takes no branch name from the workspace manifest, which an agent can write", async () => {
    const home = temp("manifest-home");
    const checkout = makeRepo(
      join(temp("manifest-repo"), "manifest"),
      "git@github.com:acme-test/manifest.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => checkout });
    const paths = factoryPaths(
      { name: "manifest-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-mnfst1";
    const repositories = [{ owner: "acme-test", name: "manifest" }];
    const ask = { paths, repositories, taskId, request: "x" };
    const first = await provider.prepare(ask);
    const old = `ofs/${taskId}`;
    expect(first.branch).toBe(old);

    // An agent rewrites the manifest to name another branch. The task's log records no workspace
    // yet (an older task whose first stage started without one), so the next prepare has nothing
    // in `recorded`: it must still use the name the runtime decides, not the file's.
    setManifestBranch(
      taskWorkspacePath(paths, taskId),
      "ofs/written-by-an-agent",
    );
    const again = await provider.prepare(ask);
    expect(again.branch).toBe(old);
    expect(present(again.repos, "the prepared repositories")[0]?.branch).toBe(
      old,
    );
    expect(
      gitIn(checkout, "branch", "--list", "ofs/*", "--format=%(refname:short)"),
    ).toBe(old);
  });

  it("names no task branch for several worktrees whose logged branches differ", async () => {
    const home = temp("several-home");
    const first = makeRepo(
      join(temp("several-a"), "alpha"),
      "git@github.com:acme-test/alpha.git",
    );
    const second = makeRepo(
      join(temp("several-b"), "beta"),
      "git@github.com:acme-test/beta.git",
    );
    const provider = new GitWorktreeWorkspaces({
      checkoutFor: (repo) => (repo.name === "alpha" ? first : second),
    });
    const paths = factoryPaths(
      { name: "several-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-svrl22";
    const repositories = [
      { owner: "acme-test", name: "alpha" },
      { owner: "acme-test", name: "beta" },
    ];
    const made = await provider.prepare({
      paths,
      repositories,
      taskId,
      request: "x",
      branch: `ofs/${KEY}-${taskId}`,
    });
    // Both worktrees are on the one branch the task's creation chose, so that is the task branch
    // a command stage is given (`OFS_TASK_BRANCH`, docs/execution.md).
    expect(made.branch).toBe(`ofs/${KEY}-${taskId}`);
    const repos = present(made.repos, "the prepared repositories");
    expect(repos.map((r) => r.branch)).toEqual([
      `ofs/${KEY}-${taskId}`,
      `ofs/${KEY}-${taskId}`,
    ]);

    // A log that holds a different branch per worktree names no shared branch at all: a name that
    // holds in one worktree of two is no task branch.
    const mixed = await provider.prepare({
      paths,
      repositories,
      taskId,
      request: "x",
      recorded: [
        { ...repos[0]!, branch: `ofs/${KEY}-${taskId}` },
        { ...repos[1]!, branch: `ofs/${taskId}` },
      ],
    });
    expect(mixed.branch).toBeUndefined();
  });
});
