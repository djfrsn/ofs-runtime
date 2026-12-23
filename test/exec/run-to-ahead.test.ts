/**
 * A target of `ofs answer --to` has to be ahead of the gate (docs/execution.md, "Running to a
 * checkpoint"): one the task has been at is refused, unless the answer leads back to it, and an
 * answer that sends the work back is followed before the task stops.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { keepFactory } from "../../src/exec/factory-digest.js";
import {
  FakeAgent,
  reply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import { answerGate, type GateAnswerInput } from "../../src/exec/gates.js";
import { taskRunTo } from "../../src/exec/run-to.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { makeFactory, useTempHome, type StageSpec } from "./helpers.js";

const ctx = useTempHome();

const YES_NO = { answers: ["yes", "no"] };
const asks = (x: JsonObject) => ({ prompt: "Go on?", outputs: "yes", x });

/** A stage whose gate `<name>_ok` leads on with `yes` and to `back` with `no`. */
const gated = (name: string, on: string, back: string): StageSpec => ({
  worker: "builder",
  outputs: "A note.",
  gates: { [`${name}_ok`]: asks(YES_NO) },
  to: [
    {
      to: back,
      when: "No.",
      x: { when: { gate: `${name}_ok`, equals: "no" } },
    },
    { to: on, when: "Yes." },
  ],
});

interface Options {
  /** Replaces the stage build. */
  build?: StageSpec;
  /** Replaces the checkpoints planned and built. */
  checkpoints?: { name: string; stage: string }[];
  /** What a turn replies with; without it every stage is done at once. */
  script?: FakeScript;
}

/**
 * plan (plan_ok) -> build (build_ok) -> review (review_ok) -> ship -> end; `no` at a gate goes
 * back: to plan from plan and build, to build from review. Checkpoints: planned, built.
 */
async function taskOf(options: Options = {}) {
  const factory = makeFactory({
    name: "ahead",
    root: ctx.home,
    workers: { foreman: { role: "foreman" }, builder: {} },
    blueprint: {
      worker: "foreman",
      start: "plan",
      stages: {
        plan: gated("plan", "build", "plan"),
        build: options.build ?? gated("build", "review", "plan"),
        review: gated("review", "ship", "build"),
        ship: { worker: "builder", outputs: "A note.", to: "end" },
      },
    },
    blueprintX: {
      checkpoints: options.checkpoints ?? [
        { name: "planned", stage: "plan" },
        { name: "built", stage: "build" },
      ],
    },
  });
  const store = Store.open(factory);
  // As the runtime does for every task: the answer is judged by this copy.
  keepFactory(store, factory);
  const script = options.script ?? (() => reply.done({ note: "done" }));
  const driver = new FakeAgent(script, { sessions: store.sessions });
  const executor = new Executor({ factory, store, driver });
  const taskId = executor.createTask("Add a --quiet flag.").id;
  await executor.run(taskId);
  /** The one open gate. */
  const open = () => {
    const [gate, ...more] = store.listGates({ taskId, status: "open" });
    if (gate === undefined || more.length > 0) throw new Error("not one gate");
    return gate;
  };
  /** Answers the open gate `name` as a person, without running the task on. */
  const give = (name: string, input: GateAnswerInput) => {
    const gate = open();
    expect(gate.gate).toBe(name);
    answerGate(store, gate.id, { channel: "cli", ...input }, "human");
  };
  const answer = (name: string, input: GateAnswerInput) => {
    give(name, input);
    return executor.run(taskId);
  };
  const stages = () =>
    store
      .events(taskId)
      .filter((e) => e.type === "stage.started")
      .map((e) => e.stage);
  return { store, taskId, open, give, answer, stages };
}

