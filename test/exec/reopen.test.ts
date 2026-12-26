// @module-tag data
/**
 * A finished task opened again (`ofs reopen`, docs/execution.md, "Rounds"): from one stage on
 * everything runs again as the next round of the same task, which its agents are told of. What the
 * log then says of each round, and what is refused.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { newEvent } from "../../src/exec/events.js";
import { FakeAgent, reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { BlueprintIndex } from "../../src/exec/graph.js";
import { rootRunId } from "../../src/exec/ids.js";
import { cancelTask, InterventionError } from "../../src/exec/interventions.js";
import { everLanded, landedOf } from "../../src/exec/landed.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { reopenTask } from "../../src/exec/reopen.js";
import {
  planReopen,
  stagesFrom,
  type Reopening,
} from "../../src/exec/reopen-plan.js";
import { taskRounds } from "../../src/exec/rounds.js";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import {
  finishedCount,
  numbersReport,
  taskNumbers,
} from "../../src/numbers/index.js";
import { drive, makeFactory, type StageSpec, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();
const OWNER = { by: "owner", channel: "cli" };
const SHIP = { gate: "go_live", choice: "ship" };
const REASON = "Main is red since the merge.";

/** One task of the sample factory on an agent with these rules, and what the tests ask of it. */
function setup(rules: FakeRule[] = []) {
  const factory = sampleFactory(ctx.home);
  const store = Store.open(factory);
  const agent = new FakeAgent(sampleScript(rules));
  const executor = new Executor({ factory, store, driver: agent });
  const graph = BlueprintIndex.of(factory);
  const { id } = executor.createTask("Add a --quiet flag.");
  return {
    store,
    executor,
    id,
    graph,
    reopen: (over: Partial<Reopening> = {}) =>
      reopenTask(store, graph, id, { reason: REASON, ...over }, OWNER),
    /** `<visit>.<attempt>` of every turn of a stage, in order. */
    turns: (stage: string) =>
      agent.calls
        .filter((c) => c.kind === "stage" && c.meta.stage === stage)
        .map((c) => `${c.meta.visit}.${c.meta.attempt}`),
    prompts: (stage: string) =>
      agent.calls
        .filter((c) => c.kind === "stage" && c.meta.stage === stage)
        .map((c) => c.prompt),
    /** The log alone gives the state the store holds. */
    consistent: () => {
      expect(rebuildTaskState(store.events(id))).toEqual(store.taskState(id));
      expect(verifyTaskState(store, id).differences).toEqual([]);
    },
  };
}

type Setup = ReturnType<typeof setup>;

/** A task that shipped once. */
async function shipped(rules: FakeRule[] = []): Promise<Setup> {
  const t = setup(rules);
  const { outcome } = await drive(t.executor, t.id, [SHIP]);
  expect(outcome.status).toBe("completed");
  return t;
}

/** Nothing a refusal says is written, and the task stands as it did. */
function refusedWith(t: Setup, over: Partial<Reopening>, words: RegExp): void {
  const before = [t.store.events(t.id).length, t.store.getTask(t.id)];
  expect(() => t.reopen(over)).toThrow(InterventionError);
  expect(() => t.reopen(over)).toThrow(words);
  expect([t.store.events(t.id).length, t.store.getTask(t.id)]).toEqual(before);
}

