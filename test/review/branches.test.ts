/**
 * The review policy's smaller rules on inputs the other review tests do not give: odd risk
 * settings and declared tiers, `x-ofs.review` values, model families, and the evidence a reviewer
 * is shown for checks that timed out or carry odd values.
 */
import { describe, expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import { renderDiff } from "../../src/review/diff.js";
import {
  readReviewContext,
  type LooseEvent,
} from "../../src/review/evidence.js";
import { reviewPrompt } from "../../src/review/prompt.js";
import { computeRisk, riskConfig } from "../../src/review/risk.js";
import { deriveFamily, modelId } from "../../src/review/roles.js";
import {
  DEFAULT_MAX_DIFF_BYTES,
  reviewSettings,
} from "../../src/review/settings.js";

describe("risk settings and tiers", () => {
  it("a risk rule that is not a mapping or names no known tier is ignored, so it cannot lower or raise the tier", () => {
    const config = riskConfig({
      ext: {
        "x-ofs": {
          risk: {
            default: "medium",
            rules: [
              "high",
              { tier: "urgent", paths: ["**"] },
              { tier: "high", paths: "src/**" },
            ],
          },
        },
      },
    });
    expect(config.rules).toEqual([{ tier: "high" }]);
    expect(config.default).toBe("medium");
  });

  it("a declared tier that is not low, medium or high is recorded and ignored", () => {
    const r = computeRisk({
      config: riskConfig({ ext: {} }),
      diff: { available: true, files: [] },
      declared: "critical",
      model: [],
    });
    expect(r.tier).toBe("medium");
    expect(r.declaredTier).toBe("critical");
    expect(r.reasons).toContain(
      'declared tier "critical" is not low, medium or high: ignored',
    );
  });

  it("a task without a git diff says so in the reasons: its rules see no changed file", () => {
    const r = computeRisk({
      config: riskConfig({
        ext: {
          "x-ofs": {
            risk: { default: "low", rules: [{ tier: "high", paths: ["**"] }] },
          },
        },
      }),
      diff: { available: false, files: [] },
      model: [],
    });
    expect(r.tier).toBe("low");
    expect(r.reasons[0]).toBe(
      "no git diff is available (the task has no git worktree): rules see no changed file",
    );
  });
});

describe("x-ofs.review of a stage", () => {
  it("is no review stage when absent, null or false", () => {
    expect(reviewSettings(undefined, "s")).toBeUndefined();
    expect(reviewSettings(null, "s")).toBeUndefined();
    expect(reviewSettings(false, "s")).toBeUndefined();
  });

  it("a mapping sets the author and the diff limit; an empty author is no author", () => {
    expect(
      reviewSettings({ author: "implementer", maxDiffBytes: 10 }, "s"),
    ).toEqual({
      author: "implementer",
      maxDiffBytes: 10,
    });
    expect(reviewSettings({ author: "" }, "s")).toEqual({
      maxDiffBytes: DEFAULT_MAX_DIFF_BYTES,
    });
  });

  it("a value that is neither true nor a mapping, or a diff limit below 1, is an error that names the stage", () => {
    expect(() => reviewSettings("yes", "stage review")).toThrow(
      "stage review: x-ofs.review must be true or a mapping",
    );
    for (const bad of [0, 1.5, "big"])
      expect(() =>
        reviewSettings({ maxDiffBytes: bad }, "stage review"),
      ).toThrow(
        "stage review: x-ofs.review.maxDiffBytes must be an integer >= 1",
      );
  });
});

describe("model families", () => {
  it("an opencode model without a provider prefix is its own family and keeps its id", () => {
    expect(deriveFamily("opencode", "big-model")).toBe("opencode");
    expect(modelId("opencode", "big-model")).toBe("big-model");
    expect(deriveFamily("opencode", "openai/gpt-x")).toBe("openai");
    expect(modelId("opencode", "openai/gpt-x")).toBe("gpt-x");
    expect(deriveFamily("other-adapter", "m")).toBe("other-adapter");
  });
});

/** A `check.ran` event with this payload (as read from the log: any JSON). */
const ran = (payload: JsonObject, stage?: string): LooseEvent =>
  stage === undefined
    ? { type: "check.ran", payload }
    : { type: "check.ran", stage, payload };

describe("the evidence a reviewer is shown", () => {
  it("a check that timed out, one without an exit code and one without a stage are each shown for what they are", () => {
    const ctx = readReviewContext(
      [
        ran(
          {
            name: "slow",
            command: "sleep 99",
            passed: false,
            timedOut: true,
            exitCode: null,
          },
          "implement",
        ),
        ran(
          { name: "odd", command: 7, passed: false, exitCode: "x" },
          "implement",
        ),
        ran({ name: "loose", command: "true", passed: true, exitCode: 0 }),
        ran({ command: "no name" }, "implement"),
      ],
      "Do it.",
    );
    const prompt = reviewPrompt({
      title: "x",
      context: ctx,
      diff: renderDiff({ available: false, repos: [] }, 1000),
      protocol: "PROTOCOL",
    });
    expect(prompt).toContain(
      "- stage `implement`, check `slow` (`sleep 99`): timed out",
    );
    expect(prompt).toContain(
      "- stage `implement`, check `odd` (``): failed (exit none)",
    );
    expect(prompt).toContain("- stage `?`, check `loose` (`true`): passed");
    expect(prompt).not.toContain("no name");
  });

  it("factory instructions that are only white space add no section", () => {
    const prompt = reviewPrompt({
      title: "x",
      context: readReviewContext([], "Do it."),
      diff: renderDiff({ available: false, repos: [] }, 1000),
      instructions: "  \n",
      protocol: "PROTOCOL",
    });
    expect(prompt).not.toContain("## Additional instructions from the factory");
    expect(prompt).toContain("No check command ran in this task.");
  });
});
