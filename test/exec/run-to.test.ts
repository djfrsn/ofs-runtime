/**
 * Running to a checkpoint (docs/execution.md): an answer says how far its task runs, the task
 * stops there at the runtime's own gate `run-to`, and the pre-approvable gates on the way are
 * answered by that approval and recorded so.
 */
import { describe, expect, it } from "vitest";
import { onlyClosingLeft } from "../../src/exec/closing.js";
import { SimulatedCrash } from "../../src/exec/errors.js";
import type { EventOf, OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { keepFactory } from "../../src/exec/factory-digest.js";
import {
  FakeAgent,
  reply,
  type FakeReply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import { answerGate, type GateAnswerInput } from "../../src/exec/gates.js";
import { retryTask } from "../../src/exec/interventions.js";
import { renderLogText } from "../../src/exec/log.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { taskRunTo } from "../../src/exec/run-to.js";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import type { JsonObject } from "../../src/model/types.js";
import { drive, makeFactory, useTempHome, type StageSpec } from "./helpers.js";

const ctx = useTempHome();

const asks = (x: JsonObject) => ({ prompt: "Go on?", outputs: "yes", x });
const stage = (to: string): StageSpec => ({
  worker: "builder",
  outputs: "A note.",
  to,
});

/** What a test changes about the factory below. */
interface Variant {
  /** `x-ofs.preApprovable` of the gate `built_ok`; without it the gate has no flag. */
  flag?: boolean;
  /** The verdict of the review: `docs` goes through the stage docs, `ship` goes past it. */
  verdict?: "docs" | "ship";
  /** Settings of the stage build. */
  build?: JsonObject;
  /** What build's turn replies with, by its attempt. */
  builds?: (attempt: number) => FakeReply;
}

/**
 * plan (gate plan_ok) -> build (gate built_ok) -> review -> (docs ->) ship -> report -> end, with
 * the checkpoints built, documented and shipped.
 */
function parts(variant: Variant = {}) {
  const verdict = variant.verdict ?? "docs";
  const answers = ["yes", "no"];
  const factory = makeFactory({
    name: "checkpoints",
    root: ctx.home,
    workers: { foreman: { role: "foreman" }, builder: {} },
    blueprint: {
      worker: "foreman",
      start: "plan",
      stages: {
        plan: { ...stage("build"), gates: { plan_ok: asks({ answers }) } },
        build: {
          ...stage("review"),
          x: variant.build ?? {},
          gates: {
            built_ok: asks(
              variant.flag === false
                ? { answers }
                : { answers, preApprovable: "yes" },
            ),
          },
        },
        review: {
          ...stage("docs"),
          to: [
            {
              to: "docs",
              when: "Docs are needed.",
              x: { when: { output: "verdict", equals: "docs" } },
            },
            { to: "ship", when: "They are not." },
          ],
        },
        docs: stage("ship"),
        ship: stage("report"),
        report: stage("end"),
      },
    },
    blueprintX: {
      checkpoints: [
        { name: "built", stage: "build" },
        { name: "documented", stage: "docs" },
        { name: "shipped", stage: "ship" },
      ],
    },
  });
  const script: FakeScript = (turn) => {
    if (turn.meta.stage === "review") return reply.done({ verdict });
    if (turn.meta.stage === "build" && variant.builds)
      return variant.builds(turn.meta.attempt ?? 1);
    return reply.done({ note: `${turn.meta.stage ?? "?"} done` });
  };
  return { factory, script };
}

/** A task of the factory, run to its first gate, `plan_ok`. */
async function atPlanGate(variant: Variant = {}) {
  const { factory, script } = parts(variant);
  const store = Store.open(factory);
  keepFactory(store, factory);
  const agent = new FakeAgent(script, { sessions: store.sessions });
  const executor = new Executor({ factory, store, driver: agent });
  const taskId = executor.createTask("Add a --quiet flag.").id;
  await executor.run(taskId);
  /** The one open gate of the task. */
  const open = () => {
    const [gate, ...more] = store.listGates({ taskId, status: "open" });
    if (gate === undefined || more.length > 0) throw new Error("not one gate");
    return gate;
  };
  /** Answers the open gate, which must be `gate`, as a person, and runs the task on. */
  const answer = async (gate: string, input: GateAnswerInput) => {
    const at = open();
    expect(at.gate).toBe(gate);
    answerGate(store, at.id, { channel: "cli", ...input }, "human");
    return executor.run(taskId);
  };
  const stages = () => entered(store.events(taskId));
  return { factory, store, agent, executor, taskId, open, answer, stages };
}

const entered = (events: readonly OfsEvent[]) =>
  events.filter((e) => e.type === "stage.started").map((e) => e.stage);

const answered = (events: readonly OfsEvent[]): EventOf<"gate.answered">[] =>
  events.filter(
    (e): e is EventOf<"gate.answered"> => e.type === "gate.answered",
  );

describe("an approval says how far the task runs", () => {
  it.each([
    { to: "next", at: "build", ran: ["plan", "build"] },
    { to: "built", at: "build", ran: ["plan", "build"] },
    {
      to: "documented",
      at: "docs",
      ran: ["plan", "build", "review", "docs"],
    },
    {
      to: "shipped",
      at: "ship",
      ran: ["plan", "build", "review", "docs", "ship"],
    },
  ])("runs to $to and stops there", async ({ to, at, ran }) => {
    const task = await atPlanGate();
    const outcome = await task.answer("plan_ok", { choice: "yes", to });
    expect(outcome.status).toBe("waiting_gate");
    expect(task.stages()).toEqual(ran);
    const gate = task.open();
    expect(gate).toMatchObject({
      gate: "run-to",
      stage: at,
      answers: ["continue", "iterate"],
    });
    expect(taskRunTo(task.store, task.taskId)).toMatchObject({
      to,
      approval: { gate: "plan_ok", stage: "plan", to },
      by: "human",
      stopped: { gateId: gate.id, stage: at, at: to },
    });
    // Running it again answers nothing and starts nothing.
    await task.executor.run(task.taskId);
    expect(task.stages()).toEqual(ran);
    expect(task.open().id).toBe(gate.id);
  });

  it("goes on to a second target from where it stopped, and to its end without one", async () => {
    const task = await atPlanGate();
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    await task.answer("run-to", { choice: "continue", to: "next" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "review" });
    const outcome = await task.answer("run-to", { choice: "continue" });
    expect(outcome.status).toBe("completed");
    expect(taskRunTo(task.store, task.taskId)).toBeUndefined();
    // The runtime's gate is no gate of the graph: no edge is said to follow from it.
    const edges = task.store
      .events(task.taskId)
      .filter((e) => e.type === "edge.chosen");
    expect(edges.map((e) => e.payload.afterGates)).toEqual([
      undefined,
      ["plan/plan_ok"],
      ["build/built_ok"],
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(edges.every((e) => !e.payload.kickback)).toBe(true);
  });

  it("leaves the task as it was when no answer names a target", async () => {
    const task = await atPlanGate();
    await task.answer("plan_ok", { choice: "yes" });
    expect(task.open().gate).toBe("built_ok");
    const outcome = await task.answer("built_ok", { choice: "yes" });
    expect(outcome.status).toBe("completed");
  });

  it("refuses a target the factory does not have, and names the ones it has", async () => {
    const task = await atPlanGate();
    const gate = task.open();
    const give = (input: GateAnswerInput, by = "human") => {
      answerGate(task.store, gate.id, { choice: "yes", ...input }, by);
    };
    expect(() => give({ to: "biult" })).toThrow(
      '"biult" is no target of this task\'s factory (--to takes: next, built, documented, shipped)',
    );
    // No stage of this factory delivers, so there is no pull request to run to.
    expect(() => give({ to: "pull-request" })).toThrow("is no target");
    // A delegate's rule covers one gate, and a target would answer others.
    expect(() =>
      give(
        {
          to: "built",
          delegate: "bot",
          rule: { factory: "any", gate: "plan_ok" },
        },
        "delegate",
      ),
    ).toThrow("only a person says how far a task runs");
    expect(task.open().id).toBe(gate.id);
    expect(answered(task.store.events(task.taskId))).toEqual([]);
  });
});

describe("the gates on the way", () => {
  it("answers a pre-approvable one, and records the approval as the answerer", async () => {
    const task = await atPlanGate();
    await task.answer("plan_ok", { choice: "yes", to: "documented" });
    const events = task.store.events(task.taskId);
    const [approval, given, ...more] = answered(events);
    expect(more).toEqual([]);
    const source = {
      gateId: approval?.payload.gateId,
      gate: "plan_ok",
      stage: "plan",
      to: "documented",
    };
    expect(approval?.payload).toMatchObject({ by: "human", to: "documented" });
    expect(given?.payload).toEqual({
      gateId: given?.payload.gateId,
      gate: "built_ok",
      choice: "yes",
      by: "approval",
      channel: "runtime",
      interactive: false,
      approval: source,
      actor: {
        kind: "runtime",
        name: "approval at gate plan_ok",
        via: "runtime",
      },
    });
    expect(taskRunTo(task.store, task.taskId)?.answered).toEqual([
      {
        gateId: given?.payload.gateId,
        gate: "built_ok",
        stage: "build",
        choice: "yes",
      },
    ]);
    expect(renderLogText(events)).toContain(
      `gate built_ok answered by the approval at gate plan_ok (${source.gateId}) via runtime: choice "yes"`,
    );
    expect(task.open().prompt).toContain(
      `- gate built_ok of stage build (${given?.payload.gateId}): yes`,
    );
    expect(verifyTaskState(task.store, task.taskId).differences).toEqual([]);
    expect(rebuildTaskState(events)).toEqual(task.store.taskState(task.taskId));
  });

  it("stops at one without the flag, and goes on to the target after its answer", async () => {
    const task = await atPlanGate({ flag: false });
    await task.answer("plan_ok", { choice: "yes", to: "documented" });
    expect(task.open().gate).toBe("built_ok");
    expect(task.stages()).toEqual(["plan", "build"]);
    await task.answer("built_ok", { choice: "yes" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "docs" });
    expect(answered(task.store.events(task.taskId))[1]?.payload.by).toBe(
      "human",
    );
  });

  it("does not answer a pre-approvable one once the task has stopped and gone on", async () => {
    const task = await atPlanGate();
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    // The stage of the gate runs again, and the approval that stands covers it again.
    await task.answer("run-to", { choice: "iterate", text: "Shorter." });
    expect(task.open().gate).toBe("run-to");
    await task.answer("run-to", { choice: "continue" });
    expect(taskRunTo(task.store, task.taskId)).toBeUndefined();
  });
});

describe("a failed check on the way", () => {
  const CHECKED = {
    checks: [{ name: "ready", run: "test -f ready.txt" }],
    maxAttempts: 2,
  };

  it("sends the stage back to work, and the task still stops at its target", async () => {
    const task = await atPlanGate({
      build: CHECKED,
      builds: (attempt) =>
        attempt === 1
          ? reply.done({ note: "forgot the file" })
          : reply.done({ note: "done" }, { files: { "ready.txt": "yes\n" } }),
    });
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    const checks = task.store
      .events(task.taskId)
      .filter((e) => e.type === "check.ran");
    expect(checks.map((e) => e.payload.passed)).toEqual([false, true]);
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
  });

  it("fails the task at its last attempt, and a retry goes on towards the target", async () => {
    let fixed = false;
    const task = await atPlanGate({
      build: CHECKED,
      builds: () =>
        fixed
          ? reply.done({ note: "done" }, { files: { "ready.txt": "yes\n" } })
          : reply.done({ note: "forgot the file" }),
    });
    const outcome = await task.answer("plan_ok", {
      choice: "yes",
      to: "documented",
    });
    expect(outcome.status).toBe("failed");
    expect(task.stages()).toEqual(["plan", "build"]);
    expect(taskRunTo(task.store, task.taskId)).toMatchObject({
      to: "documented",
      answered: [],
    });
    fixed = true;
    retryTask(task.store, task.taskId, { by: "human", channel: "cli" });
    await task.executor.run(task.taskId);
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "docs" });
  });
});

describe("a route that does not pass the checkpoint", () => {
  it("stops at the next checkpoint the task reaches", async () => {
    const task = await atPlanGate({ verdict: "ship" });
    await task.answer("plan_ok", { choice: "yes", to: "documented" });
    expect(task.stages()).toEqual(["plan", "build", "review", "ship"]);
    const gate = task.open();
    expect(gate).toMatchObject({ gate: "run-to", stage: "ship" });
    expect(gate.prompt).toContain(
      "The task was to run to checkpoint documented; its route did not pass it",
    );
    expect(taskRunTo(task.store, task.taskId)).toMatchObject({
      to: "documented",
      stopped: { at: "shipped", stage: "ship" },
    });
  });
});

describe("iterate at a checkpoint", () => {
  it("runs the checkpoint's stage again with the note, and stops there again", async () => {
    const task = await atPlanGate({ build: { maxVisits: 1 } });
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    const first = task.open();
    // Past the visit limit: a person asked for this visit.
    await task.answer("run-to", {
      choice: "iterate",
      text: "Name the flag --silent.",
    });
    expect(task.stages()).toEqual(["plan", "build", "build"]);
    const turn = task.agent.calls.at(-1);
    expect(turn?.meta).toMatchObject({ stage: "build", visit: 2 });
    expect(turn?.prompt).toContain("Name the flag --silent.");
    const second = task.open();
    expect(second).toMatchObject({ gate: "run-to", stage: "build" });
    expect(second.id).not.toBe(first.id);
    // The gate of the stage was answered by the same approval both times.
    const by = answered(task.store.events(task.taskId)).map((e) => [
      e.payload.gate,
      e.payload.by,
    ]);
    expect(by).toEqual([
      ["plan_ok", "human"],
      ["built_ok", "approval"],
      ["run-to", "human"],
      ["built_ok", "approval"],
    ]);
    expect((await task.answer("run-to", { choice: "continue" })).status).toBe(
      "completed",
    );
  });

  it("needs a note, and takes neither a target nor criteria", async () => {
    const task = await atPlanGate();
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    const { id } = task.open();
    const give = (input: GateAnswerInput) => {
      answerGate(task.store, id, { choice: "iterate", ...input }, "human");
    };
    expect(() => give({})).toThrow("iterate needs a note");
    expect(() => give({ text: "Again.", to: "next" })).toThrow(
      "iterate takes no target",
    );
    expect(() =>
      give({ text: "Again.", criteria: [{ id: "AC1", text: "Short." }] }),
    ).toThrow("neither of its answers is a rework");
    expect(task.open().id).toBe(id);
  });
});

/** The log without what only a process or a clock decides, and without the ids of gates. */
function comparable(events: readonly OfsEvent[]): string[] {
  return renderLogText([...events], { deterministic: true })
    .split("\n")
    .map((line) => line.replaceAll(/\bg-[a-z0-9]+/g, "<gate>"));
}

describe("a crash after any step on the way", () => {
  /** plan_ok to documented, an iterate there, and on to the end; killed after step `kill`. */
  async function run(kill?: number) {
    const { factory, script } = parts();
    let offset = 0;
    const open = () => Store.open(factory, { now: () => Date.now() + offset });
    let store = open();
    keepFactory(store, factory);
    let steps = 0;
    const make = () =>
      new Executor({
        factory,
        store,
        driver: new FakeAgent(script, { sessions: store.sessions }),
        onStep: () => {
          steps += 1;
          if (steps === kill) throw new SimulatedCrash(`after step ${steps}`);
        },
      });
    const first = make();
    const { id } = first.createTask("Add a --quiet flag.");
    const answers = [
      { gate: "plan_ok", choice: "yes", to: "documented" },
      { gate: "run-to", choice: "iterate", text: "Shorter." },
      { gate: "run-to", choice: "continue" },
    ];
    const { outcome } = await drive(first, id, answers, () => {
      store.close();
      offset += 10 * 60_000; // later than the dead runner's lease
      store = open();
      return make();
    });
    const events = store.events(id);
    expect(rebuildTaskState(events)).toEqual(store.taskState(id));
    return { outcome, steps, events };
  }

  it("loses no stop, and gives no answer twice", async () => {
    const whole = await run();
    expect(whole.outcome.status).toBe("completed");
    expect(answered(whole.events)).toHaveLength(4);
    expect(whole.steps).toBeGreaterThan(15);
    for (let step = 1; step <= whole.steps; step += 1) {
      const crashed = await run(step);
      expect(comparable(crashed.events), `crash after step ${step}`).toEqual(
        comparable(whole.events),
      );
    }
  });
});

describe("when only closing work is left", () => {
  it("is not said while the task will stop where it was told to", async () => {
    const task = await atPlanGate();
    const closing = () =>
      onlyClosingLeft(task.store, task.taskId, task.factory);
    await task.answer("plan_ok", { choice: "yes", to: "shipped" });
    await task.answer("run-to", { choice: "continue", to: "next" });
    // Stopped after report, the last stage: nothing but the end is left once it goes on.
    const { id } = task.open();
    expect(closing()).toBe(false);
    answerGate(task.store, id, { choice: "iterate", text: "Again." }, "human");
    expect(closing()).toBe(false);
    await task.executor.run(task.taskId);
    answerGate(task.store, task.open().id, { choice: "continue" }, "human");
    expect(closing()).toBe(true);
  });
});
