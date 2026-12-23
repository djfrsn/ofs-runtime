/**
 * The "## Proof" part of the prompt of a stage that collects evidence, in a task whose criteria an
 * answer at a gate replaced after the proof plan was approved (`ofs answer --criteria`): the
 * plan's criteria are the earlier ones, and the prompt says so instead of giving them as what the
 * change is done by.
 */
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { BlueprintIndex } from "../../src/exec/graph.js";
import { proofPrompt } from "../../src/proof/hooks.js";
import { proofSummary } from "../../src/proof/summary.js";
import { readReviewContext } from "../../src/review/evidence.js";
import { ofType, proofTaskSetup, runTask, useProofTemp } from "./helpers.js";

const t = useProofTemp();
const setup = proofTaskSetup(t);

const OLD = "value.txt holds 2";
const NEW = "value.txt holds 3";
const PLAN = {
  criteria: [
    {
      id: "AC1",
      text: OLD,
      proof: { type: "command", run: "grep -q 2 value.txt" },
    },
  ],
};

/** A finished proof task: its factory's implement stage and its log (plan recorded and approved). */
async function proven() {
  const h = setup(PLAN);
  const { outcome, events } = await runTask(h);
  expect(outcome.status, outcome.failureReason).toBe("completed");
  const implement = BlueprintIndex.of(h.factory).stage("implement");
  const prompt = (log: readonly OfsEvent[]) =>
    proofPrompt(h.factory, implement, () => log);
  return { events, prompt };
}

/** The log's own answer of a gate, as a later answer at gate `ship` that carries new criteria. */
function replacing(events: OfsEvent[]): OfsEvent {
  const [answered] = ofType(events, "gate.answered");
  if (answered === undefined) throw new Error("the log holds no answer");
  return {
    ...answered,
    time: "2026-03-09T09:12:00.000Z",
    payload: {
      ...answered.payload,
      gate: "ship",
      choice: "rework",
      criteria: [{ id: "AC1", text: NEW }],
    },
  };
}

describe("the prompt of a plan stage", () => {
  it("names no earlier plan when criteria were approved before the first one", async () => {
    const h = setup(PLAN);
    const { events } = await runTask(h);
    const plan = BlueprintIndex.of(h.factory).stage("plan");
    // Criteria put in force by an answer (an approved proposal, docs/review.md), and no plan yet.
    const approved = [replacing(events)];
    const first = proofPrompt(h.factory, plan, () => approved);
    expect(first).not.toContain("no longer stands");
    // After a plan, the same answer does make that plan stale.
    const stale = proofPrompt(h.factory, plan, () => [...events, ...approved]);
    expect(stale).toContain("no longer stands");
  });
});

describe("the proof part of an evidence stage's prompt", () => {
  it("says that the plan is older than the criteria in force, and what still runs", async () => {
    const { events, prompt } = await proven();
    const after = prompt([...events, replacing(events)]);
    expect(after).toContain(
      "This plan was approved before the criteria were changed at gate ship by person at 2026-03-09T09:12:00.000Z. The criteria it lists are the earlier ones, not the ones in force",
    );
    expect(after).toContain('the list under "Acceptance criteria"');
    expect(after).toContain("one that fails still rejects your result");
    // The plan is still shown: its proofs are what the runtime runs.
    expect(after).toContain(`- AC1: ${OLD}`);
    expect(after.indexOf("This plan was approved before")).toBeLessThan(
      after.indexOf(`- AC1: ${OLD}`),
    );
  });

  it("is as it was while no answer replaced the criteria", async () => {
    const { events, prompt } = await proven();
    const plain = prompt(events);
    expect(plain).toMatch(
      /^\n\n## Proof\nWhen your turn ends and the checks pass, .* Results or evidence you report are ignored\.\n\nProof plan \(sha256 /,
    );
    expect(plain).not.toContain("approved before the criteria were changed");
  });

  it("drops the note once a plan is recorded after the answer", async () => {
    const { events, prompt } = await proven();
    const plan = events.filter((e) => e.type.startsWith("proof.plan."));
    expect(plan.map((e) => e.type)).toEqual([
      "proof.plan.recorded",
      "proof.plan.approved",
    ]);
    expect(prompt([...events, replacing(events), ...plan])).toBe(
      prompt(events),
    );
  });
});

describe("criteria replaced in a task with an approved proof plan", () => {
  const plan = {
    type: "proof.plan.recorded",
    stage: "plan",
    payload: {
      visit: 1,
      planDigest: "d1",
      gate: "approve-plan",
      approve: ["approve"],
      plan: { criteria: [{ id: "AC1", text: OLD, proof: null }] },
      unproven: ["AC1"],
      commands: [],
    },
  };
  const approved = {
    type: "proof.plan.approved",
    payload: { planDigest: "d1", by: "human", choice: "approve" },
  };
  const change = {
    type: "gate.answered",
    time: "2026-03-09T09:12:00.000Z",
    payload: {
      gate: "ship",
      by: "human",
      criteria: [{ id: "AC1", text: NEW }],
    },
  };

  it("the review and the evidence take the new ones, unproven, until another plan is recorded", () => {
    const before = [plan, approved];
    expect(readReviewContext(before, "r").criteriaSource).toBe("proof-plan");
    expect(proofSummary(before)).not.toHaveProperty("criteriaChange");

    const after = [...before, change];
    const context = readReviewContext(after, "r");
    expect(context.criteria).toEqual([{ id: "AC1", text: NEW }]);
    expect(context.change?.gate).toBe("ship");
    const summary = proofSummary(after);
    expect(summary.criteria).toMatchObject([
      { id: "AC1", text: NEW, type: null, status: "unproven" },
    ]);
    expect(summary.criteria[0]?.reason).toContain("changed at gate ship");
    expect(summary.allProven).toBe(false);

    const replanned = [...after, plan, approved];
    expect(readReviewContext(replanned, "r").criteriaSource).toBe("proof-plan");
    expect(proofSummary(replanned)).not.toHaveProperty("criteriaChange");
  });
});
