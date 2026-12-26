// @module-tag protection
/**
 * The branch a model chooses for a task (docs/delivery.md, "A branch chosen by a model"): from
 * `ofs run --branch auto` to the landing, with a local bare repository as the remote and the
 * scripted agent.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import {
  FakeAgent,
  type FakeReply,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { TurnRequest } from "../../src/model/types.js";
import { makeBranch } from "../../src/registry/new-branch.js";
import { startTask } from "../../src/runtime/api.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { git } from "../helpers/delivery.js";
import {
  closeBeforeRemoval,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
} from "./helpers.js";
import { branchSetup, payloadOf } from "./task-branch-kit.js";

const temp = useTemp();
const WHY = "It says so.";
const NAME = "branch-factory";

const answers = (reply: FakeRule["reply"]): FakeRule[] => [
  { kind: "branch", reply },
];
const says = (result: Record<string, string>): FakeReply => ({
  result: { why: WHY, ...result },
});

/** A home whose model answers the question about the branch with `answer`. */
async function setUp(answer: FakeRule["reply"], base?: string) {
  const at = await branchSetup(temp, base, answers(answer));
  // The kit's `epic` stands where the epics' folder is to be.
  git(at.remote, "branch", "-m", "epic", "release");
  git(at.remote, "branch", "epic/checkout", at.develop);
  const heads = () =>
    git(
      at.remote,
      "for-each-ref",
      "--format=%(objectname) %(refname)",
      "refs/heads",
    )
      .split("\n")
      .filter((line) => !line.includes("refs/heads/ofs/"));
  return {
    ...at,
    heads,
    asked: () => at.turns().filter(({ kind }) => kind === "branch"),
    base: (task: string) => payloadOf(at.events(task), "workspace.prepared"),
    chosen: (task: string) => payloadOf(at.events(task), "branch.chosen"),
  };
}

it("AC1: a request that continues an epic begins from its branch, and the record says why", async () => {
  const at = await setUp(says({ use: "existing", branch: "epic/checkout" }));
  const before = at.heads();
  const ran = await at.run(
    "Add file one, as the next step of the checkout epic",
    "--branch",
    "auto",
  );
  const task = taskIdFrom(ran.out);
  expect(at.base(task)).toMatchObject({ baseCommit: at.develop });
  expect(payloadOf(at.events(task), "deliver.pull_request")).toMatchObject({
    base: "epic/checkout",
  });
  const shown = await at.show(task);
  expect(shown).toContain(
    "target branch: epic/checkout (starts from it and lands on it)",
  );
  expect(shown).toContain(
    `branch chosen: epic/checkout, which was there: ${WHY}`,
  );
  expect(at.heads()).toEqual(before);

  // One turn, without tools and with nothing of the repository but the names of its branches.
  const [turn] = at.asked();
  expect(at.asked()).toHaveLength(1);
  expect(turn?.prompt).toContain("the next step of the checkout epic");
  expect(turn?.prompt).toMatch(/^epic\/checkout$/m);
  expect(turn?.prompt).toContain("The usual branch is main.");
  // A later run of the task asks nothing again.
  await at.ofs("answer", gateIdFrom(ran.out), "ship");
  expect(at.asked()).toHaveLength(1);
  expect(at.files("epic/checkout")).toContain("one.txt");
}, 60_000);

it("AC2: a new branch is made from the newest commit of the one named, and the task lands there", async () => {
  const at = await setUp(
    says({ use: "new", branch: "epic/gifts", from: "hotfix" }),
  );
  at.push("hotfix", "one.md");
  git(at.checkout, "fetch", "-q", "origin");
  // Newer than what the checkout last fetched.
  const newest = at.push("hotfix", "two.md");
  const before = at.heads();
  const ran = await at.run("Add file one on a branch", "--branch", "auto");
  const task = taskIdFrom(ran.out);
  expect(at.heads()).toEqual(
    [...before, `${newest} refs/heads/epic/gifts`].toSorted((a, b) =>
      a.slice(41).localeCompare(b.slice(41)),
    ),
  );
  expect(at.base(task)).toMatchObject({ baseCommit: newest });
  expect(at.chosen(task)).toEqual({
    use: "new",
    branch: "epic/gifts",
    from: "hotfix",
    commits: [{ repository: "github:example/demo-app", commit: newest }],
    why: WHY,
  });
  expect(await at.show(task)).toContain(
    `branch chosen: epic/gifts, made from hotfix at ${newest.slice(0, 12)}: ${WHY}`,
  );
  const landed = await at.ofs("answer", gateIdFrom(ran.out), "ship");
  expect(landed.code, landed.out + landed.err).toBe(0);
  expect(at.files("epic/gifts")).toContain("one.txt");
  expect(git(at.remote, "rev-parse", "hotfix")).toBe(newest);
}, 60_000);