describe("a completed task is opened again", () => {
  it("runs the stage named and everything after it once more, and asks its gates again", async () => {
    const t = await shipped();
    const plan = t.reopen({ from: "implement" });
    expect(plan).toEqual({
      round: 2,
      from: "implement",
      again: ["build", "implement", "review", "ship"],
    });
    expect(t.store.getTask(t.id)?.status).toBe("queued");
    expect(t.store.getTask(t.id)?.result).toBeUndefined();
    t.consistent();

    // The gate waits for an answer of its own: the one of the first round is not taken for it.
    const waits = await t.executor.run(t.id);
    expect(waits.status).toBe("waiting_gate");
    expect(t.store.listGates({ taskId: t.id, status: "open" })).toMatchObject([
      { gate: "go_live" },
    ]);
    t.consistent();
    const { outcome } = await drive(t.executor, t.id, [SHIP]);
    expect(outcome.status).toBe("completed");
    t.consistent();
    expect(t.turns("assess")).toEqual(["1.1"]);
    expect(t.turns("implement")).toEqual(["1.1", "2.1"]);
    expect(t.turns("ship")).toEqual(["1.1", "2.1"]);
  });

  it("gives its workers the reason, the failed check and what the round before did", async () => {
    const t = await shipped();
    const check = { name: "browser", url: "https://ci.example.test/run/7" };
    t.reopen({ from: "implement", check });
    await t.executor.run(t.id);
    const [first, second] = t.prompts("implement");
    expect(first).not.toContain("Round 2");
    for (const words of [
      "Add a --quiet flag.",
      "## Round 2 of this task",
      REASON,
      "browser (https://ci.example.test/run/7)",
      "What round 1 did",
      "It ended as completed",
      "What stage ship said of its work",
    ])
      expect(second).toContain(words);
    // The request itself stays what it was.
    expect(t.store.getTask(t.id)?.request).toBe("Add a --quiet flag.");
    expect(t.prompts("review").at(-1)).toContain(REASON);
  });

  it("begins inside another stage with what the stages before it there gave", async () => {
    const t = await shipped();
    t.reopen({ from: "review" });
    const { outcome } = await drive(t.executor, t.id, [SHIP]);
    expect(outcome.status).toBe("completed");
    expect(t.turns("implement")).toEqual(["1.1"]);
    // The summary of `implement`, which did not run again.
    const [first, second] = t.prompts("review");
    expect(first).toContain("Added the flag.");
    expect(second).toContain("Added the flag.");
    t.consistent();
  });

  it("counts visits against the limit from the start of the round", async () => {
    // `review` may be visited three times, and asks for changes twice in each round.
    let reviews = 0;
    const t = await shipped([
      {
        kind: "stage",
        stage: "review",
        reply: () => {
          reviews += 1;
          return reply.done({
            verdict: reviews % 3 === 0 ? "approved" : "changes requested",
          });
        },
      },
      {
        kind: "edge",
        stage: "review",
        reply: () => reply.edge(reviews % 3 === 0 ? 2 : 1),
      },
    ]);
    expect(t.turns("review")).toEqual(["1.1", "2.1", "3.1"]);
    t.reopen({ from: "implement" });
    const { outcome } = await drive(t.executor, t.id, [SHIP]);
    expect(outcome.status).toBe("completed");
    expect(t.turns("review")).toHaveLength(6);
    t.consistent();
  });

  it("names both rounds, each with its end, cost and time, and counts one finished task", async () => {
    const t = await shipped();
    const first = t.store.eventsOf(t.id, ["task.completed"])[0];
    t.reopen({ from: "ship" });
    await drive(t.executor, t.id, [SHIP]);
    // The first end stays in the log as it was.
    const ends = t.store.eventsOf(t.id, ["task.completed"]);
    expect(ends).toHaveLength(2);
    expect(ends[0]).toEqual(first);

    const rounds = taskRounds(t.store, t.id, t.store.now());
    expect(rounds).toMatchObject([
      { round: 1, end: "completed", endedAt: ends[0]?.time },
      {
        round: 2,
        end: "completed",
        endedAt: ends[1]?.time,
        from: "ship",
        reason: REASON,
      },
    ]);
    for (const { durationMs, cost } of rounds) {
      expect(durationMs).toBeGreaterThanOrEqual(0);
      expect(cost.turns).toBeGreaterThan(0);
    }
    const turns = t.store.eventsOf(t.id, ["turn.completed"]).length;
    expect(rounds.reduce((sum, { cost }) => sum + cost.turns, 0)).toBe(turns);

    const numbers = taskNumbers(t.id, t.store.events(t.id));
    expect(finishedCount([numbers])).toBe(1);
    const { total } = numbersReport([numbers]);
    expect(total.completed.value).toBe(1);
    expect(total.handKinds).toMatchObject([{ name: "reopened" }]);
  });
});

describe("a task whose log says that its change landed", () => {
  it("gets a new branch, for the branch its pull request was against", async () => {
    const t = await shipped();
    t.store.append(
      t.id,
      [
        newEvent("deliver.pull_request", {
          visit: 1,
          attempt: 1,
          action: "opened",
          url: "https://github.com/example/demo-app/pull/11",
          number: 11,
          base: "release",
          head: `ofs/${t.id}`,
          commit: "1".repeat(40),
          draft: false,
        }),
        newEvent("task.intervened", {
          kind: "merge",
          text: "merged it",
          by: "human",
          channel: "cli",
        }),
      ],
      { runId: rootRunId(t.id) },
    );
    const plan = t.reopen({ from: "implement" });
    expect(plan).toMatchObject({ branch: `ofs/${t.id}-r2`, target: "release" });
    // What says that the first round landed says nothing of this one.
    expect(landedOf(t.store, { id: t.id })).toBeUndefined();
    // It stays true of the task: the change can be checked, and be the cause of another task.
    expect(everLanded(t.store, { id: t.id })?.round).toBe(1);
    t.consistent();
    // A third round that nothing landed before goes on in the branch of the second.
    await drive(t.executor, t.id, [SHIP]);
    expect(t.reopen({ from: "ship" })).toEqual({
      round: 3,
      from: "ship",
      again: ["ship"],
    });
  });
});

describe("a failed task is opened again", () => {
  it("keeps its reason of failure in the record and goes on in the branch it was in", async () => {
    let fails = true;
    const t = setup([
      {
        kind: "stage",
        stage: "implement",
        reply: () =>
          reply.done(
            { summary: "Added the flag." },
            fails ? {} : { files: { "change.txt": "ready\n" } },
          ),
      },
    ]);
    expect((await t.executor.run(t.id)).status).toBe("failed");
    fails = false;
    const plan = t.reopen();
    expect(plan.from).toBe("implement");
    expect(plan.branch).toBeUndefined();
    expect(t.store.eventsOf(t.id, ["task.reopened"])[0]?.payload).toMatchObject(
      { ended: "failed", previousFailure: expect.any(String), ...OWNER },
    );
    const { outcome } = await drive(t.executor, t.id, [SHIP]);
    expect(outcome.status).toBe("completed");
    expect(taskRounds(t.store, t.id, t.store.now())).toMatchObject([
      { round: 1, end: "failed" },
      { round: 2, end: "completed" },
    ]);
    t.consistent();
  });
});

