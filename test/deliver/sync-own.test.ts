/**
 * After a target sync (`x-ofs.deliver.sync`, docs/delivery.md): the task's own change is still
 * what a reviewer reads and the risk rules rate, and a task on top of another task is synced with
 * the branch its pull request goes against. Real git repositories (`sync-setup.ts`); the `gh` of
 * the stacked case is the tests' fake.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { syncTarget } from "../../src/deliver/sync.js";
import { advanceToMerge } from "../../src/deliver/sync-advance.js";
import { ownChangeBase } from "../../src/exec/task-base.js";
import { diffStats, renderDiff, taskDiff } from "../../src/review/diff.js";
import { computeRisk } from "../../src/review/risk.js";
import { git } from "../helpers/delivery.js";
import { fakeGh, viewsPr, type GhReply } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";
import {
  created,
  delivered,
  moveMain,
  setup,
  SPEC,
  stackLinked,
  TASK,
} from "./sync-setup.js";

const temp = useTemp();

describe("the task's own change after a sync", () => {
  /** A large change of the target in files the task never touched. */
  const VENDOR = Array.from({ length: 800 }, (_, i) => `vendored ${i}`).join(
    "\n",
  );

  it("is diffed, reviewed and risk-rated on the task's files only", async () => {
    const s = setup(temp, { "feature.txt": "new\n" });
    const target = moveMain(temp, s.remote, { "vendor.txt": `${VENDOR}\n` });
    const { payload } = await syncTarget(s.ask);
    expect(payload.outcome).toBe("merged");
    await advanceToMerge({ ...s.ask, from: s.head, to: payload.merged ?? "" });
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

  it("is measured from the merge base of the synced target and the head", async () => {
    const s = setup(temp, { "shared.txt": "ours\n" });
    const target = moveMain(temp, s.remote, { "shared.txt": "theirs\n" });
    expect((await syncTarget(s.ask)).payload.outcome).toBe("conflict");
    // A first conflict: the branch shares only the recorded base with the target yet.
    expect(await ownChangeBase(s.dir, s.base, target)).toBe(s.base);
    // The implementer merges it in a rework visit; the base is then the target.
    expect(() => git(s.dir, "merge", "-q", "--no-edit", target)).toThrow();
    writeFileSync(join(s.dir, "shared.txt"), "both\n");
    git(s.dir, "add", ".");
    git(s.dir, "commit", "-q", "--no-edit");
    expect(await ownChangeBase(s.dir, s.base, target)).toBe(target);
    // The target moves again and conflicts again: the base is the target the branch holds
    // already, before this conflict is resolved, so the earlier merge is still not the task's.
    const again = moveMain(temp, s.remote, { "shared.txt": "theirs again\n" });
    const head = git(s.dir, "rev-parse", "HEAD");
    const second = await syncTarget({ ...s.ask, head });
    expect(second.payload.outcome).toBe("conflict");
    expect(await ownChangeBase(s.dir, s.base, again)).toBe(target);
    // Nothing synced, or a target that is the base: the recorded base.
    expect(await ownChangeBase(s.dir, s.base, undefined)).toBe(s.base);
    expect(await ownChangeBase(s.dir, s.base, s.base)).toBe(s.base);
  });

  it("never moves the base to a commit that does not descend from it", async () => {
    const s = setup(temp, { "feature.txt": "new\n" });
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

describe("a task on top of another task", () => {
  const PARENT = "t-parent";
  const PARENT_BRANCH = `ofs/${PARENT}`;

  /** The parent's branch on the remote, and the task's events naming it as the parent. */
  function stacked(state: "OPEN" | "MERGED", more: readonly GhReply[] = []) {
    const s = setup(temp, { "feature.txt": "new\n" });
    const work = join(temp("parent"), "work");
    git(temp("clone"), "clone", "-q", s.remote, work);
    git(work, "checkout", "-q", "-b", PARENT_BRANCH);
    writeFileSync(join(work, "parent.txt"), "the parent's change\n");
    git(work, "add", ".");
    git(work, "commit", "-q", "-m", "the parent's change");
    git(work, "push", "-q", "origin", PARENT_BRANCH);
    const parentHead = git(work, "rev-parse", "HEAD");
    const gh = fakeGh(temp("gh"), [viewsPr(state), ...more]);
    const { base: _declared, ...spec } = SPEC;
    const [, ...rest] = s.ask.events;
    const ask = {
      ...s.ask,
      spec,
      events: [created(TASK, { task: PARENT, branch: PARENT_BRANCH }), ...rest],
      logOf: (id: string) => (id === PARENT ? [delivered(PARENT, 1)] : []),
      commands: { parent: { ...process.env, ...gh.env }, pass: gh.passNames },
    };
    return { s, ask, parentHead, gh };
  }

  it("is synced with its parent's branch while the parent's pull request is open", async () => {
    const { ask, parentHead, gh } = stacked("OPEN");
    const { payload } = await syncTarget(ask);
    expect(payload).toMatchObject({
      outcome: "merged",
      base: PARENT_BRANCH,
      target: parentHead,
    });
    expect(gh.calls().map((c) => c.args.slice(0, 2))).toEqual([["pr", "view"]]);
  });

  it("is synced with the default branch once the parent's pull request merged", async () => {
    const { s, ask } = stacked("MERGED");
    const target = moveMain(temp, s.remote, { "other.txt": "theirs\n" });
    const { payload } = await syncTarget(ask);
    expect(payload).toMatchObject({ outcome: "merged", base: "main", target });
  });

  it("merges no base before the checks while the open pull request is on another one", async () => {
    // The forge says the task's own pull request is on the parent's branch; the delivery asks
    // for main. Which it lands on is known once the last look moves it: nothing is merged now.
    const onParent: GhReply = {
      match: ["pr", "list"],
      stdout: `${JSON.stringify([{ number: 2, url: "https://github.com/example/demo-app/pull/2", isDraft: false, baseRefName: PARENT_BRANCH }])}\n`,
    };
    const { s, ask, parentHead } = stacked("MERGED", [onParent]);
    moveMain(temp, s.remote, { "other.txt": "theirs\n" });
    const own = [
      ...ask.events,
      delivered(TASK, 2, PARENT_BRANCH),
      stackLinked(TASK, PARENT),
    ];
    const skipped = await syncTarget({ ...ask, events: own });
    expect(skipped.payload).toMatchObject({ outcome: "failed" });
    expect(skipped.payload.reason).toContain(
      `the pull request is on ${PARENT_BRANCH} and the delivery asks for main`,
    );
    // The last look names the base the open pull request really has (`fresh.ts`).
    const named = await syncTarget({
      ...ask,
      events: own,
      base: PARENT_BRANCH,
    });
    expect(named.payload).toMatchObject({
      outcome: "merged",
      base: PARENT_BRANCH,
      target: parentHead,
    });
  });

  it("is measured from the target once it holds it, when the parent was squash-merged into it", async () => {
    const s = setup(temp, { "unused.txt": "x\n" });
    // The parent's branch: one commit on main. The task was prepared on its tip.
    git(s.dir, "checkout", "-q", "-b", "parent", s.base);
    writeFileSync(join(s.dir, "parent.txt"), "the parent's change\n");
    git(s.dir, "add", ".");
    git(s.dir, "commit", "-q", "-m", "the parent's change");
    const parentTip = git(s.dir, "rev-parse", "HEAD");
    git(s.dir, "checkout", "-q", "-b", "child");
    writeFileSync(join(s.dir, "child.txt"), "the child's change\n");
    git(s.dir, "add", ".");
    git(s.dir, "commit", "-q", "-m", "the child's change");
    // main gets the parent as one squashed commit: the same files, another history.
    const squashed = moveMain(temp, s.remote, {
      "parent.txt": "the parent's change\n",
    });
    git(s.dir, "fetch", "-q", "origin", "main");
    git(s.dir, "merge", "-q", "--no-edit", squashed);
    // The parent's tip is no ancestor of main, and yet main is what the pull request is diffed
    // against: the base is main, and the task's change is its own file only.
    const base = await ownChangeBase(s.dir, parentTip, squashed);
    expect(base).toBe(squashed);
    expect(git(s.dir, "diff", "--name-only", base, "HEAD")).toBe("child.txt");
    // Later main moves again and conflicts with the child: the sync names that newer target,
    // which the branch does not hold yet. The base stays on main, never back on the parent's tip,
    // whose files the pull request would otherwise count as the task's own.
    writeFileSync(join(s.dir, "child.txt"), "the child's second change\n");
    git(s.dir, "commit", "-q", "-am", "the child's second change");
    const clash = moveMain(temp, s.remote, { "child.txt": "main's own\n" });
    git(s.dir, "fetch", "-q", "origin", "main");
    const later = await ownChangeBase(s.dir, parentTip, clash);
    expect(later).toBe(squashed);
    expect(git(s.dir, "diff", "--name-only", later, "HEAD")).toBe("child.txt");
  });
});