it.each([
  [undefined, "main"],
  ["develop", "develop"],
])(
  "AC3: an ordinary request begins from the factory's branch (declared: %s) and makes none",
  async (declared, branch) => {
    const at = await setUp(says({ use: "default" }), declared);
    const before = at.heads();
    const ran = await at.run("Add file one", "--branch", "auto");
    const task = taskIdFrom(ran.out);
    expect(at.base(task)).toMatchObject({
      baseCommit: git(at.remote, "rev-parse", branch),
    });
    expect(payloadOf(at.events(task), "deliver.pull_request")).toMatchObject({
      base: branch,
    });
    expect(at.heads()).toEqual(before);
    expect(await at.show(task)).toContain(
      `branch chosen: the factory's: ${WHY}`,
    );
  },
  60_000,
);

const fails = (): FakeReply => {
  throw new Error("the agent is gone");
};

describe("AC4: an answer that cannot be used", () => {
  it.each<[string, FakeRule["reply"], string]>([
    [
      "a new branch that exists",
      says({ use: "new", branch: "release", from: "main" }),
      "example/demo-app has release already",
    ],
    [
      "one that is there in other letters",
      says({ use: "new", branch: "Develop", from: "main" }),
      "has develop already",
    ],
    [
      "one below a branch that exists",
      says({ use: "new", branch: "release/two", from: "main" }),
      "has release already",
    ],
    [
      "a name git does not accept",
      says({ use: "new", branch: "a..b", from: "main" }),
      "git does not accept the name",
    ],
    [
      "an option for a name",
      says({ use: "new", branch: "--mirror", from: "main" }),
      "git does not accept the name",
    ],
    [
      "a new branch from one that is not there",
      says({ use: "new", branch: "gifts", from: "nowhere" }),
      'cut from "nowhere"',
    ],
    [
      "an existing branch that is not there",
      says({ use: "existing", branch: "epik" }),
      'the branch "epik", which is not there',
    ],
    ["no reason", { result: { use: "default" } }, 'with a "why"'],
    ["no block", { raw: "Take epic." }, "no ofs-result block"],
    [
      "a cut turn",
      { ...says({ use: "default" }), stopReason: "max_tokens" },
      "max_tokens",
    ],
    ["no agent", fails, "the agent is gone"],
  ])(
    "goes on from the factory's branch: %s",
    async (_, answer, why) => {
      const at = await setUp(answer);
      const before = at.heads();
      const ran = await at.run("Add file one", "--branch", "auto");
      const task = taskIdFrom(ran.out);
      expect(at.heads()).toEqual(before);
      expect(at.base(task)).toMatchObject({
        baseCommit: git(at.remote, "rev-parse", "main"),
      });
      const shown = await at.show(task);
      expect(shown).toContain(
        "branch chosen: the factory's, because no choice",
      );
      expect(shown).toContain(why);
      // It waits at the factory's own gate and nowhere before it.
      expect(shown).toContain("waiting_gate");
      expect(at.asked()).toHaveLength(1);
    },
    60_000,
  );

  it("never moves a branch that came between the look and the push", async () => {
    const at = await setUp(says({ use: "default" }));
    const main = git(at.remote, "rev-parse", "main");
    const other = at.epic;
    // It is ahead of main: a plain push of it would move the branch on, and be taken.
    git(at.checkout, "fetch", "-q", "origin", "release");
    git(at.remote, "branch", "late", main);
    expect(await makeBranch(at.checkout, "late", other)).toContain(
      "has a branch of that name already",
    );
    expect(git(at.remote, "rev-parse", "late")).toBe(main);
  });
});

