/**
 * What a stage that proposes criteria is told about writing them, and which lists are refused
 * (docs/review.md, "How a criterion is written"). The whole path of a proposal is in
 * `test/runtime/criteria-proposed.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { proposalProblem, proposalPrompt } from "../../src/exec/proposal.js";
import type { Stage } from "../../src/model/types.js";

/** A proposing stage by itself, for what it is told and what is taken from it. */
const STAGE: Stage = {
  kind: "leaf",
  name: "criteria",
  worker: "foreman",
  prompt: "Propose what the change must do.",
  gates: [],
  to: [{ to: "implement", ext: {} }],
  ext: { "x-ofs": { proposeCriteria: { approval: "none" } } },
};
const LIMITED = { ext: { "x-ofs": { request: { maxCriteria: 2 } } } };

describe("how a proposed criterion is written", () => {
  it("is told as a default: an outcome and no instruction, an example of each, and the prompt goes first", () => {
    const brief = proposalPrompt(LIMITED, STAGE, 1);
    for (const part of [
      "states one outcome someone can observe from outside the code",
      "never an instruction to whoever builds or reviews the change",
      'An instruction, so not a criterion: "Add an index',
      'The same as an outcome: "Given a shop',
      "unless this stage's own prompt asks for another form or another rule; then follow that prompt",
    ])
      expect(brief).toContain(part);
  });

  it.each([
    ["no list", "One text.", "must be a list of strings"],
    ["an empty list", [], "holds no criterion"],
    ["more than the factory allows", ["a", "b", "c"], "3 criteria are more"],
    ["a text that is too long", ["a".repeat(4001)], "at most 4000"],
  ])("is refused as %s", (_what, criteria, problem) => {
    expect(proposalProblem(LIMITED, STAGE, { criteria })).toContain(problem);
  });
});
