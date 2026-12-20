/**
 * The last section of a description, when the factory asks for one (`x-ofs.deliver.review`):
 * the verdict, how many reviews there were and what the last one found, read from the log of the
 * task's review stage (docs/delivery.md).
 */
import { describe, expect, it } from "vitest";
import { reviewSection } from "../../src/deliver/review-section.js";
import type { LogEvent } from "../../src/deliver/test-plan.js";

/** A review stage's log: the risk it computed and the result it was accepted with. */
function review(
  visit: number,
  verdict: string,
  findings: ReadonlyArray<{
    file: string;
    line: number;
    severity: string;
    description: string;
  }> = [],
): LogEvent[] {
  return [
    {
      type: "risk.computed",
      stage: "review",
      payload: { visit, tier: "medium", reasons: [] },
    },
    {
      type: "output.accepted",
      stage: "review",
      payload: { visit, attempt: 1, outputs: { verdict, findings } },
    },
  ];
}

describe("the review section", () => {
  it("is there only when the factory asks for one", () => {
    expect(reviewSection(review(1, "approved"), false)).toBeUndefined();
    expect(reviewSection(review(1, "approved"), true)).toEqual([
      "Verdict: approved, after 1 review(s).",
      "The last review found nothing to report.",
    ]);
  });

  it("gives the verdict, the number of reviews and each finding on one line", () => {
    const events = [
      ...review(1, "changes_requested", [
        { file: "greet.js", line: 2, severity: "high", description: "no test" },
      ]),
      ...review(2, "approved", [
        {
          file: "greet.js",
          line: 3,
          severity: "low",
          description: "a <b>nit</b> @octocat",
        },
      ]),
    ];
    expect(reviewSection(events, true)).toEqual([
      "Verdict: approved, after 2 review(s).",
      "What the reviews before the last found (1):",
      "- raised in review 1: high, greet.js:2: no test — fixed (review 2 did not list it again)",
      "What the last review found (1):",
      "- low, greet.js:3: a &lt;b&gt;nit&lt;/b&gt; octocat",
    ]);
  });

  /**
   * A finding's description has no limit of its own, and a reviewer's real one ran to 463
   * characters: its line keeps the first 200 and says that it was cut.
   */
  it("marks a finding it cut to one line's length", () => {
    const long = `${"a".repeat(199)} b and the rest of what the reviewer wrote`;
    const events = review(1, "approved", [
      { file: "greet.js", line: 2, severity: "low", description: long },
      { file: "greet.js", line: 3, severity: "low", description: "short" },
    ]);
    expect(reviewSection(events, true)).toEqual([
      "Verdict: approved, after 1 review(s).",
      "What the last review found (2):",
      `- low, greet.js:2: ${"a".repeat(199)}…`,
      "- low, greet.js:3: short",
    ]);
  });

  /**
   * What was found and what was fixed, over three reviews: a finding the next review lists again
   * is never called fixed, and one it drops is (decision 312).
   */
  it("says of each earlier finding whether the log shows it fixed", () => {
    const stays = {
      file: "greet.js",
      line: 9,
      severity: "low",
      description: "a name of its own would read better",
    };
    const events = [
      ...review(1, "changes_requested", [
        { file: "greet.js", line: 2, severity: "high", description: "no test" },
        stays,
      ]),
      ...review(2, "changes_requested", [stays]),
      ...review(3, "approved", []),
    ];
    expect(reviewSection(events, true)).toEqual([
      "Verdict: approved, after 3 review(s).",
      "What the reviews before the last found (3):",
      "- raised in review 1: high, greet.js:2: no test — fixed (review 2 did not list it again)",
      "- raised in review 1: low, greet.js:9: a name of its own would read better — raised again in review 2",
      "- raised in review 2: low, greet.js:9: a name of its own would read better — fixed (review 3 did not list it again)",
      "The last review found nothing to report.",
    ]);
  });

  it("says so when the task's log holds no review", () => {
    expect(reviewSection([], true)).toEqual([
      "No review of this change is in the task's log.",
    ]);
    // A stage that is a review and whose review was skipped for low risk is no review either.
    expect(
      reviewSection(
        [
          {
            type: "review.skipped",
            stage: "review",
            payload: { visit: 1, tier: "low", reason: "low risk" },
          },
        ],
        true,
      ),
    ).toEqual(["No review of this change is in the task's log."]);
  });
});
