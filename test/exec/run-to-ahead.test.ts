/**
 * A target of `ofs answer --to` has to be ahead of the gate (docs/execution.md, "Running to a
 * checkpoint"): one the task has been at is refused, unless the answer leads back to it. The task
 * stops at a target that was taken, in the first round of a loop as in a later one.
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

/**
 * A stage whose gate `<name>_ok` leads to `on` with `yes` and to `back` with `no`. The edge to
 * `on` carries a condition of its own only with `both`.
 */
const gated = (
  name: string,
  on: string,
  back: string,
  both = false,
): StageSpec => ({
  worker: "builder",
  outputs: "A note.",
  gates: { [`${name}_ok`]: asks(YES_NO) },
  to: [
    {
      to: back,
      when: "No.",
      x: { when: { gate: `${name}_ok`, equals: "no" } },
    },
    {
      to: on,
      when: "Yes.",
      ...(both && { x: { when: { gate: `${name}_ok`, equals: "yes" } } }),
    },
  ],
});

/** A worker that has to choose an edge takes the first. */
const FIRST_EDGE: FakeScript = (turn) =>
  turn.kind === "edge" ? reply.edge(1) : reply.done({ note: "done" });

/** The stage plan asks plan_ok in the middle of its work, once. */
const planAsks = (): FakeScript => {
  let asked = false;
  return ({ meta }) => {
    if (asked || meta.stage !== "plan")
      return reply.done({ note: "done", size: "big" });
    asked = true;
    return reply.needsGate("plan_ok", "Go on so?");
  };
};

interface Options {
  /** Each of these replaces the stage of its name. */
  plan?: StageSpec;
  build?: StageSpec;
  review?: StageSpec;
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
        plan: options.plan ?? gated("plan", "build", "plan"),
        build: options.build ?? gated("build", "review", "plan"),
        review: options.review ?? gated("review", "ship", "build"),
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

  it("a question in the middle of the work is refused what its answer already leaves out", async () => {
    const task = await taskOf({
      plan: gated("plan", "ship", "build", true),
      script: planAsks(),
    });
    expect(task.open().mode).toBe("requested");
    expect(() => task.give("plan_ok", { choice: "yes", to: "built" })).toThrow(
      "does not come to checkpoint built any more",
    );
    await task.answer("plan_ok", { choice: "no", to: "built" });
    expect(task.open()).toMatchObject({ gate: "build_ok", stage: "build" });
  });

  it("a question in the middle of the work is not judged by outputs still to come", async () => {
    const task = await taskOf({
      plan: {
        worker: "builder",
        outputs: "A note, and a size: 'big' or 'small'.",
        gates: { plan_ok: asks(YES_NO) },
        to: [
          {
            to: "build",
            when: "Big.",
            x: { when: { output: "size", equals: "big" } },
          },
          { to: "ship", when: "Small." },
        ],
      },
      script: planAsks(),
    });
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    await task.answer("build_ok", { choice: "yes" });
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

describe("after a round of a loop, when every stage has been visited", () => {
  // Each edge carries a condition, as in the example factories.
  const everyEdge = () => ({
    build: gated("build", "review", "plan", true),
    review: gated("review", "ship", "build", true),
  });

  it("an approval that leads on does not lose the stop", async () => {
    const task = await taskOf(everyEdge());
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    await task.answer("review_ok", { choice: "no", to: "built" });
    await task.answer("build_ok", { choice: "yes" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
    expect(task.stages()).toEqual(["plan", "build", "review", "build"]);
  });

  it("the checkpoint of the gate's own stage is refused as in the first round", async () => {
    const task = await taskOf(everyEdge());
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    await task.answer("review_ok", { choice: "no" });
    expect(() => task.give("build_ok", { choice: "yes", to: "built" })).toThrow(
      "has already been at checkpoint built",
    );
  });
});

describe("a checkpoint the answer's route leaves out", () => {
  it("is taken when a later one is ahead, and the task stops there", async () => {
    // `yes` at plan leads to review, past build.
    const task = await taskOf({
      plan: gated("plan", "review", "build", true),
      checkpoints: [
        { name: "built", stage: "build" },
        { name: "shipped", stage: "ship" },
      ],
    });
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    await task.answer("review_ok", { choice: "yes" });
    const gate = task.open();
    expect(gate).toMatchObject({ gate: "run-to", stage: "ship" });
    expect(gate.prompt).toContain("its route did not pass it");
    expect(task.stages()).toEqual(["plan", "review", "ship"]);
  });

  it("is refused when no checkpoint listed after it is ahead either", async () => {
    const task = await taskOf({ plan: gated("plan", "ship", "build", true) });
    expect(() => task.give("plan_ok", { choice: "yes", to: "built" })).toThrow(
      "does not come to checkpoint built any more",
    );
  });
});

describe("a rework at the stage the task was to run to", () => {
  it("does not lose the stop, and going on to the same target does the rework first", async () => {
    const task = await taskOf();
    await task.answer("plan_ok", { choice: "yes", to: "built" });
    await task.answer("build_ok", { choice: "no" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
    await task.answer("run-to", { choice: "continue", to: "built" });
    expect(task.open()).toMatchObject({ gate: "plan_ok", stage: "plan" });
    await task.answer("plan_ok", { choice: "yes" });
    await task.answer("build_ok", { choice: "yes" });
    expect(task.open()).toMatchObject({ gate: "run-to", stage: "build" });
    expect(task.stages()).toEqual(["plan", "build", "plan", "build"]);
  });

  it("is taken where a worker chooses the edge only when the gate declares it", async () => {
    const chosen = (x: JsonObject): StageSpec => ({
      worker: "builder",
      outputs: "A note.",
      gates: { build_ok: asks({ ...YES_NO, ...x }) },
      to: [
        { to: "build", when: "It has to be done again." },
        { to: "review", when: "It is right." },
      ],
    });
    const script = FIRST_EDGE;
    const declared = await taskOf({
      build: chosen({ rework: ["no"] }),
      script,
    });
    await declared.answer("plan_ok", { choice: "yes" });
    await declared.answer("build_ok", { choice: "no", to: "built" });
    await declared.answer("build_ok", { choice: "no" });
    expect(declared.open()).toMatchObject({ gate: "run-to", stage: "build" });
    // The answer before the stop still says that the edge leads back.
    await declared.answer("run-to", { choice: "continue", to: "built" });
    expect(declared.stages()).toEqual(["plan", "build", "build", "build"]);

    const silent = await taskOf({ build: chosen({}), script });
    await silent.answer("plan_ok", { choice: "yes" });
    expect(() =>
      silent.give("build_ok", { choice: "no", to: "built" }),
    ).toThrow("has already been at checkpoint built");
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
