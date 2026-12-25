/**
 * Stacked pull requests (docs/delivery.md): a task started on top of another one is prepared from
 * that task's branch, its pull request is opened against that branch, and `gh stack link` is given
 * the URLs of the pull requests of the chain, bottom to top. A fake `gh` and a local bare
 * repository stand in for GitHub; nothing reaches the network.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, type TestContext } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { BESIDE } from "../helpers/beside.js";
import { git, refsOf } from "../helpers/delivery.js";
import {
  createsPr,
  extensionList,
  linksStack,
  NO_OPEN_PR,
  NO_OTHER_STACK,
  stackSubcommands,
  viewsPr,
  type GhCall,
} from "../helpers/fake-gh.js";
import {
  runStack,
  setupStack,
  stackLog,
  type StackSetup,
} from "../helpers/stack.js";
import { present, taskIdFrom, useTemp, saysOf } from "./helpers.js";
import { keptStart } from "./kept-start.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

/** The URL of a pull request of the demo repository. */
function prUrl(number: number): string {
  return `https://github.com/example/demo-app/pull/${number}`;
}

/** The replies of one delivery of a task that stands on its own. */
const ALONE = [NO_OPEN_PR, createsPr(prUrl(11)), NO_OTHER_STACK];

/** A task that stands on its own and was delivered: the parent of every other task here. */
const PARENT = keptStart(temp, async (within) => {
  const s = await setupStack(within, { name: "deliver-stack", replies: ALONE });
  return { s, first: await runStack(s, ["run", "One."], "one.js") };
});

/** That parent, untouched, for one test. */
async function deliveredParent({
  onTestFinished,
}: Pick<TestContext, "onTestFinished">) {
  const { s, first } = await PARENT(onTestFinished);
  expect(s.registered.code, s.registered.out + s.registered.err).toBe(0);
  return { s, first, parent: taskIdFrom(first.out) };
}

/** The replies of one delivery that stacks on an open parent. */
function stacksOn(number: number, stack?: string) {
  return [
    viewsPr("OPEN"),
    NO_OPEN_PR,
    createsPr(prUrl(number)),
    extensionList(true),
    stack === undefined ? linksStack() : linksStack(stack),
    NO_OTHER_STACK,
  ];
}

/**
 * The id of the task that completed. A run that mentions another task (the one it is on top of)
 * has more than one id in its output, so the line of the result is the one to read.
 */
function completedTask(out: string): string {
  return present(
    /task (t-[a-z0-9]+) ".+" completed/.exec(out)?.[1],
    "the id of the completed task",
  );
}

/** The calls of the fake whose first words are `words`. */
function callsOf(calls: readonly GhCall[], ...words: string[]): GhCall[] {
  return calls.filter((c) => words.every((w, i) => c.args[i] === w));
}

/** The body of the description a `gh` call was given. */
function bodyOf(args: readonly string[]): string {
  return readFileSync(
    present(args[args.indexOf("--body-file") + 1], "the body file"),
    "utf8",
  );
}

/** The first event of `type` in the log; the test fails when there is none. */
function eventOf(events: readonly OfsEvent[], type: string): OfsEvent {
  return present(
    events.find((e) => e.type === type),
    type,
  );
}

/** The child's base is the parent's branch tip, and its diff is its own change only. */
function expectBaseAndDiff(
  s: StackSetup,
  at: { child: string; childBranch: string; parentTip: string },
): void {
  const prepared = eventOf(stackLog(s, at.child), "workspace.prepared");
  expect(
    prepared.type === "workspace.prepared" && prepared.payload,
  ).toMatchObject({
    baseCommit: at.parentTip,
    repos: [{ branch: at.childBranch, baseCommit: at.parentTip }],
  });
  const changed = git(
    s.checkout,
    "diff",
    "--name-only",
    `${at.parentTip}..refs/heads/${at.childBranch}`,
  );
  expect(changed.split("\n").toSorted()).toEqual(["bye.js"]);
}

/** Only the child's branch reached the remote: every other ref is as it was (decision 234). */
function expectOnlyChildPushed(
  s: StackSetup,
  childBranch: string,
  before: readonly string[],
): void {
  const after = refsOf(s.remote);
  const head = git(s.checkout, "rev-parse", `refs/heads/${childBranch}`);
  expect(after.filter((ref) => !before.includes(ref))).toEqual([
    `refs/heads/${childBranch} ${head}`,
  ]);
  expect(before.every((ref) => after.includes(ref))).toBe(true);
}

/** What a reader sees: which task it is on top of, and that it is in a stack. */
async function expectReaderSeesTheStack(
  s: StackSetup,
  at: { child: string; parent: string; parentBranch: string },
): Promise<void> {
  const show = await runStack(s, ["show", at.child], "bye.js");
  expect(show.out).toContain(
    `on top of: task ${at.parent} (branch ${at.parentBranch})`,
  );
  expect(show.out).toContain("stack: 2 pull requests, bottom to top");
  const log = await runStack(s, ["log", at.child], "bye.js");
  expect(log.out).toContain("stack created with 2 pull requests");
}