it("AC5: no model is asked about the branch of a task started without the choice", async () => {
  const at = await setUp(says({ use: "existing", branch: "release" }));
  const plain = await at.run("Add file one");
  const named = await at.run("Add file two", "--branch", "release");
  expect(at.asked()).toEqual([]);
  for (const { out } of [plain, named]) {
    expect(at.chosen(taskIdFrom(out))).toBeUndefined();
    expect(await at.show(taskIdFrom(out))).not.toContain("branch chosen");
  }
}, 60_000);

it("a queued task says that the choice is still to come, and a choice beside --onto is refused", async () => {
  const at = await setUp(says({ use: "default" }));
  const queued = await at.run("Add file one", "--branch", "auto", "--detach");
  expect(await at.show(taskIdFrom(queued.out))).toContain(
    "branch chosen: not yet",
  );
  expect(at.asked()).toEqual([]);
  const both = await at.run(
    "Add file two",
    "--branch",
    "auto",
    "--onto",
    taskIdFrom(queued.out),
  );
  expect(both.code).toBe(2);
  expect(both.err).toContain("cannot be given together");
  // Cancelled before it began: nobody chooses any more.
  await at.ofs("cancel", taskIdFrom(queued.out));
  const cancelled = await at.show(taskIdFrom(queued.out));
  expect(cancelled).toContain("branch chosen: none; the task was cancelled");
  expect(cancelled).not.toContain("not yet");
}, 60_000);

describe("a run that was cut off while the branch was made", () => {
  /** A task whose log ends with the plan of a branch `gifts` at the tip of main. */
  async function cutOff() {
    const at = await setUp(says({ use: "default" }));
    const { out } = await at.run(
      "Add file one",
      "--branch",
      "auto",
      "--detach",
    );
    const task = taskIdFrom(out);
    const commit = git(at.remote, "rev-parse", "main");
    const commits = [{ repository: "github:example/demo-app", commit }];
    const plan = { branch: "gifts", from: "main", commits, why: WHY };
    const store = Store.open(
      { name: NAME, root: at.factory },
      { env: { OFS_HOME: at.home } },
    );
    store.append(task, [newEvent("branch.making", plan)], {
      runId: rootRunId(task),
    });
    store.close();
    return { ...at, task, commit };
  }

  it.each([
    ["before the push", false],
    ["after it", true],
  ])(
    "goes on with it, %s, and asks no model again",
    async (_, pushed) => {
      const at = await cutOff();
      if (pushed) git(at.remote, "branch", "gifts", at.commit);
      await at.ofs("resume", at.task);
      expect(at.asked()).toEqual([]);
      expect(git(at.remote, "rev-parse", "gifts")).toBe(at.commit);
      expect(at.chosen(at.task)).toMatchObject({ use: "new", branch: "gifts" });
      expect(
        payloadOf(at.events(at.task), "deliver.pull_request"),
      ).toMatchObject({ base: "gifts" });
    },
    60_000,
  );

  it("leaves a branch of that name alone that is somewhere else by now", async () => {
    const at = await cutOff();
    git(at.remote, "branch", "gifts", at.develop);
    await at.ofs("resume", at.task);
    expect(git(at.remote, "rev-parse", "gifts")).toBe(at.develop);
    expect(at.chosen(at.task)).toMatchObject({
      use: "default",
      problem: expect.stringContaining("has a branch of that name already"),
    });
  }, 60_000);
});

