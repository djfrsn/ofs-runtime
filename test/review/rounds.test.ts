/** Where a review stands: which review this is and what the earlier ones found, read from the log. */
import { describe, expect, it } from "vitest";
import { renderDiff } from "../../src/review/diff.js";
import {
  readReviewContext,
  type LooseEvent,
} from "../../src/review/evidence.js";
import { reviewBrief } from "../../src/review/judge.js";
import { reviewPrompt } from "../../src/review/prompt.js";
import { defaultReviewRules } from "../../src/review/rules.js";
import { earlierReviews, standingSection } from "../../src/review/rounds.js";

const finding = (file: string, severity: string, description = "wrong") => ({
  file,
  line: 7,
  severity,
  description,
});

const accepted = (
  stage: string,
  visit: number,
  outputs: unknown,
): LooseEvent => ({
  type: "output.accepted",
  stage,
  payload: { visit, attempt: 1, outputs },
});

describe("earlierReviews", () => {
  it("reads the reviews of earlier entries of the stage, oldest first", () => {
    const events = [
      accepted("implement", 1, { summary: "done" }),
      accepted("review", 1, {
        verdict: "changes_requested",
        findings: [finding("src/a.ts", "high"), finding("src/b.ts", "low")],
      }),
      accepted("implement", 2, { summary: "fixed" }),
      accepted("review", 2, {
        verdict: "changes_requested",
        findings: [finding("src/b.ts", "medium")],
      }),
    ];
    expect(earlierReviews(events, "review", 3)).toEqual([
      {
        visit: 1,
        verdict: "changes_requested",
        findings: [finding("src/a.ts", "high"), finding("src/b.ts", "low")],
      },
      {
        visit: 2,
        verdict: "changes_requested",
        findings: [finding("src/b.ts", "medium")],
      },
    ]);
    // The entry being planned and later ones are not earlier reviews.
    expect(earlierReviews(events, "review", 2)).toHaveLength(1);
    expect(earlierReviews(events, "review", 1)).toEqual([]);
  });

  it("leaves out an entry skipped for low risk and a result that is not a review", () => {
    const events = [
      accepted("review", 1, {
        verdict: "approved",
        findings: [],
        skipped: true,
        reason: "risk tier low",
      }),
      accepted("review", 2, { verdict: "maybe", findings: [] }),
      accepted("review", 3, { verdict: "approved" }),
    ];
    expect(earlierReviews(events, "review", 4)).toEqual([
      { visit: 3, verdict: "approved", findings: [] },
    ]);
  });

  it("takes the last result of an entry, the one the task went on with", () => {
    const events = [
      accepted("review", 1, {
        verdict: "changes_requested",
        findings: [finding("src/old.ts", "high")],
      }),
      accepted("review", 1, { verdict: "approved", findings: [] }),
    ];
    expect(earlierReviews(events, "review", 2)).toEqual([
      { visit: 1, verdict: "approved", findings: [] },
    ]);
  });
});

