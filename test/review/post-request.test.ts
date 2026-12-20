/**
 * The request of one posted review (docs/review.md), built from a review result alone: what a
 * finding's description looks like where a teammate reads it. The whole step, with `gh`, is in
 * `post-review.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { diffLines } from "../../src/review/post-diff.js";
import { reviewRequest } from "../../src/review/post-request.js";

/** A change that adds three lines to `greet.js` and touches nothing else. */
const PATCH = [
  "diff --git a/greet.js b/greet.js",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/greet.js",
  "@@ -0,0 +1,3 @@",
  "+export function greet(name) {",
  "+  return `Hello, ${name}`;",
  "+}",
  "",
].join("\n");

function requestFor(descriptions: { inDiff: string; outside: string }) {
  return reviewRequest({
    review: {
      verdict: "changes_requested",
      findings: [
        {
          file: "greet.js",
          line: 2,
          severity: "high",
          description: descriptions.inDiff,
        },
        {
          file: "README.md",
          line: 1,
          severity: "low",
          description: descriptions.outside,
        },
      ],
    },
    commit: "c".repeat(40),
    lines: diffLines(PATCH),
    identities: { posting: "review-bot", delivery: "pr-bot" },
    taskId: "t-abc123",
    stage: "review",
    visit: 1,
  }).request;
}

describe("a finding's description in a posted review", () => {
  /**
   * Seen in a real run: a finding of 463 characters was posted as its first 200, cut inside a
   * word and with nothing that said so, because the limit of a key function's reason was used.
   */
  it("is posted whole, on its line and in the body, well past a key function's 200 characters", () => {
    const inDiff = `The loop reads one slot past the end. ${"x".repeat(430)} end of the finding.`;
    const outside = `The README says nothing of it. ${"y".repeat(430)} end of that one.`;
    const request = requestFor({ inDiff, outside });
    expect(request.comments).toEqual([
      {
        path: "greet.js",
        line: 2,
        side: "RIGHT",
        body: `**high** — ${inDiff}`,
      },
    ]);
    expect(request.body).toContain(`**low** \`README.md:1\` — ${outside}`);
  });

  it("says so when it cuts a description that is longer than a review should carry", () => {
    const request = requestFor({
      inDiff: "z".repeat(4001),
      outside: "w".repeat(5000),
    });
    expect(request.comments[0]?.body).toBe(`**high** — ${"z".repeat(4000)}…`);
    expect(request.body).toContain(`— ${"w".repeat(4000)}…`);
    expect(request.body).not.toContain("w".repeat(4001));
  });
});
