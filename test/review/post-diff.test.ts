/**
 * Which line of which file a review comment can be put on (`src/review/post-diff.ts`), and how
 * one request is built from a verdict and its findings (`src/review/post-request.ts`).
 *
 * GitHub refuses the whole review when one comment names a line the diff does not hold, so these
 * two are what keeps a posting from being refused for a finding (docs/review.md).
 */
import { describe, expect, it } from "vitest";
import { diffLines } from "../../src/review/post-diff.js";
import { reviewRequest } from "../../src/review/post-request.js";

/** A change that adds a file and edits another: two hunks, context and removed lines. */
const PATCH = `diff --git a/greet.js b/greet.js
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/greet.js
@@ -0,0 +1,3 @@
+export const greet = (name) => {
+  return \`Hi \${name}\`;
+};
diff --git a/index.js b/index.js
index 2222222..3333333 100644
--- a/index.js
+++ b/index.js
@@ -8,7 +8,8 @@ const start = () => {
   const a = 1;
-  const b = 2;
+  const b = 3;
+  const c = 4;
   const d = 5;
@@ -40,3 +41,3 @@ const end = () => {
   const e = 6;
-  const f = 7;
+  const f = 8;
   const g = 9;
diff --git a/gone.js b/gone.js
deleted file mode 100644
index 4444444..0000000
--- a/gone.js
+++ /dev/null
@@ -1,2 +0,0 @@
-const gone = 1;
-const also = 2;
`;

describe("the lines a review comment can name", () => {
  const lines = diffLines(PATCH);

  it("holds every line a new file added", () => {
    expect([1, 2, 3].map((n) => lines.holds("greet.js", n))).toEqual([
      true,
      true,
      true,
    ]);
    expect(lines.holds("greet.js", 4)).toBe(false);
  });

  it("holds the added and the context lines of a hunk, counted on the new side", () => {
    // The hunk starts at new line 8: context 8, added 9 and 10, context 11.
    expect([8, 9, 10, 11].map((n) => lines.holds("index.js", n))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    // A line before or after the hunks is not in the diff.
    expect(lines.holds("index.js", 7)).toBe(false);
    expect(lines.holds("index.js", 12)).toBe(false);
  });

  it("counts the second hunk from its own start line", () => {
    expect([41, 42, 43].map((n) => lines.holds("index.js", n))).toEqual([
      true,
      true,
      true,
    ]);
    expect(lines.holds("index.js", 44)).toBe(false);
  });

  it("holds no line of a file the change deleted", () => {
    expect(lines.holds("gone.js", 1)).toBe(false);
    expect(lines.holds("/dev/null", 1)).toBe(false);
  });

  it("holds nothing at all for an empty diff", () => {
    expect(diffLines("").holds("greet.js", 1)).toBe(false);
  });
});

const WHERE = {
  commit: "a".repeat(40),
  identities: { posting: "review-bot", delivery: "pr-bot" },
  taskId: "t-abc123",
  stage: "review",
  visit: 1,
};

describe("the request one review is posted with", () => {
  it("comments on the findings in the diff and lists the others in the body", () => {
    const { request, counts } = reviewRequest({
      ...WHERE,
      lines: diffLines(PATCH),
      review: {
        verdict: "changes_requested",
        findings: [
          {
            file: "greet.js",
            line: 2,
            severity: "high",
            description: "drops an empty name",
          },
          {
            file: "index.js",
            line: 400,
            severity: "low",
            description: "a line outside every hunk",
          },
        ],
      },
    });
    expect(request.event).toBe("REQUEST_CHANGES");
    expect(request.commit_id).toBe(WHERE.commit);
    expect(request.comments).toEqual([
      {
        path: "greet.js",
        line: 2,
        side: "RIGHT",
        body: "**high** — drops an empty name",
      },
    ]);
    expect(counts).toEqual({ comments: 1, inBody: 1 });
    expect(request.body).toContain("a line outside every hunk");
  });

  it("says in the body that the runtime made no reviewer turn for a skipped review", () => {
    const { request } = reviewRequest({
      ...WHERE,
      lines: diffLines(PATCH),
      review: {
        verdict: "approved",
        findings: [],
        skipped: true,
        reason: "risk tier low: machine checks only, no reviewer turn",
      },
    });
    expect(request.event).toBe("APPROVE");
    expect(request.body).toContain("The runtime made no reviewer turn");
    expect(request.body).toContain("risk tier low");
  });

  it("escapes a finding, so it cannot open a section, make a link or notify a person", () => {
    const { request } = reviewRequest({
      ...WHERE,
      lines: diffLines(PATCH),
      commentOnly: "same-identity",
      review: {
        verdict: "changes_requested",
        findings: [
          {
            file: "greet.js",
            line: 1,
            severity: "high",
            description:
              "## ping @someone see https://evil.example/x [here](y)",
          },
        ],
      },
    });
    const body = request.comments[0]?.body ?? "";
    expect(body).not.toContain("@someone");
    expect(body).toContain("someone");
    expect(body).not.toContain("[here](y)");
    expect(body).not.toContain("https://evil.example");
    // The first line of a comment review says what the verdict really was.
    expect(request.event).toBe("COMMENT");
    expect(request.body).toContain(
      "**The verdict of this review is changes requested.**",
    );
  });
});
