/**
 * A factory that enforces the form of the criteria it has proposed: `x-ofs.outputSchema` beside
 * `x-ofs.proposeCriteria`, with a pattern on each text (docs/review.md, "How a criterion is
 * written").
 */
import { expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import { logOf } from "../review/helpers.js";
import { criteriaFile, waiting } from "./rework-helpers.js";

const LOOSE = "The greeting names the guest.";
const FORMED =
  "Given a name, when greet is called, then the greeting names it.";

const STAGE: JsonObject = {
  worker: "foreman",
  prompt: "Propose.",
  outputs: "The acceptance criteria.",
  "x-ofs": {
    proposeCriteria: { gate: "criteria" },
    outputSchema: {
      type: "object",
      required: ["criteria"],
      properties: {
        criteria: {
          type: "array",
          items: { type: "string", pattern: "^Given .+, when .+, then .+" },
        },
      },
    },
  },
  gates: {
    criteria: {
      prompt: "Approve the criteria?",
      outputs: "approve",
      "x-ofs": { answers: ["approve"] },
    },
  },
  to: "implement",
};

it("refuses a proposed list that does not match the stage's pattern, and takes one that does", async () => {
  const w = await waiting({
    given: [],
    request: { criteria: "proposed" },
    stages: { criteria: STAGE },
    foremanRole: "foreman",
    extra: [
      {
        kind: "stage",
        stage: "criteria",
        reply: ({ meta }) => {
          const criteria = meta.attempt === 1 ? [FORMED, LOOSE] : [FORMED];
          return { result: { status: "done", outputs: { criteria } } };
        },
      },
    ],
  });
  const [, again, ...more] = w.prompts("criteria");
  expect(again).toContain("outputs/criteria/1 must match pattern");
  expect(more).toEqual([]);
  const proposed = (await logOf(w.home, w.taskId)).filter(
    (e) => e.type === "criteria.proposed",
  );
  expect(proposed.map(({ payload }) => payload["criteria"])).toEqual([
    [{ id: "AC1", text: FORMED }],
  ]);
  // The pattern is for the worker's outputs: what a person gives at the gate has any wording.
  const answer = await w.run([
    "answer",
    w.gateId,
    "approve",
    "--criteria",
    criteriaFile(LOOSE),
  ]);
  expect(answer.code, answer.err).toBe(0);
  expect(w.prompts("implement")[0]).toContain(LOOSE);
});