describe("standingSection", () => {
  it("says a first review is the first, with the stage's limit", () => {
    const text = standingSection({ visit: 1, maxVisits: 4, earlier: [] }).join(
      "\n",
    );
    expect(text).toContain("## Where this review stands");
    expect(text).toContain("This is review 1 of this change in this task.");
    expect(text).toContain("may enter this stage 4 time(s)");
    expect(text).toContain("this is entry 1");
    expect(text).toContain("No earlier review of this change");
    expect(text).not.toContain("the last review");
  });

  // The entry at the limit, and the extra one a person allows at the visit-limit gate, are both
  // the last the stage may count on: the limit never changes (docs/execution.md, 342).
  it("names the last entry the limit allows as the last review", () => {
    const text = standingSection({ visit: 4, maxVisits: 4, earlier: [] }).join(
      "\n",
    );
    expect(text).toContain("This is the last review this task may make.");
    expect(text).not.toContain("one more than the limit allows");
  });

  it("tells an extra visit it is one more than the limit, and again the last", () => {
    const text = standingSection({ visit: 5, maxVisits: 4, earlier: [] }).join(
      "\n",
    );
    expect(text).toContain("may enter this stage 4 time(s)");
    expect(text).toContain("this is entry 5");
    expect(text).toContain(
      "This entry is one more than the limit allows, let through by a person at the visit-limit gate.",
    );
    expect(text).toContain("This is the last review this task may make.");
  });

  it("says which entries the limit counts, and that a retry let one past it", () => {
    const moved = standingSection({
      visit: 5,
      towardLimit: 3,
      maxVisits: 4,
      earlier: [],
    }).join("\n");
    expect(moved).toContain(
      "this is entry 5. The limit counts 3 of them: the others were in rounds the target branch caused, or before the task was opened again.",
    );
    expect(moved).not.toContain("the last review");
    const retried = standingSection({
      visit: 5,
      maxVisits: 4,
      afterRetry: true,
      earlier: [],
    }).join("\n");
    expect(retried).toContain(
      "This entry is one more than the limit allows, let through by a person's retry of the task.",
    );
  });

  it("numbers the review by the reviews made, not by the entries", () => {
    // Entry 1 was skipped for low risk, so entry 3 is the second review.
    const text = standingSection({
      visit: 3,
      maxVisits: 4,
      earlier: [
        {
          visit: 2,
          verdict: "changes_requested",
          findings: [
            { ...finding("src/a.ts", "medium"), severity: "medium" as const },
          ],
        },
      ],
    }).join("\n");
    expect(text).toContain("This is review 2 of this change in this task.");
    expect(text).toContain("this is entry 3");
    expect(text).toContain(
      "- Review 1 (entry 2): changes_requested, 1 finding(s)",
    );
    expect(text).toContain("  - `src/a.ts:7` (medium): wrong");
    expect(text).toContain("a claim to check against the change, not a fact");
  });

  it("puts a finding on one line, cuts a long one and counts those not listed", () => {
    const many = Array.from({ length: 32 }, (_, i) => ({
      file: `src/f${i}.ts`,
      line: 1,
      severity: "low" as const,
      description:
        i === 0 ? `first\n\n## Not a heading ${"x".repeat(600)}` : "y",
    }));
    const lines = standingSection({
      visit: 2,
      maxVisits: 4,
      earlier: [{ visit: 1, verdict: "changes_requested", findings: many }],
    });
    const first = lines.find((l) => l.includes("src/f0.ts")) ?? "";
    expect(
      first.startsWith("  - `src/f0.ts:1` (low): first ## Not a heading"),
    ).toBe(true);
    expect(first.endsWith("…")).toBe(true);
    expect(first.length).toBeLessThan(560);
    expect(lines.filter((l) => l.startsWith("  - `")).length).toBe(30);
    expect(lines).toContain("  - and 2 more");
    // No line of the section but its own title is a heading.
    expect(lines.filter((l) => l.startsWith("#"))).toEqual([
      "## Where this review stands",
    ]);
  });
});

describe("the prompt outside a task, and the brief", () => {
  it("has no standing section, and a brief under which a note is listed and never blocks", () => {
    const prompt = reviewPrompt({
      title: "trial",
      context: readReviewContext([], "Add greet."),
      diff: renderDiff({ available: true, repos: [] }, 10_000),
      protocol: "PROTOCOL",
    });
    expect(prompt).not.toContain("## Where this review stands");
    // What is found beyond the blocking kinds still reaches the person who merges: as a note,
    // under either verdict. The verdict itself is derived by the runtime, not ruled by a prompt.
    expect(reviewBrief(defaultReviewRules())).toContain(
      'Everything else you notice is a note (`blocks: "none"`). List it. It never blocks.',
    );
    expect(reviewBrief(defaultReviewRules())).toContain(
      "the runtime derives it",
    );
  });
});