describe("opening a task again is refused, and nothing changes", () => {
  it("while the task runs or waits, and a second time in a row", async () => {
    const t = setup();
    refusedWith(t, { from: "implement" }, /only a completed or a failed task/);
    await t.executor.run(t.id);
    refusedWith(t, { from: "implement" }, /only a completed or a failed task/);
    await drive(t.executor, t.id, [SHIP]);
    t.reopen({ from: "ship" });
    refusedWith(t, { from: "ship" }, /is queued: only a completed/);
  });

  it("for a stage the blueprint does not have, a worker that had none, and no reason", async () => {
    const t = await shipped();
    refusedWith(t, { from: "polish" }, /has no stage "polish"; its stages: /);
    expect(
      planReopen(t.store, t.graph, t.id, { from: "polish" }),
    ).not.toHaveProperty("forNow");
    refusedWith(t, { worker: "painter" }, /painter has had no stage/);
    refusedWith(t, { from: "ship", reason: "  " }, /say why/);
  });

  it("while a process holds it: the steps of its end run, or its workspace is being removed", async () => {
    const t = await shipped();
    expect(t.store.acquireLease(t.id, "clean", 60_000).ok).toBe(true);
    refusedWith(t, { from: "ship" }, /its workspace is being removed/);
    // It ends by itself: the page asks again, and does not for a refusal that stays.
    expect(planReopen(t.store, t.graph, t.id)).toMatchObject({ forNow: true });
    t.store.releaseLease(t.id, "clean");
    expect(t.reopen({ from: "ship" }).round).toBe(2);
  });

  it("for a cancelled task, which keeps `ofs retry`", () => {
    const t = setup();
    cancelTask(t.store, t.id, OWNER);
    refusedWith(t, { from: "implement" }, /ofs retry/);
  });
});

/** The ways on of a stage that has several. */
const either = (...to: string[]) =>
  to.map((stage) => ({ to: stage, when: `It goes to ${stage}.` }));

describe("the stages that run again", () => {
  it("are the one named and all that can follow it, not what only a way back leads to", () => {
    const { graph } = setup();
    expect(stagesFrom(graph, "assess")).toEqual({
      again: ["assess", "build", "implement", "review", "ship"],
    });
    // The stage that holds `review` ends once more, so it is one of them.
    expect(stagesFrom(graph, "review")).toEqual({
      again: ["build", "review", "ship"],
    });
    expect(stagesFrom(graph, "ship")).toEqual({ again: ["ship"] });
    expect(stagesFrom(graph, "answer")).toEqual({ again: ["answer"] });
  });

  it("are those a loop beside the main way leads back to as well: its last stage goes nowhere else", () => {
    const again = (stages: Record<string, StageSpec["to"]>, from: string) => {
      const [start = ""] = Object.keys(stages);
      const factory = makeFactory({
        name: "loops",
        root: ctx.home,
        workers: { foreman: { role: "foreman" } },
        blueprint: {
          worker: "foreman",
          start,
          stages: Object.fromEntries(
            Object.entries(stages).map(([name, to]) => [
              name,
              { worker: "foreman", to },
            ]),
          ),
        },
      });
      return stagesFrom(BlueprintIndex.of(factory), from);
    };
    // As in examples/review-loop-factory.
    const delivery = {
      implement: "deliver",
      deliver: "wait_for_review",
      wait_for_review: either("plan_fix", "end"),
      plan_fix: either("fix", "plan_fix", "end"),
      fix: "deliver",
    };
    const loop = ["deliver", "wait_for_review", "plan_fix", "fix"];
    // What leads to the stage stands until it runs again: the fix needs its plan.
    expect(again(delivery, "fix")).toEqual({
      again: loop,
      stands: ["deliver", "wait_for_review", "plan_fix"],
    });
    expect(again(delivery, "plan_fix")).toEqual({
      again: loop,
      stands: ["deliver", "wait_for_review"],
    });
    expect(again(delivery, "deliver")).toEqual({ again: loop });
    const review = {
      implement: "review",
      review: either("fix", "land"),
      fix: "review",
      land: "end",
    };
    expect(again(review, "fix")).toEqual({
      again: ["review", "fix", "land"],
      stands: ["review"],
    });
    expect(again(review, "land")).toEqual({ again: ["land"] });
    // A rework stage that only goes back to the maker: the review still has what the maker gave.
    const rework = {
      implement: "review",
      review: either("rework", "ship"),
      rework: "implement",
      ship: "end",
    };
    expect(again(rework, "review")).toEqual({
      again: ["implement", "review", "rework", "ship"],
      stands: ["implement"],
    });
  });
});
