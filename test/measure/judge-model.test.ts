/** Which model judges for a scorer (docs/measure.md, "Which model judges"). */
import { describe, expect, it } from "vitest";
import {
  chooseJudge,
  judgeCandidates,
  type JudgeCandidate,
} from "../../src/measure/judge-model.js";

const opus = { adapter: "claude-code", model: "opus" };
const sonnet: JudgeCandidate = {
  adapter: "claude-code",
  model: "sonnet",
  family: "anthropic",
};
const sol: JudgeCandidate = {
  adapter: "codex",
  model: "gpt-6.1-sol",
  family: "openai",
};
const pick = (candidates: JudgeCandidate[]) =>
  chooseJudge({ named: undefined, candidates, doneBy: opus });

describe("the judge of a scorer that names no model", () => {
  it("is another company's model, then another model of the same company, then the one that did the work", () => {
    expect(pick([sonnet, sol])).toEqual({
      adapter: "codex",
      model: "gpt-6.1-sol",
      independence: "different-family",
    });
    expect(pick([sonnet])).toEqual({
      adapter: "claude-code",
      model: "sonnet",
      independence: "different-model",
    });
    expect(pick([])).toEqual({
      ...opus,
      independence: "same-model-new-session",
    });
  });

  it("runs at the reasoning level its role is set to", () => {
    expect(pick([{ ...sol, reasoningLevel: "high" }]).reasoningLevel).toBe(
      "high",
    );
  });
});

describe("the judge of a scorer that names its model", () => {
  it("is that model, whatever else the machine has", () => {
    expect(
      chooseJudge({ named: opus, candidates: [sonnet, sol], doneBy: opus }),
    ).toEqual({ ...opus, independence: "same-model-new-session" });
  });
});

describe("the models a machine has for its roles", () => {
  it("are those of every role with their candidates and escalations, the reviewer's first, on adapters it knows", () => {
    const roles = {
      worker: { adapter: "claude-code", model: "opus" },
      other: { adapter: "gone", model: "x" },
      unset: { adapter: "claude-code", model: "" },
      reviewer: {
        adapter: "claude-code",
        model: "sonnet",
        escalation: { model: "claude-fable-5" },
        candidates: [{ adapter: "codex", model: "gpt-6.1-sol" }],
      },
    };
    const found = judgeCandidates(roles, (adapter) => adapter !== "gone");
    expect(new Set(found.map((c) => c.model))).toEqual(
      new Set(["sonnet", "gpt-6.1-sol", "claude-fable-5", "opus"]),
    );
    expect(found[0]?.model).toBe("sonnet");
    expect(found.at(-1)?.model).toBe("opus");
  });
});
