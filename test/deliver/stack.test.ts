/**
 * The stack of a delivery, read and built from the log (docs/delivery.md): which parents the chain
 * holds, which branch the pull request goes against, and what `gh stack link` is given. The `gh`
 * of these tests is a function, so they run without a process, a repository or a network.
 */
import { describe, expect, it } from "vitest";
import {
  EVENT_SCHEMA_VERSION,
  type OfsEvent,
  type PayloadMap,
} from "../../src/exec/events.js";
import { editPullRequest } from "../../src/deliver/pr.js";
import { linkStack, planStack } from "../../src/deliver/stack.js";
import type { TaskOnto } from "../../src/deliver/stack-types.js";
import type { DeliveryTarget, RunTool } from "../../src/deliver/target.js";
import type { ProgramResult } from "../../src/deliver/programs.js";

const TARGET: DeliveryTarget = {
  dir: "/workspace/demo-app",
  repository: "github:example/demo-app",
  branch: "ofs/t-child",
  remote: "origin",
  base: "main",
};

const AT = { visit: 1, attempt: 1 };
const url = (number: number) =>
  `https://github.com/example/demo-app/pull/${number}`;

/** One call the fake `gh` of a test was given, and what it answered. */
interface FakeRun {
  run: RunTool;
  calls: string[][];
}

/** A `gh` that answers each call by its first two words; anything else exits 0 with no output. */
function fakeRun(answers: Record<string, Partial<ProgramResult>>): FakeRun {
  const calls: string[][] = [];
  return {
    calls,
    run: (_file, args) => {
      calls.push([...args]);
      const answer = answers[args.slice(0, 2).join(" ")] ?? {};
      return Promise.resolve({
        code: answer.code ?? 0,
        stdout: answer.stdout ?? "",
        stderr: answer.stderr ?? "",
        timedOut: false,
      });
    },
  };
}

/** The envelope every event of a log carries; only the payload matters to these readers. */
interface Envelope {
  schemaVersion: typeof EVENT_SCHEMA_VERSION;
  id: string;
  seq: number;
  time: string;
  factoryId: string;
  runId: string;
  taskId: string;
}

function envelope(taskId: string): Envelope {
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: "e-000000000",
    seq: 1,
    time: "2026-12-19T00:00:00.000Z",
    factoryId: "demo-0000",
    runId: `${taskId}/root`,
    taskId,
  };
}

