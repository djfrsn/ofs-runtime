/**
 * A rework answer that changes the criteria of a task with a proof plan (`ofs answer
 * --criteria`): the task goes through its plan stage first, so the proofs that run next are those
 * of a plan made, and approved, under the criteria in force. Where the plan stage cannot be
 * entered from the gate's stage, the answer is refused.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepFactory } from "../../src/exec/factory-digest.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { GateAnswerError } from "../../src/exec/gates.js";
import { readReviewContext } from "../../src/review/evidence.js";
import {
  drive,
  makeFactory,
  type ScriptedAnswer,
  type StageSpec,
} from "../exec/helpers.js";
import { harness, makeRepo, ofType, useProofTemp } from "./helpers.js";

const t = useProofTemp();

const holds = (n: number) => ({
  criteria: [
    {
      id: "AC1",
      text: `value.txt holds ${n}`,
      proof: { type: "command", run: `grep -q ${n} value.txt` },
    },
  ],
});

/** The planner plans for 2 and then for 3; the implementer writes 2 and then 3. */
const RULES: FakeRule[] = [1, 2].flatMap((visit): FakeRule[] => [
  {
    kind: "stage",
    stage: "plan",
    visit,
    reply: reply.done({ "x-proof": holds(visit + 1) }),
  },
  {
    kind: "stage",
    stage: "implement",
    visit,
    reply: reply.done(
      { summary: "done" },
      { files: { "value.txt": `${visit + 1}\n` } },
    ),
  },
]);
const SHIPS: FakeRule = {
  kind: "stage",
  stage: "ship",
  reply: reply.done({ note: "ready" }),
};

const PLAN: StageSpec = {
  worker: "planner",
  outputs: "The plan.",
  x: { proofPlan: { gate: "approve-plan" }, maxAttempts: 1 },
  gates: {
    "approve-plan": {
      prompt: "Approve the proof plan?",
      outputs: "approve or revise",
      x: { answers: ["approve", "revise"] },
    },
  },
  to: "implement",
};
const IMPLEMENT: StageSpec = {
  worker: "implementer",
  outputs: "A summary.",
  x: { evidence: "collect", maxAttempts: 0 },
  to: "ship",
};
/** `rework` at its gate goes back to implement, by an edge the runtime follows itself. */
const SHIP: StageSpec = {
  worker: "foreman",
  outputs: "A note.",
  gates: {
    ship: {
      prompt: "Ship it?",
      outputs: "ship or rework",
      x: { answers: ["ship", "rework"] },
    },
  },
  to: [
    { to: "implement", x: { when: { gate: "ship", equals: "rework" } } },
    { to: "end" },
  ],
};

const APPROVE: ScriptedAnswer = {
  gate: "approve-plan",
  choice: "approve",
  by: "person",
};
const REWORK: ScriptedAnswer = {
  gate: "ship",
  choice: "rework",
  by: "person",
  criteria: ["value.txt holds 3"],
};

/** A task of a factory with these root stages, run with the answers. */
async function run(
  stages: Record<string, StageSpec>,
  start: string,
  answers: ScriptedAnswer[],
) {
  const factory = makeFactory({
    name: "proof-factory",
    root: t.dir("factory"),
    workers: { foreman: { role: "foreman" }, planner: {}, implementer: {} },
    blueprint: { worker: "foreman", start, stages },
  });
  factory.repositories = [{ owner: "example-org", name: "app" }];
  const repo = makeRepo(join(t.dir("repo"), "app"), { "value.txt": "1\n" });
  const h = harness(factory, { "example-org/app": repo }, [...RULES, SHIPS]);
  // The runtime's copy of the factory, which says where an answer of a gate leads.
  keepFactory(h.store, factory);
  const task = h.executor.createTask("Make value.txt hold 2.");
  const { outcome } = await drive(h.executor, task.id, answers);
  const prompt = (stage: string, visit: number) =>
    h.agent.calls.find((c) => c.meta.stage === stage && c.meta.visit === visit)
      ?.prompt ?? "";
  return { outcome, events: h.store.events(task.id), prompt };
}

describe("criteria changed at a gate in a task with a proof plan", () => {
  it("goes through the plan stage first, and the new plan's proofs are the ones that run", async () => {
    const { outcome, events, prompt } = await run(
      { plan: PLAN, implement: IMPLEMENT, ship: SHIP },
      "plan",
      [APPROVE, REWORK, APPROVE, { gate: "ship", choice: "ship" }],
    );
    expect(outcome.status, outcome.failureReason).toBe("completed");

    // The edge the answer chose names implement; the runtime entered plan in its place.
    const edge = ofType(events, "edge.chosen").find(
      (e) => e.payload.insteadOf !== undefined,
    );
    expect(edge?.payload).toMatchObject({
      from: "ship",
      to: "plan",
      insteadOf: "implement",
      kickback: true,
    });
    const entered = ofType(events, "stage.started")
      .filter((e) => e.payload.visit === 2)
      .map((e) => e.stage);
    expect(entered).toEqual(["plan", "implement", "ship"]);

    const plans = ofType(events, "proof.plan.recorded");
    expect(plans.map((e) => e.payload.commands)).toEqual([
      ["AC1 (command, on the head commit): grep -q 2 value.txt"],
      ["AC1 (command, on the head commit): grep -q 3 value.txt"],
    ]);
    expect(ofType(events, "proof.plan.approved")).toHaveLength(2);
    // value.txt holds 3 now: the first plan's proof would fail, and the second one's passed.
    const collected = ofType(events, "proof.evidence.collected").at(-1);
    expect(collected?.payload).toMatchObject({
      planDigest: plans[1]?.payload.planDigest,
      status: "passed",
    });

    expect(prompt("plan", 2)).toMatch(
      /The task's criteria were changed at gate ship by person at \S+Z, after its last proof plan was recorded: that plan no longer stands\./,
    );
    expect(prompt("plan", 1)).not.toContain("no longer stands");
    const implement = prompt("implement", 2);
    expect(implement).toContain("grep -q 3 value.txt");
    expect(implement).not.toContain("This plan was approved before");
    // The reviewer is given the new plan's criteria again, with what the runtime proved.
    expect(readReviewContext(events, "r")).toMatchObject({
      criteriaSource: "proof-plan",
      criteria: [{ id: "AC1", text: "value.txt holds 3" }],
    });
  });

  it("an answer without new criteria goes where its edge leads, as before", async () => {
    const { outcome, events } = await run(
      { plan: PLAN, implement: IMPLEMENT, ship: SHIP },
      "plan",
      [
        APPROVE,
        { gate: "ship", choice: "rework", by: "person" },
        { gate: "ship", choice: "ship" },
      ],
    );
    // The implementer writes 3 in its second visit, and the one plan there is proves 2.
    expect(outcome.status).toBe("failed");
    expect(ofType(events, "proof.plan.recorded")).toHaveLength(1);
    expect(
      ofType(events, "edge.chosen").some((e) => "insteadOf" in e.payload),
    ).toBe(false);
  });

  it("is refused when the plan stage cannot be entered from the gate's stage", async () => {
    const build: StageSpec = {
      worker: "foreman",
      to: "end",
      scope: {
        start: "implement",
        stages: { implement: IMPLEMENT, ship: SHIP },
      },
    };
    const refused = run({ plan: { ...PLAN, to: "build" }, build }, "plan", [
      APPROVE,
      REWORK,
    ]);
    await expect(refused).rejects.toThrow(GateAnswerError);
    await expect(refused).rejects.toThrow(
      "the task has a proof plan from stage plan, and no edge of stage ship can enter that stage (it is in another scope)",
    );
  });
});
