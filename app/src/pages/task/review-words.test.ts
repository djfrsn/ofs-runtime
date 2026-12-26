/** The words of a review: how risky its change is and why, and a finding as a line of its own. */
import { expect, test } from "vitest";
import { computeRisk } from "../../../../src/review/risk.ts";
import type { ReviewData } from "./depth-reads.ts";
import { findingWords } from "./finding-words.ts";
import { riskOf } from "./risk-words.ts";

const review = (
  tier: string | undefined,
  tierReasons: string[],
  escalated?: boolean,
): ReviewData => ({
  round: 1,
  tier,
  tierReasons,
  reviewer: { adapter: "codex", model: "gpt-5.6-luna", escalated },
  criteria: [],
  findings: [],
});

const why = (tier: string, ...reasons: string[]) =>
  riskOf(review(tier, reasons))?.why;

type Input = Parameters<typeof computeRisk>[0];

/** The reasons as the runtime itself writes them, so that a change of its words is seen here. */
const computed = (
  rules: Input["config"]["rules"],
  other: Partial<Pick<Input, "declared" | "model">> = {},
) => {
  const { tier, reasons } = computeRisk({
    config: { default: "medium", rules, testFiles: ["test/**"] },
    diff: {
      available: true,
      files: [{ path: "package.json", added: 400, removed: 112 }],
    },
    model: [],
    ...other,
  });
  return riskOf(review(tier, reasons));
};

test("each level says who reviews a change of it", () => {
  const means = (tier: string, escalated?: boolean) =>
    riskOf(review(tier, [], escalated))?.means;
  expect(means("low")).toBe("No reviewer: the checks alone decide.");
  expect(means("medium")).toBe("One reviewer, on its usual model.");
  expect(means("high", true)).toBe("One reviewer, on a stronger model.");
  // The factory names no stronger model: none is claimed.
  expect(means("high", false)).not.toContain("on a stronger model");
});

test("a level nobody wrote down, or one the page does not know, has no mark", () => {
  expect(riskOf(review(undefined, []))).toBeUndefined();
  expect(riskOf(review("standard", []))).toBeUndefined();
  expect(riskOf(review("toString", []))).toBeUndefined();
});

test("why a change has its level, from the reasons the runtime writes", () => {
  expect(computed([])).toMatchObject({
    level: "medium",
    why: "No rule names these files, so it has the factory's usual level.",
  });
  expect(computed([{ tier: "high", paths: ["package.json"] }])).toMatchObject({
    level: "high",
    why: "It changes package.json, which this factory lists as high risk.",
  });
  expect(
    computed([{ tier: "high", minDiffLines: 500, testFilesChanged: false }])
      ?.why,
  ).toBe(
    "It changes 512 lines (500 or more) and changes no test, which this factory lists as high risk.",
  );
  // A rule of a lower level did not give it its own.
  expect(computed([{ tier: "low", paths: ["*.json"] }])).toMatchObject({
    level: "medium",
    why: "No rule puts it higher, so it has the factory's usual level.",
  });
  expect(computed([], { declared: "high" })?.why).toBe(
    "Whoever started the task put it at high, up from medium.",
  );
  expect(
    computed([], { model: [{ stage: "implement", value: "high" }] })?.why,
  ).toBe("The agent at Implement put it at high, up from medium.");
});

test("several reasons are one sentence, so that a risk says two at the most", () => {
  expect(
    computed([
      { tier: "high", paths: ["package.json"] },
      { tier: "high", minDiffLines: 500 },
    ])?.why,
  ).toBe(
    "It changes package.json, which this factory lists as high risk; it changes 512 lines (500 or more), which this factory lists as high risk.",
  );
});

test("a reason the page does not know is said as it is, and none at all is said too", () => {
  expect(why("high", "a merge was resolved by hand")).toBe(
    "a merge was resolved by hand",
  );
  expect(why("high")).toBe(
    "The task's log does not say what gave it this level.",
  );
});

test("a finding's first sentence is its title, and the rest stands under it", () => {
  expect(
    findingWords("The `index` is deleted too early. A search finds nothing."),
  ).toEqual({
    title: "The index is deleted too early.",
    rest: "A search finds nothing.",
  });
  expect(findingWords("No test covers the swap.")).toEqual({
    title: "No test covers the swap.",
    rest: undefined,
  });
  expect(findingWords("**Race in v1.2 of the job**\n\n1. One\n2. Two")).toEqual(
    { title: "Race in v1.2 of the job", rest: "1. One\n2. Two" },
  );
  // Nothing is lost where the first line is the start of a block of code.
  expect(findingWords("```ts\nlet a;\n```").rest).toBe("```ts\nlet a;\n```");
  expect(findingWords("").title).toBe("Finding");
});
