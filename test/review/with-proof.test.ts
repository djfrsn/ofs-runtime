/**
 * Proof and review together: a task with an approved proof plan, evidence the runtime collected
 * and a review stage. The reviewer is told the plan's criteria and the runtime's evidence (never
 * the implementer's summary), and the evidence sheet names the reviewer and its independence.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { renderSheet } from "../../src/proof/sheet.js";
import { ReviewPolicy } from "../../src/review/policy.js";
import type { JsonObject } from "../../src/model/types.js";
import { makeFactory } from "../exec/helpers.js";
import {
  BASE_FILES,
  harness,
  IMPLEMENTATION,
  makeRepo,
  ofType,
  runTask,
  useProofTemp,
} from "../proof/helpers.js";
import { reviewResult } from "./helpers.js";

const t = useProofTemp();
const SUMMARY = "IMPLEMENTER-SUMMARY-52c1";

const PLAN: JsonObject = {
  criteria: [
    {
      id: "c1",
      text: "value.txt holds 2",
      proof: {
        type: "test",
        run: "sh tests/value.test.sh",
        files: ["tests/value.test.sh"],
      },
    },
    {
      id: "c2",
      text: "the README still reads well",
      proof: { type: "human", instructions: "Read the README." },
    },
  ],
};

function factory(root: string) {
  const f = makeFactory({
    name: "proof-review-factory",
    root,
    workers: {
      foreman: { role: "foreman" },
      planner: {},
      implementer: {},
      reviewer: {},
    },
    blueprint: {
      worker: "foreman",
      start: "plan",
      stages: {
        plan: {
          worker: "planner",
          outputs: "The acceptance criteria and their proofs.",
          x: { proofPlan: { gate: "approve-plan" }, maxAttempts: 1 },
          gates: {
            "approve-plan": {
              prompt: "Approve the proof plan?",
              outputs: "approve or revise",
              x: { answers: ["approve", "revise"] },
            },
          },
          to: "implement",
        },
        implement: {
          worker: "implementer",
          outputs: "A summary.",
          x: { evidence: "collect", maxAttempts: 0 },
          to: "review",
        },
        review: {
          worker: "reviewer",
          prompt: "Review the change.",
          x: { review: true },
          to: "end",
        },
      },
    },
  });
  f.repositories = [{ owner: "example-org", name: "app" }];
  (
    f.workers["implementer"] as NonNullable<typeof f.workers.implementer>
  ).harness = { type: "claude-code", model: "opus" };
  (f.workers["reviewer"] as NonNullable<typeof f.workers.reviewer>).ext = {
    "x-role": "reviewer",
  };
  return f;
}

const RULES: FakeRule[] = [
  { kind: "stage", stage: "plan", reply: reply.done({ "x-proof": PLAN }) },
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done({ summary: SUMMARY }, { files: IMPLEMENTATION }),
  },
  {
    kind: "stage",
    stage: "review",
    reply: {
      result: {
        status: "done",
        outputs: reviewResult([], ["c1", "c2"]),
      },
    },
  },
];

describe("a review stage in a task with a proof plan", () => {
  it("reviews against the approved criteria and the runtime's evidence, and the sheet names the reviewer", async () => {
    const repo = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
    const review = new ReviewPolicy({
      roles: { reviewer: { adapter: "codex", model: "gpt-example" } },
    });
    const h = harness(
      factory(t.dir("factory")),
      { "example-org/app": repo },
      RULES,
      { review },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");

    // The runtime proved c1 (red on base, green on head); c2 waits for a person.
    const evidence = ofType(events, "proof.evidence.collected").map((e) => [
      e.payload.criterion,
      e.payload.status,
    ]);
    expect(evidence).toEqual([
      ["c1", "passed"],
      ["c2", "needs_human"],
    ]);

    // The reviewer: another model family than the author, in a new session, on the mapped model.
    const assigned = ofType(events, "review.assigned");
    expect(assigned).toHaveLength(1);
    expect(assigned[0]?.payload).toMatchObject({
      role: "reviewer",
      adapter: "codex",
      model: "gpt-example",
      author: "implementer",
      authorAdapter: "claude-code",
      authorModel: "opus",
      independence: "different-family",
    });
    const turn = h.agent.calls.find(
      (c) => c.kind === "stage" && c.meta.stage === "review",
    );
    expect(turn?.worker.harness).toMatchObject({
      type: "codex",
      model: "gpt-example",
    });
    expect(turn?.sessionKey).not.toBe(
      h.agent.calls.find((c) => c.meta.stage === "implement")?.sessionKey,
    );

    // Its prompt: the plan's criteria, the diff, the runtime's evidence; nothing the implementer said.
    const prompt = turn?.prompt ?? "";
    expect(prompt).toContain("From the task's approved proof plan:");
    expect(prompt).toContain("- `c1` value.txt holds 2");
    expect(prompt).toMatch(/- `c1` \(test\): passed/);
    expect(prompt).toMatch(/- `c2` \(human\): needs human/);
    expect(prompt).toContain("+2");
    expect(prompt).not.toContain(SUMMARY);

    // The sheet, from the same log: the criteria, the reviewer and its independence.
    const html = renderSheet(events);
    expect(html).toContain("value.txt holds 2");
    expect(html).toContain("Independence: <strong>different-family</strong>");
    expect(html).toMatch(
      /Reviewer: <strong>reviewer<\/strong> \(codex, gpt-example\); author claude-code, opus/,
    );
    expect(html).toContain("Risk tier: <strong>medium</strong>");
    expect(html).not.toContain("No reviewer recorded");
  });
});
