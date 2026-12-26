/**
 * The runner resolves a failed task whose work reached its target branch by another road
 * (docs/cli.md, "Resolved by the runtime"; 699). The target's tip is moved here as a
 * fetch or a merge moves it: by changing the ref of the checkout.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { updateConfig } from "../../src/registry/config.js";
import { refOf } from "../helpers/repo-again.js";
import {
  commit,
  commitLater,
  expectUnresolved,
  failedTask,
  mergedNote,
  PATIENT,
  resolutions,
  squash,
  withRunner,
  work,
} from "./found-work-kit.js";
import { cli, fakeDrivers, gitIn, taskIdFrom } from "./helpers.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A clock that is `minutes` ahead. */
const inMinutes = (minutes: number) => () => Date.now() + minutes * 60_000;

/** Has the factory name its own tag (`x-ofs.taskTag`). */
const withTag = (tag: string) => (dir: string) => {
  const file = join(dir, "factory.yaml");
  const text = readFileSync(file, "utf8");
  writeFileSync(file, `${text}x-ofs:\n  taskTag: ${tag}\n`);
};

describe("a failed task whose work is in its target when the runner starts", () => {
  it("is resolved by the runtime after a squash merge, once", async () => {
    const s = await failedTask();
    work(s);
    const tip = squash(s);
    const note = mergedNote("main", tip);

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
      new RegExp(`${cancelled}  second +cancelled \\(resolved\\)`),
    );
    expect(shown.out).toMatch(
      new RegExp(`${s.taskId}  .+  failed \\(resolved\\)`),
    );
  });

  it("is resolved with the commit that held the work, when a later one changed its lines", async () => {
    const s = await failedTask();
    work(s);
    commit(s.checkout, { "other.txt": "other\n" });
    const landed = squash(s);
    commit(s.checkout, { "one.txt": "changed since\n" });
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { commit: landed, note: mergedNote("main", landed) },
    ]);
  });
});

