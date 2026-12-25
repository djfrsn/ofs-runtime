/**
 * What the runtime refuses when a task is started on top of another one, a parent that has not
 * been delivered yet, and a delivery that needs the `gh stack` extension and does not find it
 * (docs/delivery.md). Deterministic: a fake `gh` and a local bare repository, nothing of the
 * network and no real GitHub CLI.
 */
import { join } from "node:path";
import { describe, expect, it, type TestContext } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { writeDeliverFactory } from "../helpers/delivery.js";
import {
  createsPr,
  editsPr,
  extensionList,
  linksStack,
  NO_OPEN_PR,
  NO_OTHER_STACK,
  openPr,
  stackSubcommands,
  viewsPr,
} from "../helpers/fake-gh.js";
import { runStack, setupStack, stackLog } from "../helpers/stack.js";
import { cli, gateIdFrom, present, taskIdFrom, useTemp } from "./helpers.js";
import { keptStart } from "./kept-start.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const PR_11 = "https://github.com/example/demo-app/pull/11";
const PR_12 = "https://github.com/example/demo-app/pull/12";

/** The replies of one delivery of a task that stands on its own. */
const ALONE = [NO_OPEN_PR, createsPr(PR_11), NO_OTHER_STACK];

/** A task that was delivered, in a factory whose delivering stage gets one attempt. */
const PARENT = keptStart(temp, async (within) => {
  const s = await setupStack(within, {
    name: "onto-delivered",
    maxAttempts: 1,
    replies: ALONE,
  });
  return { s, first: await runStack(s, ["run", "Parent."], "one.js") };
});

/** That parent, untouched, for one test. */
async function deliveredParent({
  onTestFinished,
}: Pick<TestContext, "onTestFinished">) {
  const { s, first } = await PARENT(onTestFinished);
  expect(s.registered.code, s.registered.out + s.registered.err).toBe(0);
  return { s, first, parent: taskIdFrom(first.out) };
}

