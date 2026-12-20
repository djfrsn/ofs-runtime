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
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  EVENT_SCHEMA_VERSION,
  type OfsEvent,
  type PayloadMap,
} from "../../src/exec/events.js";
import { factoryPaths } from "../../src/exec/home.js";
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

const temp = useTemp();

const KEY = "0.2.5-2";

const ShownTask = z.looseObject({
  id: z.string(),
  ticket: z.string().optional(),
  repositories: z.array(z.looseObject({ branch: z.string() })),
});

interface Checkout {
  home: string;
  /** The user's checkout the task's worktree is added to. */
  checkout: string;
  /** Runs `ofs` on this home; `run`, `show` and the rest name the factory themselves. */
  run: (args: string[]) => Promise<CliRun>;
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
  return { home, checkout, run: runner };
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

    // `ofs clean` removes the worktree by the recorded branch and keeps that branch.
    const cleaned = await s.run(["clean", taskId]);
    expect(cleaned.code, cleaned.err).toBe(0);
    expect(cleaned.out).toContain(`branch ${branch} kept`);
    expect(gitIn(s.checkout, "branch", "--list", branch)).toContain(branch);
  });
});

describe("a task created before the rule", () => {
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
