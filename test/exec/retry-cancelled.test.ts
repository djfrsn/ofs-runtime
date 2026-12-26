/**
 * `retryTask` of a cancelled task (docs/execution.md, "What a retry allows"): it goes on in the
 * visit it was cancelled in and uses up none of the task's own tries, a gate that waited waits
 * again, and a task whose change already landed is refused.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { answerGate } from "../../src/exec/gates.js";
import {
  cancelTask,
  InterventionError,
  retryTask,
} from "../../src/exec/interventions.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import { taskTimes } from "../../src/exec/times.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { numbersReport, taskNumbers } from "../../src/numbers/index.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();
const OWNER = { by: "owner", channel: "cli" };
const SHIP = { gate: "go_live", choice: "ship" };

/** One task of the sample factory on an agent with these rules, and what the tests ask of it. */
function setup(rules: FakeRule[] = [], factory = sampleFactory(ctx.home)) {
  const store = Store.open(factory);
  const agent = new FakeAgent(sampleScript(rules));
  const executor = new Executor({ factory, store, driver: agent });
  const { id } = executor.createTask("Add a --quiet flag.");
  return {
    store,
    executor,
    id,
    cancel: () => cancelTask(store, id, { ...OWNER, reason: "Not now." }),
    retry: () => retryTask(store, id, { ...OWNER, note: "Now it is." }),
    /** `<visit>.<attempt>` of every turn of a stage, in order. */
    turns: (stage: string) =>
      agent.calls
        .filter((c) => c.kind === "stage" && c.meta.stage === stage)
        .map((c) => `${c.meta.visit}.${c.meta.attempt}`),
    types: () => store.events(id).map((e) => e.type),
    /** The log alone gives the state the store holds. */
    consistent: () => {
      expect(rebuildTaskState(store.events(id))).toEqual(store.taskState(id));
      expect(verifyTaskState(store, id).differences).toEqual([]);
    },
  };
}

type Setup = ReturnType<typeof setup>;

const openGates = (t: Setup) =>
  t.store.listGates({ taskId: t.id, status: "open" });

/** A rule for `implement` that cancels the task from inside its `nth` turn. */
function cancelledIn(nth: number, task: () => Setup): FakeRule {
  let turn = 0;
  return {
    kind: "stage",
    stage: "implement",
    reply: () => {
      turn += 1;
      if (turn === nth) task().cancel();
      // Every turn before the cancelled one fails its checks: it writes nothing.
      return reply.done(
        { summary: "Added the flag." },
        turn > nth ? { files: { "change.txt": "ready\n" } } : {},
      );
    },
  };
}

