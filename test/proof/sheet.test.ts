/**
 * The evidence sheet, rendered from plain event objects (stable: fixed SHAs, no times, no paths):
 * a snapshot, escaping of hostile values, self-containment, and the review events of the review
 * policy (read loosely by type).
 */
import { describe, expect, it } from "vitest";
import {
  renderSheet,
  renderTextSummary,
  INLINE_VIDEO_BYTES,
} from "../../src/proof/sheet.js";
import { proofSummary } from "../../src/proof/summary.js";
import {
  BASE,
  D,
  events,
  HEAD,
  PNG,
  readBlob,
  REVIEW,
  WEBM,
} from "./sheet-fixtures.js";

describe("the evidence sheet", () => {
  it("matches the snapshot", () => {
    expect(renderSheet(events({}, REVIEW), { readBlob })).toMatchSnapshot();
  });

  it("summarises the latest collection only", () => {
    const s = proofSummary(events());
    expect(s.criteria.map((c) => [c.id, c.status])).toEqual([
      ["c1", "passed"],
      ["c2", "passed"],
      ["c3", "passed"],
      ["c4", "passed"],
      ["c5", "needs_human"],
      ["c6", "unproven"],
      ["c7", "failed"],
    ]);
    expect(s.allProven).toBe(false);
    expect(s.tamper).toHaveLength(1);
    expect(s.commits).toEqual({
      repositories: [
        { repository: "example-org/app", baseCommit: BASE, headCommit: HEAD },
      ],
      runtime: [
        {
          stage: "implement",
          visit: 1,
          repository: "example-org/app",
          commit: HEAD,
          pathCount: 2,
        },
      ],
      finalHead: HEAD,
    });
    expect(s.notProven).toEqual([
      "c5: needs a human (Read the new message.); the runtime does not prove it.",
      "c6: no proof method; carried as unproven.",
      "c7: the runtime's proof failed: `npm run lint` exited with code 2 on the head commit",
      "c1: the task modified the existing test file tests/old.test.sh; check that the test still tests what it did.",
    ]);
  });

  it("inlines images and small videos, and lists a large video by digest", () => {
    const html = renderSheet(events(), { readBlob });
    expect(html).toContain(
      `<img alt="home.png" src="data:image/png;base64,${PNG.toString("base64")}">`,
    );
    expect(html).toContain(
      `<video controls src="data:video/webm;base64,${WEBM.toString("base64")}"></video>`,
    );
    expect(html).toContain(
      `not inlined: ${INLINE_VIDEO_BYTES + 1} bytes is over the inline cap`,
    );
    expect(html).toContain(D("5"));
  });

  it("survives missing blobs", () => {
    const html = renderSheet(events(), { readBlob: () => undefined });
    expect(html).toContain("the stored file is missing");
  });

  it("is self-contained: no scripts, no external resources", () => {
    const html = renderSheet(events({}, REVIEW), { readBlob });
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<link\b/i);
    for (const m of html.matchAll(/\bsrc="([^"]*)"/g))
      expect(m[1]?.startsWith("data:")).toBe(true);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("prefers-color-scheme: dark");
  });

  it("escapes every value", () => {
    const hostile = '<script>alert("x")</script><img src=x onerror=alert(1)>';
    const html = renderSheet(
      events(
        {
          text: hostile,
          command: `echo '${hostile}'`,
          request: `${hostile} & more`,
        },
        [
          {
            type: "review.assigned",
            payload: {
              role: hostile,
              adapter: hostile,
              model: hostile,
              authorAdapter: "a",
              authorModel: "b",
              independence: hostile,
              escalated: true,
              escalationMissing: false,
            },
          },
        ],
      ),
      {
        readBlob: (ref) =>
          ref === `blobs/${D("1")}` ? Buffer.from(hostile) : readBlob(ref),
      },
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain("&amp; more");
  });
});

describe("the evidence sheet", () => {
  it("shows the review policy events when present, and says when there is no reviewer", () => {
    const withReview = renderSheet(events({}, REVIEW), { readBlob });
    expect(withReview).toContain("Risk tier: <strong>medium</strong>");
    expect(withReview).toContain(
      "Independence: <strong>different-family</strong>",
    );
    expect(withReview).not.toContain("No reviewer recorded.");
    const without = renderSheet(events(), { readBlob });
    expect(without).toContain("No reviewer recorded.");
    const skipped = renderSheet(
      events({}, [
        {
          type: "review.skipped",
          payload: { tier: "low", reason: "low risk" },
        },
      ]),
      { readBlob },
    );
    expect(skipped).toContain("Review skipped (tier low): low risk");
  });

  it("a task without a plan gets a short text summary", () => {
    const text = renderTextSummary([
      {
        type: "task.created",
        taskId: "t-plain",
        payload: { request: "Fix\nthe typo" },
      },
      { type: "check.ran", taskId: "t-plain", payload: { passed: true } },
      {
        type: "step.committed",
        taskId: "t-plain",
        payload: { status: "completed" },
      },
    ]);
    expect(text).toBe(
      "task t-plain: no proof plan, so there is no evidence sheet\n  request: Fix the typo\n  status: completed\n  checks run: 1, passed: 1\n",
    );
  });

  it("the text summary names the risk tier and the reviewer when the task had a review stage", () => {
    const base = [
      {
        type: "task.created",
        taskId: "t-plain",
        payload: { request: "Fix the typo" },
      },
    ];
    const risk = {
      type: "risk.computed",
      taskId: "t-plain",
      payload: {
        tier: "high",
        mechanicalTier: "low",
        declaredTier: "high",
        modelTier: null,
        reasons: [],
      },
    };
    const assigned = {
      type: "review.assigned",
      taskId: "t-plain",
      payload: {
        role: "reviewer",
        adapter: "codex",
        model: "gpt-example",
        authorAdapter: "claude-code",
        authorModel: "opus",
        independence: "different-family",
        escalated: false,
        escalationMissing: true,
      },
    };
    const reviewed = renderTextSummary([...base, risk, assigned]);
    expect(reviewed).toContain(
      "  risk tier: high (mechanical low, declared high, model none)\n",
    );
    expect(reviewed).toContain(
      "  reviewer: codex/gpt-example, different-family from the author on claude-code/opus, no escalation model set\n",
    );
    const html = renderSheet([...events(), risk, assigned]);
    expect(html).toContain(
      "Independence: <strong>different-family</strong>, high risk but no escalation model is set: the standard model reviewed.",
    );
    const skipped = renderTextSummary([
      ...base,
      {
        type: "review.skipped",
        taskId: "t-plain",
        payload: {
          tier: "low",
          reason: "risk tier low: machine checks only, no reviewer turn",
        },
      },
    ]);
    expect(skipped).toContain(
      "  review skipped: risk tier low: machine checks only, no reviewer turn\n",
    );
  });

  it("says when the plan was not approved or later commits were not proven", () => {
    const all = events().filter((e) => e.type !== "proof.plan.approved");
    all.push({
      type: "stage.ended",
      stage: "report",
      taskId: "t-sample",
      payload: { visit: 1, headCommit: "c".repeat(40) },
    });
    const s = proofSummary(all);
    expect(s.plan?.approved).toBe(false);
    expect(s.notProven[0]).toContain("was not approved by a person");
    expect(
      s.notProven.some((n) =>
        n.includes(
          `last commit ${"c".repeat(12)} is later than the commit ${"b".repeat(12)}`,
        ),
      ),
    ).toBe(true);
  });
});
