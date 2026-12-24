/**
 * The way a task has before it from an open gate (`src/exec/run-to-plan.ts`): what each answer
 * does with and without a target, read from the blueprint the task runs under. The refusals are
 * those of `ofs answer --to`, word for word.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { keepFactory } from "../../src/exec/factory-digest.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { answerGate, type GateAnswerInput } from "../../src/exec/gates.js";
import { answerWays, type Way } from "../../src/exec/run-to-plan.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { makeFactory, useTempHome, type StageSpec } from "./helpers.js";

const ctx = useTempHome();

const asks = (x: JsonObject) => ({
  prompt: "Go on?",
  outputs: "yes",
  x: { answers: ["yes", "no"], ...x },
});

/** A stage whose gate `<name>_ok` leads to `on` with `yes` and to `back` with `no`. */
const gated = (
  name: string,
  on: string,
  back: string,
  x: JsonObject = {},
): StageSpec => ({
  worker: "builder",
  outputs: "A note.",
  gates: { [`${name}_ok`]: asks(x) },
  to: [
    {
      to: back,
      when: "No.",
      x: { when: { gate: `${name}_ok`, equals: "no" } },
    },
    { to: on, when: "Yes." },
  ],
});

/**
 * plan (plan_ok) -> build (build_ok, answered ahead with yes) -> review (review_ok) -> ship ->
 * end; `no` goes back to plan, and from review to build. Checkpoints: planned, built, reviewed.
 */
async function taskOf() {
  const factory = makeFactory({
    name: "ways",
    root: ctx.home,
    workers: { foreman: { role: "foreman" }, builder: {} },
    blueprint: {
      worker: "foreman",
      start: "plan",
      stages: {
        plan: gated("plan", "build", "plan"),
        build: gated("build", "review", "plan", { preApprovable: "yes" }),
        review: gated("review", "ship", "build"),
        ship: { worker: "builder", outputs: "A note.", to: "end" },
      },
    },
    blueprintX: {
      checkpoints: [
        { name: "planned", stage: "plan" },
        { name: "built", stage: "build" },
        { name: "reviewed", stage: "review" },
      ],
    },
  });
  const store = Store.open(factory);
  keepFactory(store, factory);
  const driver = new FakeAgent(() => reply.done({ note: "done" }), {
    sessions: store.sessions,
  });
  const executor = new Executor({ factory, store, driver });
  const taskId = executor.createTask("Add a --quiet flag.").id;
  await executor.run(taskId);
  const open = () => {
    const [gate, ...more] = store.listGates({ taskId, status: "open" });
    if (gate === undefined || more.length > 0) throw new Error("not one gate");
    return gate;
  };
  const answer = (input: GateAnswerInput) => {
    answerGate(store, open().id, { channel: "cli", ...input }, "human");
    return executor.run(taskId);
  };
  const ways = () => {
    const read = answerWays(store, open());
    if ("problem" in read) throw new Error(read.problem);
    return read.ways;
  };
  return { store, open, answer, ways };
}

/** A way as one line: each step with what becomes of it. */
const said = (way: Partial<Way> | undefined) =>
  (way?.steps ?? []).map((step) => `${step.name} ${step.does}`).join(", ");

describe("the ways from an open gate", () => {
  it("lists every answer, and what each does without a target and with each", async () => {
    const task = await taskOf();
    const [yes, no] = task.ways();
    expect([yes?.choice, no?.choice]).toEqual(["yes", "no"]);
    // Without a target nothing is answered ahead: the next gate that opens stops the task.
    expect(said(yes?.without)).toBe(
      "build runs, build_ok stops, built later, review later, review_ok later, reviewed later, ship later",
    );
    expect(yes?.without?.branches).toBe(false);
    const to = (name: string) => yes?.targets.find((t) => t.to === name);
    expect(yes?.targets.map((target) => target.to)).toEqual([
      "next",
      "planned",
      "built",
      "reviewed",
    ]);
    // The checkpoint of the next stage: its gate is answered by the approval, and the task stops.
    expect(said(to("built"))).toBe(
      "build runs, build_ok preapproved, built stops, review later, review_ok later, reviewed later, ship later",
    );
    // Further on, a gate that is not answered ahead stops the task before the target.
    expect(said(to("reviewed"))).toBe(
      "build runs, build_ok preapproved, built passes, review runs, review_ok stops, reviewed later, ship later",
    );
    // After the next stage the task stops with no checkpoint to name: the stage says so.
    expect(said(to("next"))).toBe(
      "build stops, build_ok preapproved, built passes, review later, review_ok later, reviewed later, ship later",
    );
    // What the task has been at is refused in the words of the command.
    expect(to("planned")?.refused).toContain(
      "the task has already been at checkpoint planned",
    );
    expect(to("planned")?.steps).toBeUndefined();
    // `no` sends the task back: the stage runs again and asks again.
    expect(said(no?.without)).toBe(
      "plan runs, plan_ok stops, planned later, build later, build_ok later, built later, review later, review_ok later, reviewed later, ship later",
    );
  });

  it("keeps a target that stands for an answer that names none", async () => {
    const task = await taskOf();
    await task.answer({ choice: "yes", to: "reviewed" });
    // The approval answered build_ok; review_ok is not answered ahead and waits.
    expect(task.open().gate).toBe("review_ok");
    const [yes] = task.ways();
    expect(yes?.without?.standing).toBe("reviewed");
    expect(said(yes?.without)).toBe("reviewed stops, ship later");
    await task.answer({ choice: "yes" });
    // At the gate where the task stopped no target stands any more.
    expect(task.open().gate).toBe("run-to");
    const [go, iterate] = task.ways();
    expect(go?.without?.standing).toBeUndefined();
    expect(said(go?.without)).toBe("ship runs");
    expect(said(go?.targets.find((t) => t.to === "next"))).toBe("ship stops");
    expect(
      iterate?.targets.every((t) =>
        t.refused?.includes("iterate takes no target"),
      ),
    ).toBe(true);
    // It runs the stage again and stops here again, whatever lies ahead.
    expect(said(iterate?.without)).toBe("review runs, run-to stops");
  });
});