describe("--onto is refused", BESIDE, () => {
  it("names each reason, creates no task and touches no remote", async () => {
    const s = await setupStack(temp, {
      name: "onto-refusals",
      gate: true,
      replies: ALONE,
    });
    // A task of another factory of the same machine.
    const other = writeDeliverFactory(join(temp("other"), "other-factory"), {
      name: "other-factory",
    });
    const registered = await cli(
      ["register", other, "--checkout", `example/demo-app=${s.checkout}`],
      { home: s.home },
    );
    expect(registered.code, registered.out + registered.err).toBe(0);
    const elsewhere = await runStack(
      s,
      ["run", "Elsewhere.", "--factory", "other-factory", "--detach"],
      "one.js",
    );
    const alien = taskIdFrom(elsewhere.out);
    // A task of this factory that has no workspace yet: it is only queued.
    const queued = await runStack(
      s,
      ["run", "Queued.", "--factory", "onto-refusals", "--detach"],
      "one.js",
    );
    const waiting = taskIdFrom(queued.out);
    const ids = async () =>
      [
        ...(await cli(["tasks", "--json"], s.opts)).out.matchAll(
          /"t-[a-z0-9]+"/g,
        ),
      ]
        .map((m) => m[0])
        .toSorted();
    const before = await ids();

    const run = (args: string[]) =>
      runStack(
        s,
        ["run", "Child.", "--factory", "onto-refusals", ...args],
        "two.js",
      );

    const unknown = await run(["--onto", "t-nosuchtask"]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("no task t-nosuchtask on this machine");

    const foreign = await run(["--onto", alien]);
    expect(foreign.code).toBe(2);
    expect(foreign.err).toContain("is a task of factory other-factory");
    expect(foreign.err).toContain("a task of the same factory");

    const noWorktree = await run(["--onto", waiting]);
    expect(noWorktree.code).toBe(2);
    expect(noWorktree.err).toContain("0 git worktree(s)");

    const withStage = await run(["--onto", waiting, "--stage", "implement"]);
    expect(withStage.code).toBe(2);
    expect(withStage.err).toContain(
      "--onto and --stage cannot be given together",
    );

    const cancelled = await cli(["cancel", waiting], s.opts);
    expect(cancelled.code, cancelled.out + cancelled.err).toBe(0);
    const dead = await run(["--onto", waiting]);
    expect(dead.code).toBe(2);
    expect(dead.err).toContain(`task ${waiting} cancelled`);

    // Not one of them created a task or ran a single `gh` command.
    expect(await ids()).toEqual(before);
    expect(s.gh.calls()).toEqual([]);
  });
});

describe("a parent that has not been delivered yet", BESIDE, () => {
  it("is allowed, and the child is delivered as an ordinary pull request", async () => {
    const s = await setupStack(temp, {
      name: "onto-undelivered",
      gate: true,
      replies: [
        NO_OPEN_PR,
        createsPr(PR_11),
        extensionList(true),
        linksStack(),
        NO_OTHER_STACK,
      ],
    });
    // The parent stops at its gate: its workspace and branch exist, and it has no pull request.
    const first = await runStack(s, ["run", "Parent."], "one.js");
    const parent = taskIdFrom(first.out);
    expect(first.out).toContain("waits at a gate");
    expect(
      stackLog(s, parent).some((e) => e.type === "deliver.pull_request"),
    ).toBe(false);

    const second = await runStack(
      s,
      ["run", "Child.", "--onto", parent],
      "two.js",
    );
    const child = present(
      /task (t-[a-z0-9]+) ".+" waits at a gate/.exec(second.out)?.[1],
      "the child task id",
    );
    const answered = await runStack(
      s,
      ["answer", gateIdFrom(second.out), "approve"],
      "two.js",
    );
    expect(answered.out, answered.err).toContain("completed");

    const create = present(
      s.gh.calls().find((c) => c.args[1] === "create"),
      "the gh pr create call",
    ).args;
    expect(create[create.indexOf("--base") + 1]).toBe("main");
    const skipped = present(
      stackLog(s, child).find((e) => e.type === "deliver.stack_skipped"),
      "deliver.stack_skipped",
    );
    expect(
      skipped.type === "deliver.stack_skipped" && skipped.payload.reason,
    ).toContain("has not been delivered yet");
    expect(stackSubcommands(s.gh.calls())).toEqual([]);
    // The parent is still at its gate: a child never delivers its parent.
    expect(stackLog(s, parent).some((e) => e.type === "deliver.pushed")).toBe(
      false,
    );
  });
});

describe("the gh stack extension", BESIDE, () => {
  it("fails the attempt after the pull request is open, and the next attempt links it", async (context) => {
    const { s, parent } = await deliveredParent(context);

    // The extension is missing: the pull request is opened, the attempt fails, and the stage's
    // one re-ask finds the pull request it opened and updates it rather than opening a second.
    s.gh.script([
      viewsPr("OPEN"),
      { ...NO_OPEN_PR, once: true },
      openPr(12, PR_12),
      createsPr(PR_12),
      editsPr(PR_12),
      extensionList(false),
      NO_OTHER_STACK,
    ]);
    const second = await runStack(
      s,
      ["run", "Child.", "--onto", parent],
      "two.js",
    );
    const child = present(
      /task (t-[a-z0-9]+) ".+" failed/.exec(second.out)?.[1],
      "the child task id",
    );
    const text = second.out + second.err;
    expect(text).toContain("gh extension install github/gh-stack");
    expect(text).toContain(PR_12);
    const failed = present(
      stackLog(s, child).find((e) => e.type === "deliver.stack_failed"),
      "deliver.stack_failed",
    );
    expect(
      failed.type === "deliver.stack_failed" && failed.payload,
    ).toMatchObject({
      cause: "stack-extension-missing",
      urls: [PR_11, PR_12],
    });
    // The pull request is open and was not taken back: the log holds it.
    expect(
      stackLog(s, child).some((e) => e.type === "deliver.pull_request"),
    ).toBe(true);
    // One pull request for the parent and one for the child, however many attempts there were.
    expect(s.gh.calls().filter((c) => c.args[1] === "create")).toHaveLength(2);

    // The next attempt, with the extension installed: it links without opening anything again.
    s.gh.script([
      viewsPr("OPEN"),
      openPr(12, PR_12),
      editsPr(PR_12),
      extensionList(true),
      linksStack(),
      NO_OTHER_STACK,
    ]);
    const retried = await runStack(s, ["retry", child], "two.js");
    expect(retried.out, retried.err).toContain("completed");
    const after = s.gh.calls().slice(-5);
    expect(after.map((c) => c.args.slice(0, 2).join(" "))).toEqual([
      "pr view",
      "pr list",
      "pr edit",
      "extension list",
      "stack link",
    ]);
    const linked = present(
      stackLog(s, child).findLast((e) => e.type === "deliver.stack_linked"),
      "deliver.stack_linked",
    );
    expect(
      linked.type === "deliver.stack_linked" && linked.payload.urls,
    ).toEqual([PR_11, PR_12]);
    expect(stackSubcommands(s.gh.calls())).toEqual(["link"]);

    // `ofs doctor` checks the extension for this factory now: its log holds a task started with
    // `--onto` (docs/delivery.md).
    s.gh.script([
      { match: ["auth", "status"], stdout: "Logged in to github.com\n" },
      extensionList(false),
    ]);
    const missing = await cli(["doctor", "--no-sessions"], s.opts);
    expect(missing.out).toMatch(/stacks: .*is not installed/);
    expect(missing.out).toContain("gh extension install github/gh-stack");
    expect(missing.code).not.toBe(0);
    s.gh.script([
      { match: ["auth", "status"], stdout: "Logged in to github.com\n" },
      extensionList(true),
    ]);
    const there = await cli(["doctor", "--no-sessions"], s.opts);
    expect(there.out).toMatch(/stacks: .*is installed/);
  });
});

describe(
  "a parent whose pull request merged after the child's was opened",
  BESIDE,
  () => {
    it("retargets the child's pull request to the default base and links nothing", async (context) => {
      const { s, parent } = await deliveredParent(context);
      const parentBranch = `ofs/${parent}`;

      // The first visit of the delivering stage stacks on the open parent; `verify` sends the task
      // back once, and by the second visit the parent's pull request is merged.
      s.gh.script([
        { ...viewsPr("OPEN"), once: true },
        viewsPr("MERGED"),
        { ...NO_OPEN_PR, once: true },
        openPr(12, PR_12),
        createsPr(PR_12),
        editsPr(PR_12),
        extensionList(true),
        linksStack(),
        NO_OTHER_STACK,
      ]);
      const second = await runStack(
        s,
        ["run", "Child.", "--onto", parent],
        "two.js",
        { deliverTwice: true },
      );
      const child = present(
        /task (t-[a-z0-9]+) ".+" completed/.exec(second.out)?.[1],
        "the child task id",
      );

      // The update carries the new base, so the pull request is not left on the parent's branch.
      const edit = present(
        s.gh.calls().find((c) => c.args[1] === "edit"),
        "the gh pr edit call",
      ).args;
      expect(edit[edit.indexOf("--base") + 1]).toBe("main");
      // And the log says the same: opened against the parent, updated against the default base.
      const bases = stackLog(s, child)
        .filter((e) => e.type === "deliver.pull_request")
        .map((e) => (e.type === "deliver.pull_request" ? e.payload.base : ""));
      expect(bases).toEqual([parentBranch, "main"]);
      const stacked = stackLog(s, child).filter((e) =>
        e.type.startsWith("deliver.stack_"),
      );
      expect(stacked.map((e) => e.type)).toEqual([
        "deliver.stack_linked",
        "deliver.stack_skipped",
      ]);
      // Only the first visit linked; nothing was linked again and no other subcommand was run.
      expect(stackSubcommands(s.gh.calls())).toEqual(["link"]);
    });
  },
);

// A failing `gh stack link` and a stage that declares its own base are in
// `test/deliver/stack.test.ts`: they are decided before anything is pushed, so they need no task.