describe("a task on top of another task", BESIDE, () => {
  it("is prepared from the parent's branch and stacked on its pull request", async (context) => {
    const { s, first, parent } = await deliveredParent(context);
    expect(first.err).toBe("");
    expect(first.out).toMatch(saysOf(parent, "completed"));
    const parentBranch = `ofs/${parent}`;
    const parentTip = git(
      s.checkout,
      "rev-parse",
      `refs/heads/${parentBranch}`,
    );
    const before = refsOf(s.remote);

    s.gh.script(stacksOn(12, "https://github.com/example/demo-app/stacks/3"));
    const second = await runStack(
      s,
      ["run", "Add a farewell.", "--onto", parent],
      "bye.js",
    );
    expect(second.err).toBe("");
    const child = completedTask(second.out);
    expect(second.out).toMatch(saysOf(child, "completed"));
    const childBranch = `ofs/${child}`;
    expectBaseAndDiff(s, { child, childBranch, parentTip });

    // The pull request goes against the parent's branch, not the remote's default one.
    const create = present(
      callsOf(s.gh.calls(), "pr", "create").at(-1),
      "the gh pr create call of the child",
    ).args;
    expect(create[create.indexOf("--base") + 1]).toBe(parentBranch);
    expect(create[create.indexOf("--head") + 1]).toBe(childBranch);
    // The description says which pull request it is stacked on, as a link built from the log.
    expect(bodyOf(create)).toContain(`Stacked on [#11](${prUrl(11)}).`);

    // `gh stack link` was given pull request URLs only, bottom to top, and no other `gh stack`
    // subcommand was ever run.
    const link = present(
      callsOf(s.gh.calls(), "stack", "link").at(0),
      "the gh stack link call",
    ).args;
    expect(link).toEqual(["stack", "link", prUrl(11), prUrl(12)]);
    expect(stackSubcommands(s.gh.calls())).toEqual(["link"]);

    const linked = eventOf(stackLog(s, child), "deliver.stack_linked");
    expect(
      linked.type === "deliver.stack_linked" && linked.payload,
    ).toMatchObject({
      onto: parent,
      urls: [prUrl(11), prUrl(12)],
      result: "created",
      stack: "https://github.com/example/demo-app/stacks/3",
    });

    expectOnlyChildPushed(s, childBranch, before);
    await expectReaderSeesTheStack(s, { child, parent, parentBranch });
  });

  it("adds the third pull request of a chain to the stack that exists", async (context) => {
    const { s, parent: a } = await deliveredParent(context);

    s.gh.script(stacksOn(12));
    const second = await runStack(s, ["run", "Two.", "--onto", a], "two.js");
    const b = completedTask(second.out);
    expect(second.out).toMatch(saysOf(b, "completed"));

    s.gh.script(stacksOn(13));
    const third = await runStack(s, ["run", "Three.", "--onto", b], "three.js");
    const c = completedTask(third.out);
    expect(third.out).toMatch(saysOf(c, "completed"));

    // The chain was read from the log and asked about with `gh pr view`: the parent, then its
    // own parent. The stack is the three pull requests, bottom to top.
    const views = callsOf(s.gh.calls(), "pr", "view").map(
      (call) => call.args[2],
    );
    expect(views).toEqual(["11", "12", "11"]);
    const links = callsOf(s.gh.calls(), "stack", "link").map((call) =>
      call.args.slice(2),
    );
    expect(links).toEqual([
      [prUrl(11), prUrl(12)],
      [prUrl(11), prUrl(12), prUrl(13)],
    ]);
    const linked = eventOf(stackLog(s, c), "deliver.stack_linked");
    expect(
      linked.type === "deliver.stack_linked" && linked.payload.result,
    ).toBe("added");
    expect(stackSubcommands(s.gh.calls())).toEqual(["link", "link"]);
  });
});

describe("a delivery without a stack", BESIDE, () => {
  it("delivers against the default base when the parent's pull request is merged", async (context) => {
    const { s, parent } = await deliveredParent(context);

    s.gh.script([
      viewsPr("MERGED"),
      NO_OPEN_PR,
      createsPr(prUrl(12)),
      extensionList(true),
      linksStack(),
      NO_OTHER_STACK,
    ]);
    const second = await runStack(
      s,
      ["run", "Two.", "--onto", parent],
      "two.js",
    );
    const child = completedTask(second.out);
    expect(second.out).toMatch(saysOf(child, "completed"));

    const create = present(
      callsOf(s.gh.calls(), "pr", "create").at(-1),
      "the gh pr create call of the child",
    ).args;
    expect(create[create.indexOf("--base") + 1]).toBe("main");
    expect(bodyOf(create)).not.toContain("Stacked on");
    // Nothing was linked, and the extension was not even looked for.
    expect(stackSubcommands(s.gh.calls())).toEqual([]);
    expect(callsOf(s.gh.calls(), "extension")).toEqual([]);
    const skipped = eventOf(stackLog(s, child), "deliver.stack_skipped");
    expect(
      skipped.type === "deliver.stack_skipped" && skipped.payload,
    ).toMatchObject({ onto: parent, base: "main" });
    expect(
      skipped.type === "deliver.stack_skipped" && skipped.payload.reason,
    ).toContain("merged");
  });

  it("never calls gh stack or gh extension for a plain delivery", async (context) => {
    const { s, first: run } = await deliveredParent(context);
    expect(run.err).toBe("");
    expect(run.out).toContain("completed");
    expect(s.gh.calls().map((c) => c.args[0])).toEqual(["pr", "pr"]);
    const task = taskIdFrom(run.out);
    expect(
      stackLog(s, task).some((e) => e.type.startsWith("deliver.stack")),
    ).toBe(false);

    // `ofs doctor` asks nothing about the extension for a factory with no task on top of another.
    s.gh.script([
      { match: ["auth", "status"], stdout: "Logged in to github.com\n" },
    ]);
    const doctor = await runStack(s, ["doctor", "--no-sessions"], "one.js");
    expect(doctor.out).toMatch(/delivery: .*signed in/);
    expect(doctor.out).not.toContain("stacks:");
    expect(callsOf(s.gh.calls(), "extension")).toEqual([]);
  });
});