describe("a target the task has already been at", () => {
  it("is refused at the gate of the checkpoint's own stage, and the gate stays open", async () => {
    const task = await taskOf();
    await task.answer("plan_ok", { choice: "yes" });
    const { id } = task.open();
    expect(() => task.give("build_ok", { choice: "yes", to: "built" })).toThrow(
      `the factory does not say that "yes" at gate ${id} (build_ok) leads back to it`,
    );
    expect(task.open().id).toBe(id);
    expect(taskRunTo(task.store, task.taskId)).toBeUndefined();
  });

  it("is refused at a later gate whose answer leads on", async () => {
    const task = await taskOf();
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    for (const to of ["planned", "built"])
      expect(() => task.give("review_ok", { choice: "yes", to })).toThrow(
        `does not come to checkpoint ${to} any more`,
      );
    // What is ahead is still taken.
    await task.answer("review_ok", { choice: "yes", to: "next" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "ship" });
    expect(() =>
      task.give("run-to", { choice: "continue", to: "next" }),
    ).toThrow("does not come to the end of the next stage any more");
  });

  it("is taken with an answer that leads back to it, and the task stops there", async () => {
    const task = await taskOf();
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    await task.answer("review_ok", { choice: "no", to: "built" });
    // The gate of the stage has no flag and asks again; the target stands.
    await task.answer("build_ok", { choice: "yes" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
    expect(task.stages()).toEqual(["plan", "build", "review", "build"]);
  });

  it("is taken when every way from the gate leads to it again", async () => {
    const task = await taskOf();
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "no" });
    // The task is at plan once more, and build, where it has been, is ahead of it.
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    await task.answer("build_ok", { choice: "yes" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
  });
});

describe("the gates that are not a finished stage's own", () => {
  it("a question in the middle of the work takes the checkpoint of its own stage", async () => {
    let asked = false;
    const task = await taskOf({
      // Asks once, in the second visit: the stage has ended before.
      script: ({ meta }) => {
        if (asked || meta.stage !== "build" || meta.visit !== 2)
          return reply.done({ note: "done" });
        asked = true;
        return reply.needsGate("build_ok", "Go on so?");
      },
    });
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    await task.answer("review_ok", { choice: "no" });
    expect(task.open().mode).toBe("requested");
    await task.answer("build_ok", { choice: "yes", to: "built" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
  });

  it("the gate at a visit limit is judged by the stage its answer enters", async () => {
    const limited = gated("build", "review", "plan");
    limited.x = {
      maxVisits: 1,
      atVisitLimit: { gate: true, accept: "ship" },
    };
    const task = await taskOf({ build: limited });
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    await task.answer("review_ok", { choice: "no" });
    expect(() =>
      task.give("visit-limit", { choice: "accept", to: "built" }),
    ).toThrow("does not come to checkpoint built any more");
    await task.answer("visit-limit", { choice: "again", to: "built" });
    await task.answer("build_ok", { choice: "yes" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
  });
});

describe("a rework at the stage the task was to run to", () => {
  it("is done before the task stops there", async () => {
    const task = await taskOf();
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    await task.answer("build_ok", { choice: "no" });
    // Not the runtime's gate: the work goes back first, and the target stands.
    expect(task.open()).toMatchObject({ gate: "plan_ok", stage: "plan" });
    expect(taskRunTo(task.store, task.taskId)?.to).toBe("built");
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
    expect(task.stages()).toEqual(["plan", "build", "plan", "build"]);
  });

  it("is known by the gate's x-ofs.rework too, wherever the edge leads", async () => {
    const task = await taskOf({
      build: {
        worker: "builder",
        outputs: "A note.",
        gates: { build_ok: asks({ ...YES_NO, rework: ["no"] }) },
        to: "review",
      },
    });
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    await task.answer("build_ok", { choice: "no" });
    expect(task.open()).toMatchObject({ gate: "review_ok", stage: "review" });
  });
});

describe("a checkpoint inside a stage with stages of its own", () => {
  it("is ahead of a gate before it, and behind once the outer stage ended", async () => {
    const task = await taskOf({
      build: {
        worker: "builder",
        to: "review",
        scope: {
          start: "code",
          stages: { code: { worker: "builder", outputs: "x", to: "end" } },
        },
      },
      checkpoints: [
        { name: "coded", stage: "code" },
        { name: "built", stage: "build" },
      ],
    });
    await task.answer("plan_ok", { choice: "yes", to: "coded" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "code" });
    // The end of the nested scope is the end of the stage that holds it.
    await task.answer("run-to", { choice: "continue", to: "built" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
    await task.answer("run-to", { choice: "continue" });
    expect(() =>
      task.give("review_ok", { choice: "yes", to: "coded" }),
    ).toThrow("does not come to checkpoint coded any more");
  });
});
