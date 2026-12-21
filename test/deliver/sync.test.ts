/**
 * The target sync of a delivering stage (`x-ofs.deliver.sync`, docs/delivery.md) on real git
 * repositories: a local bare repository stands in for the remote, and another clone of it for the
 * people whose pull requests merge while the task runs. No network, no `gh`.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkspacePreparedPayload } from "../../src/exec/events.js";
import type { FactoryPaths } from "../../src/exec/home.js";
import { ownChangeBase } from "../../src/exec/task-base.js";
import type { DeliverSpec } from "../../src/deliver/settings.js";
import { syncTarget, type SyncAsk } from "../../src/deliver/sync.js";
import { diffStats, renderDiff, taskDiff } from "../../src/review/diff.js";
import { computeRisk } from "../../src/review/risk.js";
import { cloneCheckout, git, makeRemote } from "../helpers/delivery.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const TASK = "t-sync1";
const BRANCH = `ofs/${TASK}`;

/** Ten lines, so the two sides can change lines far apart and git merges both. */
const SHARED = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join("\n");

const SPEC: DeliverSpec = {
  rework: "implement",
  sync: true,
  base: "main",
  draft: false,
  review: false,
  ready: false,
};

/** Another person's pull request merging into `main` of the remote. */
function moveMain(remote: string, files: Record<string, string>): string {
  const work = join(temp("other"), "work");
  git(temp("clone"), "clone", "-q", remote, work);
  for (const [path, text] of Object.entries(files))
    writeFileSync(join(work, path), text);
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "somebody else's change");
  git(work, "push", "-q", "origin", "main");
  return git(work, "rev-parse", "HEAD");
}

/** A task's worktree on its own branch, cut from `main`, with the task's change committed. */
function setup(change: Record<string, string>) {
  const remote = makeRemote(temp("remote"), {
    "README.md": "# demo\n",
    "shared.txt": `${SHARED}\n`,
  });
  const checkout = cloneCheckout(temp("checkout"), remote);
  const workspaces = temp("workspaces");
  const paths: FactoryPaths = {
    home: temp("home"),
    id: "sync-factory",
    dir: workspaces,
    stateDb: join(workspaces, "state.db"),
    workspaces,
  };
  const dir = join(workspaces, TASK, "demo-app");
  git(checkout, "worktree", "add", "-q", "-b", BRANCH, dir, "origin/main");
  const base = git(dir, "rev-parse", "HEAD");
  for (const [path, text] of Object.entries(change))
    writeFileSync(join(dir, path), text);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "the task's change");
  const head = git(dir, "rev-parse", "HEAD");
  const record: WorkspacePreparedPayload = {
    baseCommit: base,
    repos: [
      {
        repository: "example/demo-app",
        dir: "demo-app",
        branch: BRANCH,
        baseCommit: base,
      },
    ],
    from: "prepare",
  };
  const ask: SyncAsk = {
    paths,
    taskId: TASK,
    visit: 1,
    attempt: 1,
    spec: SPEC,
    record,
    stacked: false,
    head,
  };
  return { remote, checkout, dir, base, head, ask };
}

const clean = (dir: string) => git(dir, "status", "--porcelain");