describe("beside the title", () => {
  const TITLE = "Add a gift message";

  /** One task run in this process, where a small model may write titles. */
  async function runWith(
    small: (turn: TurnRequest) => FakeReply,
    name?: string,
  ) {
    const at = await branchSetup(temp);
    const turns: TurnRequest[] = [];
    const runtime = openRuntime({
      env: personEnv({ ...at.env, OFS_HOME: at.home }),
      cwd: at.checkout,
      pollMs: 10,
      titles: true,
      driverFactory: ({ sessions }) =>
        new FakeAgent(
          (turn) => {
            turns.push(turn);
            return turn.kind === "title" || turn.kind === "branch"
              ? small(turn)
              : { raw: "no" };
          },
          { sessions },
        ),
    });
    closeBeforeRemoval(() => runtime.close());
    const { task } = await startTask(runtime, {
      request: "Add file one",
      targetBranch: "auto",
      name,
    });
    await runtime.titlesWritten();
    const events = at.events(task.id);
    const asked = turns.filter(({ kind }) => kind !== "stage");
    return { events, turns: asked, kinds: asked.map(({ kind }) => kind) };
  }

  it("one turn gives both when both are needed", async () => {
    const ran = await runWith(() =>
      says({ use: "existing", branch: "epic", title: TITLE }),
    );
    expect(ran.kinds).toEqual(["branch"]);
    expect(ran.turns[0]?.worker.prompt).toContain("Begin with the verb");
    expect(payloadOf(ran.events, "task.renamed")).toMatchObject({
      name: TITLE,
      by: "runtime",
    });
    expect(payloadOf(ran.events, "branch.chosen")).toMatchObject({
      branch: "epic",
    });
  }, 60_000);

  it("a task with a name is asked for the branch alone", async () => {
    const ran = await runWith(
      () => says({ use: "default", title: TITLE }),
      "Mine",
    );
    expect(ran.kinds).toEqual(["branch"]);
    expect(ran.turns[0]?.worker.prompt).not.toContain("Begin with the verb");
    expect(payloadOf(ran.events, "task.renamed")).toBeUndefined();
  }, 60_000);

  it("a title that is missing from the answer is asked for by itself", async () => {
    const ran = await runWith(({ kind }) =>
      kind === "title"
        ? { result: { title: TITLE } }
        : says({ use: "default" }),
    );
    expect(ran.kinds).toEqual(["branch", "title"]);
    expect(payloadOf(ran.events, "task.renamed")).toMatchObject({
      name: TITLE,
    });
  }, 60_000);

  it("a second model is asked when the account does not have the first", async () => {
    const ran = await runWith((turn) => {
      if (turn.worker.harness.model !== "test-model")
        throw new HarnessError("config", "claude-code", "no such model");
      return says({ use: "existing", branch: "epic", title: TITLE });
    });
    expect(ran.kinds).toEqual(["branch", "branch"]);
    expect(payloadOf(ran.events, "branch.chosen")).toMatchObject({
      use: "existing",
      branch: "epic",
    });
  }, 60_000);
});

it("a cancel while the model is asked chooses nothing and makes nothing", async () => {
  const at = await branchSetup(temp);
  const quit = new AbortController();
  const runtime = openRuntime({
    env: personEnv({ ...at.env, OFS_HOME: at.home }),
    cwd: at.checkout,
    pollMs: 10,
    driverFactory: ({ sessions }) =>
      new FakeAgent(
        () => {
          quit.abort();
          return says({ use: "new", branch: "gifts", from: "main" });
        },
        { sessions },
      ),
  });
  closeBeforeRemoval(() => runtime.close());
  const { task } = await startTask(runtime, {
    request: "Add file one",
    targetBranch: "auto",
    detach: true,
  });
  const [entry] = runtime.factories();
  if (entry === undefined) throw new Error("no factory");
  const { executor } = await runtime.prepare(entry);
  await executor.run(task.id, { quit: quit.signal });
  const types = at.events(task.id).map(({ type }) => type);
  expect(types).not.toContain("branch.making");
  expect(types).not.toContain("branch.chosen");
  expect(types).not.toContain("workspace.prepared");
  expect(git(at.remote, "branch", "--list", "gifts")).toBe("");
}, 60_000);

it("a branch is not made in a checkout without a remote", async () => {
  const at = await branchSetup(temp);
  git(at.checkout, "remote", "remove", "origin");
  const tip = git(at.checkout, "rev-parse", "HEAD");
  expect(await makeBranch(at.checkout, "gifts", tip)).toContain("no remote");
  git(at.checkout, "remote", "add", "origin", join(at.checkout, "nowhere"));
  expect(await makeBranch(at.checkout, "gifts", tip)).toContain("failed (git");
});