/** A `task.created` of a task, with the task it was started on top of when it has one. */
function created(taskId: string, onto?: TaskOnto): OfsEvent {
  const payload: PayloadMap["task.created"] = {
    request: "do the thing",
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
  if (onto !== undefined) payload.onto = onto;
  return { ...envelope(taskId), type: "task.created", payload };
}

/** The `deliver.pull_request` of a task that was delivered. */
function delivered(taskId: string, number: number): OfsEvent {
  return {
    ...envelope(taskId),
    type: "deliver.pull_request",
    payload: {
      ...AT,
      action: "opened",
      url: url(number),
      number,
      base: "main",
      head: `ofs/${taskId}`,
      commit: "0".repeat(40),
      draft: false,
    },
  };
}

/**
 * The logs of a chain: `t-a` delivered #11, `t-b` on top of it delivered #12. `t-loop` is a log
 * that says a task is on top of itself, which the log of a run never holds (a parent exists
 * before the task on top of it) and the walk must still end on.
 */
const CHAIN = new Map([
  ["t-a", [created("t-a"), delivered("t-a", 11)]],
  [
    "t-b",
    [created("t-b", { task: "t-a", branch: "ofs/t-a" }), delivered("t-b", 12)],
  ],
  ["t-queued", [created("t-queued")]],
  [
    "t-loop",
    [
      created("t-loop", { task: "t-loop", branch: "ofs/t-loop" }),
      delivered("t-loop", 14),
    ],
  ],
]);

const onB: TaskOnto = { task: "t-b", branch: "ofs/t-b" };
const onA: TaskOnto = { task: "t-a", branch: "ofs/t-a" };

function plan(
  events: readonly OfsEvent[],
  gh: FakeRun,
  declaredBase?: string,
): ReturnType<typeof planStack> {
  return planStack({
    events,
    logOf: (taskId) => CHAIN.get(taskId) ?? [],
    declaredBase,
    gh: "gh",
    target: TARGET,
    run: gh.run,
  });
}

/** What `gh extension list` prints where the extension is installed. */
const INSTALLED = "gh stack\tgithub/gh-stack\tv0.2.1\n";

const OPEN = { stdout: '{"number":11,"state":"OPEN","url":"u"}\n' };
const MERGED = { stdout: '{"number":11,"state":"MERGED","url":"u"}\n' };

describe("planStack", () => {
  it("plans nothing, and asks gh nothing, for a task on top of no task", async () => {
    const gh = fakeRun({});
    expect(await plan([created("t-child")], gh)).toEqual({});
    expect(gh.calls).toEqual([]);
  });

  it("walks the chain bottom to top while gh says each parent is open", async () => {
    const gh = fakeRun({ "pr view": OPEN });
    const planned = await plan([created("t-child", onB)], gh);
    expect("plan" in planned && planned.plan).toMatchObject({
      onto: onB,
      open: [
        { task: "t-a", branch: "ofs/t-a", url: url(11), number: 11 },
        { task: "t-b", branch: "ofs/t-b", url: url(12), number: 12 },
      ],
    });
    // The parent first, then its own parent; each by the number of its own pull request.
    expect(gh.calls.map((args) => args.slice(0, 3))).toEqual([
      ["pr", "view", "12"],
      ["pr", "view", "11"],
    ]);
  });

  // No limit cuts the chain short (decision 317); a log that names a task on top of itself
  // ends the walk at the task it has already seen instead of looping.
  it("ends the walk at a task it has already seen", async () => {
    const gh = fakeRun({ "pr view": OPEN });
    const planned = await plan(
      [created("t-child", { task: "t-loop", branch: "ofs/t-loop" })],
      gh,
    );
    expect("plan" in planned && planned.plan?.open).toEqual([
      { task: "t-loop", branch: "ofs/t-loop", url: url(14), number: 14 },
    ]);
    expect(gh.calls).toHaveLength(1);
  });

  it("stops at a parent whose pull request is not open, and says why", async () => {
    const gh = fakeRun({ "pr view": MERGED });
    const planned = await plan([created("t-child", onA)], gh);
    expect("plan" in planned && planned.plan?.open).toEqual([]);
    expect("plan" in planned && planned.plan?.reason).toContain("merged");
  });

  it("stops at a parent that has not been delivered, without asking gh", async () => {
    const gh = fakeRun({});
    const planned = await plan(
      [created("t-child", { task: "t-queued", branch: "ofs/t-queued" })],
      gh,
    );
    expect("plan" in planned && planned.plan?.reason).toContain(
      "has not been delivered yet",
    );
    expect(gh.calls).toEqual([]);
  });

  it("stops at a parent that was opened again and delivers from another branch now", async () => {
    const gh = fakeRun({});
    const planned = await plan(
      [created("t-child", { task: "t-a", branch: "ofs/t-a-before" })],
      gh,
    );
    expect("plan" in planned && planned.plan?.reason).toBe(
      "task t-a was opened again and is on the branch ofs/t-a now",
    );
    expect(gh.calls).toEqual([]);
  });

  it("fails the attempt when gh cannot say whether the parent is open", async () => {
    const gh = fakeRun({ "pr view": { code: 1, stderr: "could not resolve" } });
    const planned = await plan([created("t-child", onA)], gh);
    expect("problem" in planned && planned.problem.reason).toContain(
      "gh pr view 11",
    );
  });

  // The stage's own base wins (decision 309), so the pull request does not sit on the
  // parent's branch and nothing is asked of `gh` about it.
  it("plans no stack when the stage declares its base", async () => {
    const gh = fakeRun({ "pr view": OPEN });
    const planned = await plan([created("t-child", onA)], gh, "main");
    expect("plan" in planned && planned.plan).toMatchObject({
      onto: onA,
      open: [],
    });
    expect("plan" in planned && planned.plan?.reason).toContain(
      "x-ofs.deliver.base",
    );
    expect(gh.calls).toEqual([]);
  });
});

/** The plan of a child of `t-a`, whose pull request #11 is open. */
async function planOnA(gh: FakeRun) {
  const planned = await plan([created("t-child", onA)], gh);
  if (!("plan" in planned) || planned.plan === undefined)
    throw new Error("the test needs a plan");
  return planned.plan;
}

/**
 * The update of a pull request that is already open carries the target branch, so a child whose
 * parent merged is retargeted and the base the log records is the base it has (316).
 */
describe("editPullRequest", () => {
  it("gives gh pr edit the base of this delivery", async () => {
    const gh = fakeRun({ "pr edit": { stdout: `${url(12)}\n` } });
    const edited = await editPullRequest({
      gh: "gh",
      target: { ...TARGET, base: "main" },
      found: { number: 12, url: url(12), draft: false },
      title: "Add the farewell",
      bodyFile: "/tmp/body.md",
      run: gh.run,
    });
    expect(edited).toMatchObject({ number: 12, action: "updated" });
    const args = gh.calls[0] ?? [];
    expect(args.slice(0, 3)).toEqual(["pr", "edit", "12"]);
    expect(args[args.indexOf("--base") + 1]).toBe("main");
  });

  // Seen for real: GitHub refuses the change of the base of a pull request in a stack (320).
  it("updates without the base when GitHub keeps a stacked pull request on its branch", async () => {
    const calls: string[][] = [];
    const edited = await editPullRequest({
      gh: "gh",
      target: { ...TARGET, base: "main" },
      found: { number: 12, url: url(12), draft: false, base: "ofs/t-a" },
      title: "Add the farewell",
      bodyFile: "/tmp/body.md",
      run: (_file, args) => {
        calls.push([...args]);
        const refused = args.includes("--base");
        return Promise.resolve({
          code: refused ? 1 : 0,
          stdout: "",
          stderr: refused
            ? "GraphQL: Cannot change the base branch because the pull request is part of a stack. (updatePullRequest)\n"
            : "",
          timedOut: false,
        });
      },
    });
    expect(edited).toMatchObject({ action: "updated", keptBase: "ofs/t-a" });
    expect(calls).toHaveLength(2);
    expect(calls[1]).not.toContain("--base");
    expect(calls[1]).toContain("--title");
  });

  it("fails as before when gh pr edit fails for another reason", async () => {
    const gh = fakeRun({ "pr edit": { code: 1, stderr: "HTTP 502\n" } });
    const edited = await editPullRequest({
      gh: "gh",
      target: { ...TARGET, base: "main" },
      found: { number: 12, url: url(12), draft: false, base: "ofs/t-a" },
      title: "Add the farewell",
      bodyFile: "/tmp/body.md",
      run: gh.run,
    });
    expect(edited).toMatchObject({ problem: { cause: "gh-failed" } });
    expect(gh.calls).toHaveLength(1);
  });
});

describe("linkStack", () => {
  it("gives gh stack link the URLs only, bottom to top", async () => {
    const gh = fakeRun({
      "pr view": OPEN,
      "extension list": { stdout: INSTALLED },
      "stack link": { stdout: "" },
    });
    const linked = await linkStack({
      plan: await planOnA(gh),
      at: AT,
      pr: { url: url(12), number: 12 },
      base: "ofs/t-a",
      gh: "gh",
      target: TARGET,
      run: gh.run,
    });
    expect(gh.calls.at(-1)).toEqual(["stack", "link", url(11), url(12)]);
    expect(gh.calls.at(-2)).toEqual(["extension", "list"]);
    expect(linked.linked).toMatchObject({
      onto: "t-a",
      urls: [url(11), url(12)],
      result: "created",
    });
    expect(linked.problem).toBeUndefined();
  });

  it("fails the attempt with the command that installs the extension", async () => {
    const gh = fakeRun({
      "pr view": OPEN,
      "extension list": { stdout: "gh dash\tdlvhdr/gh-dash\tv4\n" },
    });
    const outcome = await linkStack({
      plan: await planOnA(gh),
      at: AT,
      pr: { url: url(12), number: 12 },
      base: "ofs/t-a",
      gh: "gh",
      target: TARGET,
      run: gh.run,
    });
    expect(outcome.failed).toMatchObject({
      cause: "stack-extension-missing",
      urls: [url(11), url(12)],
    });
    expect(outcome.problem).toContain("gh extension install github/gh-stack");
    expect(outcome.problem).toContain(url(12));
    // Nothing else of `gh stack` was tried after it was not found.
    expect(gh.calls.some((args) => args[0] === "stack")).toBe(false);
  });

  it("runs no gh stack command when an address is not a pull request's", async () => {
    const gh = fakeRun({
      "pr view": OPEN,
      "extension list": { stdout: INSTALLED },
    });
    const outcome = await linkStack({
      plan: await planOnA(gh),
      at: AT,
      // The extension would read this as a branch name and push it.
      pr: { url: "ofs/t-other", number: 12 },
      base: "ofs/t-a",
      gh: "gh",
      target: TARGET,
      run: gh.run,
    });
    expect(outcome.failed).toMatchObject({ cause: "stack-failed" });
    expect(outcome.problem).toContain("is not the address of a pull request");
    expect(gh.calls.some((args) => args[0] === "stack")).toBe(false);
  });

  it("fails the attempt and leaves the pull request when the link fails", async () => {
    const gh = fakeRun({
      "pr view": OPEN,
      "extension list": { stdout: INSTALLED },
      "stack link": {
        code: 1,
        stderr: "stacks are not enabled for this repository\n",
      },
    });
    const outcome = await linkStack({
      plan: await planOnA(gh),
      at: AT,
      pr: { url: url(12), number: 12 },
      base: "ofs/t-a",
      gh: "gh",
      target: TARGET,
      run: gh.run,
    });
    expect(outcome.failed).toMatchObject({ cause: "stack-failed" });
    expect(outcome.problem).toContain("stacks are not enabled");
    expect(outcome.problem).toContain("nothing was taken back");
    // One `gh stack` command, and it is `link`: never `submit`, `sync`, `push` or `rebase`.
    expect(gh.calls.filter((args) => args[0] === "stack")).toEqual([
      ["stack", "link", url(11), url(12)],
    ]);
  });

  it("says a pull request was added to the stack of a chain already linked", async () => {
    const gh = fakeRun({
      "pr view": OPEN,
      "extension list": { stdout: INSTALLED },
      "stack link": {
        stdout: "stack: https://github.com/example/demo-app/stacks/3\n",
      },
    });
    const planned = await plan([created("t-child", onB)], gh);
    if (!("plan" in planned) || planned.plan === undefined)
      throw new Error("the test needs a plan");
    const linked = await linkStack({
      plan: planned.plan,
      at: AT,
      pr: { url: url(13), number: 13 },
      base: "ofs/t-b",
      gh: "gh",
      target: TARGET,
      run: gh.run,
    });
    expect(linked.linked).toMatchObject({
      urls: [url(11), url(12), url(13)],
      result: "added",
      stack: "https://github.com/example/demo-app/stacks/3",
    });
  });

  it("skips the stack and says why when no parent has an open pull request", async () => {
    const gh = fakeRun({ "pr view": MERGED });
    const outcome = await linkStack({
      plan: await planOnA(gh),
      at: AT,
      pr: { url: url(12), number: 12 },
      base: "main",
      gh: "gh",
      target: TARGET,
      run: gh.run,
    });
    expect(outcome.skipped).toMatchObject({ onto: "t-a", base: "main" });
    expect(outcome.skipped?.reason).toContain("merged");
    expect(outcome.failed).toBeUndefined();
    expect(outcome.problem).toBeUndefined();
    expect(gh.calls.some((args) => args[0] === "extension")).toBe(false);
  });
});

describe("linkStack after GitHub kept a stacked pull request on its branch", () => {
  it("says it stayed there, and runs no gh stack command", async () => {
    const gh = fakeRun({ "pr view": MERGED });
    const outcome = await linkStack({
      plan: await planOnA(gh),
      at: AT,
      pr: { url: url(12), number: 12 },
      base: "ofs/t-a",
      keptBase: "ofs/t-a",
      asked: "main",
      gh: "gh",
      target: TARGET,
      run: gh.run,
    });
    expect(outcome.skipped).toMatchObject({ onto: "t-a", base: "ofs/t-a" });
    expect(outcome.skipped?.reason).toContain("stays open against ofs/t-a");
    expect(outcome.skipped?.reason).toContain("was not moved to main");
    expect(outcome.problem).toBeUndefined();
    expect(gh.calls.some((args) => args[0] === "stack")).toBe(false);
  });
});