describe("a sync before the delivery checks", () => {
  it("merges nothing when the target has not moved", async () => {
    const s = setup({ "feature.txt": "new\n" });
    const synced = await syncTarget(s.ask);
    expect(synced).toMatchObject({
      outcome: "current",
      base: "main",
      remote: "origin",
      head: s.head,
      target: s.base,
    });
    expect(synced.merged).toBeUndefined();
    expect(synced.fetchMs).toBeGreaterThanOrEqual(0);
    expect(git(s.dir, "rev-parse", "HEAD")).toBe(s.head);
  });

  it("merges a target that moved, as a merge commit on top of the reviewed commit", async () => {
    const s = setup({ "feature.txt": "new\n" });
    const target = moveMain(s.remote, { "other.txt": "theirs\n" });
    const tracking = git(s.checkout, "rev-parse", "refs/remotes/origin/main");
    const synced = await syncTarget(s.ask);
    const merged = git(s.dir, "rev-parse", "HEAD");
    // The checkout's own refs are the person's: the sync moves none of them.
    expect(git(s.checkout, "rev-parse", "refs/remotes/origin/main")).toBe(
      tracking,
    );
    expect(synced).toMatchObject({
      outcome: "merged",
      head: s.head,
      target,
      merged,
      overlap: [],
    });
    // Never a rebase: the reviewed commit keeps its id and is the merge's first parent.
    expect(git(s.dir, "rev-parse", "HEAD^1")).toBe(s.head);
    expect(git(s.dir, "rev-parse", "HEAD^2")).toBe(target);
    expect(git(s.dir, "log", "-1", "--format=%s")).toBe(
      `ofs: merge main (${target.slice(0, 12)}) into ${BRANCH} (task ${TASK})`,
    );
    expect(clean(s.dir)).toBe("");
  });

  it("records the files both sides changed when git merged them without a conflict", async () => {
    const lines = SHARED.split("\n");
    const ours = [`ours ${lines[0]}`, ...lines.slice(1)].join("\n");
    const theirs = [...lines.slice(0, 9), `theirs ${lines[9]}`].join("\n");
    const s = setup({ "shared.txt": `${ours}\n` });
    moveMain(s.remote, { "shared.txt": `${theirs}\n`, "other.txt": "x\n" });
    const synced = await syncTarget(s.ask);
    expect(synced.outcome).toBe("merged");
    expect(synced.overlap).toEqual(["shared.txt"]);
  });

  it("abandons a conflicting merge and leaves the worktree as the candidate was", async () => {
    const s = setup({ "shared.txt": "ours\n", "feature.txt": "new\n" });
    const target = moveMain(s.remote, { "shared.txt": "theirs\n" });
    const synced = await syncTarget(s.ask);
    expect(synced).toMatchObject({
      outcome: "conflict",
      target,
      conflicts: ["shared.txt"],
    });
    expect(synced.merged).toBeUndefined();
    expect(git(s.dir, "rev-parse", "HEAD")).toBe(s.head);
    expect(clean(s.dir)).toBe("");
    expect(
      existsSync(
        join(s.checkout, ".git", "worktrees", "demo-app", "MERGE_HEAD"),
      ),
    ).toBe(false);
    // The target is fetched: the implementer can merge it by its id without the network.
    expect(git(s.dir, "cat-file", "-t", target)).toBe("commit");
  });

  it("says why when the fetch fails, and changes nothing", async () => {
    const s = setup({ "feature.txt": "new\n" });
    // Fetching from a path that is gone fails; pushing would still go to the real remote.
    git(s.checkout, "remote", "set-url", "--push", "origin", s.remote);
    git(
      s.checkout,
      "remote",
      "set-url",
      "origin",
      join(temp("gone"), "nowhere.git"),
    );
    const synced = await syncTarget(s.ask);
    expect(synced.outcome).toBe("failed");
    expect(synced.reason).toContain("the fetch of main from origin failed");
    expect(synced.target).toBeUndefined();
    expect(git(s.dir, "rev-parse", "HEAD")).toBe(s.head);
  });

  it("sets aside a merge an earlier process made and never recorded, then merges again", async () => {
    const s = setup({ "feature.txt": "new\n" });
    const target = moveMain(s.remote, { "other.txt": "theirs\n" });
    // A process died after its merge and before its event: the merge is on the branch.
    git(s.dir, "fetch", "-q", "origin", "main");
    git(s.dir, "merge", "-q", "--no-ff", "--no-edit", target);
    const leftover = git(s.dir, "rev-parse", "HEAD");
    const synced = await syncTarget(s.ask);
    expect(synced).toMatchObject({
      outcome: "merged",
      again: true,
      head: s.head,
      target,
    });
    expect(git(s.dir, "rev-parse", "HEAD^1")).toBe(s.head);
    expect(synced.merged).toBe(git(s.dir, "rev-parse", "HEAD"));
    expect(leftover).not.toBe(s.head);
  });

  it("sets aside a merge an earlier process left in the middle", async () => {
    const s = setup({ "shared.txt": "ours\n" });
    const target = moveMain(s.remote, { "shared.txt": "theirs\n" });
    git(s.dir, "fetch", "-q", "origin", "main");
    expect(() => git(s.dir, "merge", "-q", "--no-edit", target)).toThrow();
    const synced = await syncTarget(s.ask);
    expect(synced).toMatchObject({ outcome: "conflict", again: true });
    expect(git(s.dir, "rev-parse", "HEAD")).toBe(s.head);
    expect(clean(s.dir)).toBe("");
  });

  it("does not sync a task on top of another task, whose pull request targets that task's branch", async () => {
    const s = setup({ "feature.txt": "new\n" });
    const { base: _base, ...noBase } = SPEC;
    const synced = await syncTarget({ ...s.ask, stacked: true, spec: noBase });
    expect(synced.outcome).toBe("skipped");
    expect(synced.reason).toContain("on top of another task");
  });

  it("fails without touching anything when the task has no single worktree", async () => {
    const s = setup({ "feature.txt": "new\n" });
    const synced = await syncTarget({ ...s.ask, record: undefined });
    expect(synced.outcome).toBe("failed");
    expect(synced.reason).toContain("exactly one git worktree");
  });
});