describe("a commit on the target that names the task", () => {
  it("resolves it although its work was edited, and merged before the task ended", async () => {
    const s = await failedTask();
    commitLater(-20, s.worktree, { "one.txt": "one\n" });
    const at = commitLater(
      -10,
      s.checkout,
      { "one.txt": "edited\n" },
      `A better one (#7)\n\nTask: ${s.taskId}\nCo-Authored-By: a <a@example.invalid>`,
    );
    commit(s.checkout, { "one.txt": "edited again\n" });
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      {
        note: `its work is in main at ${at.slice(0, 12)}: the commit names the task`,
        commit: at,
        by: "runtime",
      },
    ]);
  });

  it("does not resolve it by name when it is older than the task's last commit", async () => {
    const s = await failedTask();
    work(s);
    const trailer = `Half of it\n\nTask: ${s.taskId}`;
    commitLater(-10, s.checkout, { "one.txt": "edited\n" }, trailer);
    await s.start();
    await expectUnresolved(s);

    // As old, but it holds the work: the merge test says so.
    const files = { "one.txt": "one\n", "two.txt": "two\n" };
    const whole = commitLater(-5, s.checkout, files, trailer);
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { commit: whole, note: mergedNote("main", whole) },
    ]);
  });

  it.each(["acme-task", "Acme-Task", "ofs-task", "OFS-Task", "Task"])(
    "resolves it by a `%s:` line when its factory names the tag acme-task",
    async (tag) => {
      const s = await failedTask({ factory: withTag("acme-task") });
      work(s);
      const message = `Edited\n\n${tag}: ${s.taskId}`;
      const at = commitLater(1, s.checkout, { "one.txt": "b\n" }, message);
      await s.start();
      expect(await resolutions(s)).toMatchObject([{ commit: at }]);
    },
  );

  it("does not resolve it by a tag its factory does not name", async () => {
    const s = await failedTask();
    work(s);
    const message = `Edited\n\nacme-task: ${s.taskId}`;
    commitLater(1, s.checkout, { "one.txt": "b\n" }, message);
    await s.start();
    await expectUnresolved(s);
  });

  it("comes before the clean merge", async () => {
    const s = await failedTask();
    work(s);
    squash(s);
    const named = commitLater(
      1,
      s.checkout,
      { "three.txt": "three\n" },
      `The rest\n\nThe work of factory task X-name (${s.taskId}), by hand.`,
    );
    await s.start();
    expect(await resolutions(s)).toMatchObject([{ commit: named }]);
  });

  it("does not resolve it beside another task's id, or as a mention", async () => {
    const s = await failedTask();
    work(s);
    const two = `Two (task ${s.taskId}) (task t-abc123)`;
    const mention = `More, follows ${s.taskId}`;
    commitLater(1, s.checkout, { "one.txt": "b\n" }, two);
    commitLater(2, s.checkout, { "one.txt": "c\n" }, mention);
    await s.start();
    await expectUnresolved(s);
  });

  it("does not resolve one that committed nothing", async () => {
    const s = await failedTask();
    const trailer = `None\n\nTask: ${s.taskId}`;
    commitLater(1, s.checkout, { "one.txt": "b\n" }, trailer);
    await s.start();
    await expectUnresolved(s);
  });

  it("does not resolve it again after a retry that added commits and failed", async () => {
    const s = await failedTask();
    work(s);
    const trailer = `Edited\n\nTask: ${s.taskId}`;
    const first = commitLater(1, s.checkout, { "one.txt": "b\n" }, trailer);
    await s.start();
    expect(await resolutions(s)).toMatchObject([{ commit: first }]);

    commit(s.worktree, { "three.txt": "three\n" });
    const retried = await s.ofs(["retry", s.taskId], inMinutes(10));
    expect(retried.code, retried.err).toBe(1);
    await s.start(inMinutes(11));
    expect(await resolutions(s)).toHaveLength(1);
    const shown = await s.ofs(["show", s.taskId]);
    expect(shown.out).toContain("status: failed");
    expect(shown.out).not.toContain("resolved:");

    // One made after the second end is of the work as it is now.
    const second = commitLater(20, s.checkout, { "one.txt": "c\n" }, trailer);
    await s.start(inMinutes(21));
    expect(await resolutions(s)).toMatchObject([
      { commit: first },
      { commit: second },
    ]);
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

  it("whose work only makes the target what it was before the task", async () => {
    const s = await failedTask({
      checkout: (dir) => void commit(dir, { "one.txt": "one\n" }),
    });
    gitIn(s.worktree, "rm", "-q", "one.txt");
    commit(s.worktree, {});
    commit(s.checkout, { "other.txt": "other\n" });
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
      config.resolve.auto = false;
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
    const start = refOf(s.checkout);
    const origin = "refs/remotes/origin";
    gitIn(s.checkout, "update-ref", `${origin}/trunk`, start);
    gitIn(s.checkout, "symbolic-ref", `${origin}/HEAD`, `${origin}/trunk`);
    const tip = squash(s);
    await s.start();
    await expectUnresolved(s);
    gitIn(s.checkout, "update-ref", `${origin}/trunk`, tip);
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { note: mergedNote("trunk", tip) },
    ]);
  });

  it("is the one the factory delivers to, when it names one", async () => {
    const s = await failedTask({
      // The task starts from the branch the factory names, which no remote is asked for here.
      checkout: (dir) => {
        gitIn(dir, "remote", "remove", "origin");
        gitIn(dir, "branch", "release");
      },
      factory: (dir) => {
        const file = join(dir, "factory.yaml");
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
      },
    });
    work(s);
    const tip = squash(s);
    await s.start();
    await expectUnresolved(s);
    gitIn(s.checkout, "branch", "-f", "release", tip);
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { note: mergedNote("release", tip) },
    ]);
  });
});

const merges = (launches: string[]) =>
  launches.filter((command) => command.includes("merge-tree")).length;

describe("a running runner", () => {
  it("tests each new commit once, and starts no program while the target does not move", async () => {
    const s = await failedTask();
    work(s);
    commit(s.checkout, { "one.txt": "another\n" });
    await withRunner(s, async ({ launches, morePasses, said }) => {
      // The look of the start: the work is not there yet.
      await expect.poll(() => merges(launches()), { timeout: PATIENT }).toBe(1);
      await morePasses();
      const settled = launches();
      // One for the checkout, three for the task and one for the size of its change.
      expect(settled).toHaveLength(5);
      await morePasses();
      expect(launches()).toEqual(settled);

      // The work lands and its lines are changed again before the runner sees any of it.
      const ref = "refs/remotes/origin/main";
      gitIn(s.checkout, "update-ref", ref, "main");
      commit(s.checkout, { "one.txt": "one\n" });
      const landed = commit(s.checkout, { "two.txt": "two\n" });
      const tip = commit(s.checkout, { "one.txt": "changed\n" });
      gitIn(s.checkout, "update-ref", ref, tip);
      await said(`${s.taskId} resolved: ${mergedNote("main", landed)}`);
      await morePasses();
      const all = launches();
      // Two for the task this time: the new commits are read and tested by one git each.
      expect(all).toHaveLength(settled.length + 3);
      expect(merges(all)).toBe(2);
      // Windows finds the program as `git.EXE`, with the suffix as PATHEXT writes it.
      for (const command of all)
        expect(command).toMatch(
          /git(?:\.exe)? (?:config|rev-list|rev-parse|merge-tree|diff-tree)\b/i,
        );
      await morePasses();
      expect(launches()).toEqual(all);
    });
    expect(await resolutions(s)).toHaveLength(1);
  });
});