describe("a cancelled task is retried", () => {
  it("goes on in the stage it was cancelled in, in the same visit and attempt, to its end", async () => {
    const t: Setup = setup([cancelledIn(2, () => t)]);
    expect((await t.executor.run(t.id)).status).toBe("cancelled");
    expect(t.turns("implement")).toEqual(["1.1", "1.2"]);
    const before = t.store.events(t.id).length;

    t.retry();
    expect(t.store.getTask(t.id)?.status).toBe("queued");
    t.consistent();
    const { outcome } = await drive(t.executor, t.id, [SHIP]);

    expect(outcome.status).toBe("completed");
    // The attempt that was cut is asked again, under its own number.
    expect(t.turns("implement")).toEqual(["1.1", "1.2", "1.2"]);
    expect(t.turns("assess")).toEqual(["1.1"]);
    t.consistent();
    // Both acts stay in the log, each with who gave it.
    const acts = t.store.eventsOf(t.id, ["task.cancelled", "task.retried"]);
    expect(acts.map((e) => [e.type, e.payload])).toEqual([
      [
        "task.cancelled",
        expect.objectContaining({ ...OWNER, reason: "Not now." }),
      ],
      [
        "task.retried",
        expect.objectContaining({ ...OWNER, note: "Now it is." }),
      ],
    ]);
    expect(acts[1]?.seq).toBeGreaterThan(before);
  });

  it("uses up no attempt and gives none back: the visit still ends after its third", async () => {
    let turn = 0;
    const t: Setup = setup([
      {
        kind: "stage",
        stage: "implement",
        reply: () => {
          turn += 1;
          if (turn === 2) t.cancel();
          return reply.done({ summary: "nothing" });
        },
      },
    ]);
    await t.executor.run(t.id);
    t.retry();
    expect((await t.executor.run(t.id)).status).toBe("failed");
    // `maxAttempts` 2 counts re-asks: three attempts, and the one that was cut is not one more.
    expect(t.turns("implement")).toEqual(["1.1", "1.2", "1.2", "1.3"]);
  });

  it("counts as one cancel and one retry in the numbers, and is not done autonomously", async () => {
    const t: Setup = setup([cancelledIn(1, () => t)]);
    await t.executor.run(t.id);
    t.retry();
    await drive(t.executor, t.id, [SHIP]);
    const { total } = numbersReport([taskNumbers(t.id, t.store.events(t.id))]);
    expect(total.handKinds).toMatchObject([{ name: "retried" }]);
    expect(total.hands.count.value).toBe(1);
    expect(total.mindKinds).toMatchObject([{ name: "cancelled" }]);
    expect(total.changesOfMind.count.value).toBe(1);
    expect(total.clean.share.value).toBe(0);
    expect(total.workBetweenInterrupts.assisted.value).toBe(1);
  });

  it("starts from its start when it was cancelled before its first stage", async () => {
    const t = setup();
    t.cancel();
    t.retry();
    t.consistent();
    const { outcome } = await drive(t.executor, t.id, [SHIP]);
    expect(outcome.status).toBe("completed");
    expect(t.turns("assess")).toEqual(["1.1"]);
  });

  it("waits again at the gate that was open, and its times count that wait", async () => {
    const t = setup();
    expect((await t.executor.run(t.id)).status).toBe("waiting_gate");
    const [gate] = openGates(t);
    t.cancel();
    t.retry();
    expect(t.store.getTask(t.id)?.status).toBe("waiting_gate");
    expect(openGates(t).map((g) => g.id)).toEqual([gate?.id]);
    t.consistent();
    const { outcome } = await drive(t.executor, t.id, [SHIP]);
    expect(outcome.status).toBe("completed");
    // The same gate took the answer: none was opened a second time.
    const opened = t.store.eventsOf(t.id, ["gate.opened"]);
    expect(opened.filter((e) => e.payload.gate === "go_live")).toHaveLength(1);
  });

  it("goes on with an answer that was given before the cancel", async () => {
    const t = setup();
    await t.executor.run(t.id);
    const [gate] = openGates(t);
    answerGate(t.store, gate?.id ?? "", { ...SHIP, channel: "cli" }, "owner");
    t.cancel();
    t.retry();
    expect((await t.executor.run(t.id)).status).toBe("completed");
    expect(t.store.eventsOf(t.id, ["gate.answered"])).toHaveLength(1);
  });

  it("opens the gate again whose answer cancelled the task", async () => {
    const t = setup([], cancellingGate());
    const first = await drive(t.executor, t.id, [
      { gate: "ok", choice: "drop" },
    ]);
    expect(first.outcome.status).toBe("cancelled");
    t.retry();
    expect(t.store.getTask(t.id)?.status).toBe("waiting_gate");
    expect(t.types()).toContain("gate.reopened");
    t.consistent();
    const { outcome } = await drive(t.executor, t.id, [
      { gate: "ok", choice: "ship" },
    ]);
    expect(outcome.status).toBe("completed");
    t.consistent();
  });
});

/** One stage whose gate `ok` cancels the task on the answer `drop`. */
const cancellingGate = (): EffectiveFactory =>
  makeFactory({
    name: "cancelling-gate",
    root: `${ctx.home}/checkouts/cancelling-gate`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "answer",
      stages: {
        answer: {
          worker: "foreman",
          prompt: "Answer the question.",
          gates: {
            ok: {
              prompt: "Ship it, or drop it?",
              outputs: "'ship' or 'drop'.",
              x: { answers: ["ship", "drop"], cancel: ["drop"] },
            },
          },
          to: "end",
        },
      },
    },
  });

describe("a retry after a cancel is refused, and says why", () => {
  it("when a stage of the task merged its change", async () => {
    const t: Setup = setup([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done(
          { summary: "Added the flag.", result: "merged" },
          { files: { "change.txt": "ready\n" } },
        ),
      },
    ]);
    await t.executor.run(t.id);
    t.cancel();
    const before = t.types();
    expect(t.retry).toThrow(InterventionError);
    expect(t.retry).toThrow(
      `task ${t.id} is cancelled and its change already landed (stage implement ended with result merged), so there is nothing to retry`,
    );
    expect(t.types()).toEqual(before);
    expect(t.store.getTask(t.id)?.status).toBe("cancelled");
  });
});

describe("the times of a task cancelled at an open gate", () => {
  it("count as waiting for a person, cancelled or at its gate", async () => {
    const t = setup();
    await t.executor.run(t.id);
    const [gate] = openGates(t);
    t.cancel();
    t.retry();
    answerGate(t.store, gate?.id ?? "", { ...SHIP, channel: "cli" }, "owner");
    // Everything up to the cancel in second 0, the retry in second 100, the answer in second 130.
    const at = new Map([
      ["task.retried", 100],
      ["gate.answered", 130],
    ]);
    let second = 0;
    const events = t.store.events(t.id).map((e) => {
      second = at.get(e.type) ?? second;
      const time = new Date(Date.UTC(2026, 0, 1) + second * 1000);
      return { ...e, time: time.toISOString() };
    });
    const { task } = taskTimes(events, t.store.turns(t.id));
    // A person decides both: whether it is taken up again, and what the gate is answered.
    expect(task.kinds.approval).toBe(130_000);
    expect(task.wallMs).toBe(130_000);
  });
});