describe("the task's own change after a sync", () => {
  /** A large change of the target in files the task never touched. */
  const VENDOR = Array.from({ length: 800 }, (_, i) => `vendored ${i}`).join(
    "\n",
  );

  it("is diffed, reviewed and risk-rated on the task's files only", async () => {
    const s = setup({ "feature.txt": "new\n" });
    const target = moveMain(s.remote, { "vendor.txt": `${VENDOR}\n` });
    const synced = await syncTarget(s.ask);
    expect(synced.outcome).toBe("merged");
    const workspace = { cwd: s.dir, git: true, baseCommit: s.base };
    const record = { baseCommit: s.base, repos: [], from: "prepare" as const };
    const before = await taskDiff(workspace, s.ask.paths, TASK, record);
    // Measured from the recorded base, the target's commits would read as the task's change.
    expect(before.repos[0]?.files.map((f) => f.path).toSorted()).toEqual([
      "feature.txt",
      "vendor.txt",
    ]);
    const after = await taskDiff(workspace, s.ask.paths, TASK, record, target);
    expect(after.repos[0]?.base).toBe(target);
    expect(after.repos[0]?.files.map((f) => f.path)).toEqual(["feature.txt"]);
    expect(renderDiff(after, 10_000).text).not.toContain("vendored");
    const config = {
      default: "low" as const,
      rules: [
        { tier: "high" as const, paths: ["vendor.txt"] },
        { tier: "medium" as const, minDiffLines: 100 },
      ],
      testFiles: [],
    };
    const risk = (diff: typeof after) =>
      computeRisk({ config, diff: diffStats(diff), model: [] }).tier;
    expect(risk(before)).toBe("high");
    expect(risk(after)).toBe("low");
  });

  it("keeps the recorded base until the branch holds the synced target", async () => {
    const s = setup({ "shared.txt": "ours\n" });
    const target = moveMain(s.remote, { "shared.txt": "theirs\n" });
    expect((await syncTarget(s.ask)).outcome).toBe("conflict");
    // A conflict: the target is known and the branch does not hold it yet.
    expect(await ownChangeBase(s.dir, s.base, target)).toBe(s.base);
    // The implementer merges it in a rework visit; the base is then the target.
    expect(() => git(s.dir, "merge", "-q", "--no-edit", target)).toThrow();
    writeFileSync(join(s.dir, "shared.txt"), "both\n");
    git(s.dir, "add", ".");
    git(s.dir, "commit", "-q", "--no-edit");
    expect(await ownChangeBase(s.dir, s.base, target)).toBe(target);
    // Nothing synced, or a target that is the base: the recorded base.
    expect(await ownChangeBase(s.dir, s.base, undefined)).toBe(s.base);
    expect(await ownChangeBase(s.dir, s.base, s.base)).toBe(s.base);
  });

  it("never moves the base to a commit that does not descend from it", async () => {
    const s = setup({ "feature.txt": "new\n" });
    // An unrelated history: no merge base with the task's head.
    const other = join(temp("unrelated"), "repo");
    git(temp("init"), "init", "-q", "-b", "main", other);
    writeFileSync(join(other, "x.txt"), "x\n");
    git(other, "add", ".");
    git(other, "commit", "-q", "-m", "x");
    git(s.dir, "fetch", "-q", other, "main");
    const unrelated = git(s.dir, "rev-parse", "FETCH_HEAD");
    expect(await ownChangeBase(s.dir, s.base, unrelated)).toBe(s.base);
    // An older commit than the base is no move forward either.
    expect(await ownChangeBase(s.dir, s.head, s.base)).toBe(s.head);
  });
});
