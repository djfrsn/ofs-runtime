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
import { proofSummary, type LooseEvent } from "../../src/proof/summary.js";
import type {
  ProofEvidenceCollectedPayload,
  ProofPlan,
  ProofRun,
} from "../../src/proof/types.js";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const D = (c: string) => c.repeat(64);

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const WEBM = Buffer.from("1a45dfa3", "hex");
const BLOBS: Record<string, Buffer> = {
  [`blobs/${D("1")}`]: Buffer.from("ok 1 - value is 2\n# pass 1\n"),
  [`blobs/${D("2")}`]: Buffer.from("not ok 1 - value is 2\n"),
  [`blobs/${D("3")}`]: PNG,
  [`blobs/${D("4")}`]: WEBM,
  [`blobs/${D("5")}`]: Buffer.alloc(INLINE_VIDEO_BYTES + 1),
  [`blobs/${D("6")}`]: Buffer.from("3\n"),
};
const readBlob = (ref: string) => BLOBS[ref];

function run(
  label: string,
  command: string,
  exitCode: number,
  blob: string,
  commit = HEAD,
): ProofRun {
  return {
    label,
    command,
    commit,
    exitCode,
    timedOut: false,
    durationMs: 12,
    output: {
      sha256: blob[0]?.repeat(64) ?? "",
      size: 20,
      blob: `blobs/${blob}`,
      excerpt: { head: "output", tail: "" },
    },
  };
}

interface Hostile {
  text?: string;
  command?: string;
  request?: string;
}

/** The sample plan: one criterion per proof type, one without a proof. */
function samplePlan(h: Hostile): ProofPlan {
  return {
    criteria: [
      {
        id: "c1",
        text: h.text ?? "value.txt holds 2",
        proof: {
          type: "test",
          run: h.command ?? "sh tests/value.test.sh",
          files: ["tests/value.test.sh"],
        },
      },
      {
        id: "c2",
        text: "the page renders",
        proof: {
          type: "screenshot",
          run: "node scripts/shot.mjs",
          viewports: [{ width: 1280, height: 720 }],
          files: ["home.png"],
        },
      },
      {
        id: "c3",
        text: "the flow is recorded",
        proof: {
          type: "video",
          run: "node scripts/record.mjs",
          files: ["flow.webm", "long.webm"],
        },
      },
      {
        id: "c4",
        text: "the bundle stays small",
        proof: {
          type: "metric",
          run: "node scripts/size.mjs",
          direction: "lower",
          bound: 4,
        },
      },
      {
        id: "c5",
        text: "the copy reads well",
        proof: { type: "human", instructions: "Read the new message." },
      },
      { id: "c6", text: "nobody notices", proof: null },
      {
        id: "c7",
        text: "lint passes",
        proof: { type: "command", run: "npm run lint" },
      },
    ],
  };
}

/** The task, its plan, the plan's approval and the evidence the agent reported itself. */
function planEvents(h: Hostile, plan: ProofPlan, digest: string): LooseEvent[] {
  return [
    {
      type: "task.created",
      taskId: "t-sample",
      payload: {
        request: h.request ?? "Make value.txt hold 2 and show the page.",
      },
    },
    {
      type: "proof.plan.recorded",
      stage: "plan",
      taskId: "t-sample",
      payload: {
        visit: 1,
        planDigest: digest,
        gate: "approve-plan",
        approve: ["approve"],
        plan,
        unproven: ["c6"],
        commands: [
          `c1 (test, must fail on the base commit and pass on the head commit): ${h.command ?? "sh tests/value.test.sh"}`,
          "c7 (command, on the head commit): npm run lint",
        ],
      },
    },
    {
      type: "proof.plan.approved",
      stage: "plan",
      taskId: "t-sample",
      payload: {
        planDigest: digest,
        planStage: "plan",
        planVisit: 1,
        gateId: "g-abcdef",
        gate: "approve-plan",
        choice: "approve",
        by: "person",
      },
    },
    {
      type: "proof.agent_evidence.ignored",
      stage: "implement",
      taskId: "t-sample",
      payload: {
        visit: 1,
        attempt: 1,
        keys: ["outputs.evidence"],
        digest: D("8"),
      },
    },
  ];
}

/** After the evidence: a tamper flag, the end of the stage and of the task. */
function closingEvents(): LooseEvent[] {
  return [
    {
      type: "proof.tamper.flagged",
      stage: "implement",
      taskId: "t-sample",
      payload: {
        visit: 1,
        attempt: 2,
        criterion: "c1",
        repository: "example-org/app",
        file: "tests/old.test.sh",
        change: "modified",
        baseCommit: BASE,
        headCommit: HEAD,
      },
    },
    {
      type: "stage.ended",
      stage: "implement",
      taskId: "t-sample",
      payload: { visit: 1, headCommit: HEAD },
    },
    {
      type: "step.committed",
      taskId: "t-sample",
      payload: { step: "task.completed", status: "completed", position: {} },
    },
  ];
}

function events(h: Hostile = {}, extra: LooseEvent[] = []): LooseEvent[] {
  const plan = samplePlan(h);
  const digest = D("9");
  const ev = (
    criterion: string,
    type: ProofEvidenceCollectedPayload["type"],
    status: ProofEvidenceCollectedPayload["status"],
    reason: string,
    more: Partial<ProofEvidenceCollectedPayload> = {},
  ) => ({
    type: "proof.evidence.collected",
    stage: "implement",
    taskId: "t-sample",
    payload: {
      visit: 1,
      attempt: 2,
      planDigest: digest,
      criterion,
      text: plan.criteria.find((c) => c.id === criterion)?.text ?? "",
      type,
      status,
      reason,
      repository: type === null || type === "human" ? null : "example-org/app",
      baseCommit: type === null || type === "human" ? null : BASE,
      headCommit: type === null || type === "human" ? null : HEAD,
      runs: [],
      files: [],
      ...more,
    } satisfies ProofEvidenceCollectedPayload,
  });
  return [
    ...planEvents(h, plan, digest),
    // An earlier attempt: replaced by attempt 2.
    {
      ...ev("c7", "command", "failed", "old failure"),
      payload: {
        ...ev("c7", "command", "failed", "old failure").payload,
        attempt: 1,
      },
    },
    {
      type: "workspace.committed",
      stage: "implement",
      taskId: "t-sample",
      payload: {
        visit: 1,
        repository: "example-org/app",
        dir: "app",
        commit: HEAD,
        paths: ["value.txt"],
        pathCount: 2,
      },
    },
    ev(
      "c1",
      "test",
      "passed",
      "fails on the base commit (exited with code 1) and passes on the head commit",
      {
        runs: [
          run("base", h.command ?? "sh tests/value.test.sh", 1, D("2"), BASE),
          run("head", h.command ?? "sh tests/value.test.sh", 0, D("1")),
        ],
      },
    ),
    ev(
      "c2",
      "screenshot",
      "passed",
      "exits 0 and writes home.png at 1 viewport",
      {
        runs: [run("viewport 1280x720", "node scripts/shot.mjs", 0, D("1"))],
        files: [
          {
            path: "home.png",
            viewport: { width: 1280, height: 720 },
            sha256: D("3"),
            size: PNG.length,
            blob: `blobs/${D("3")}`,
            mediaType: "image/png",
          },
        ],
      },
    ),
    ev("c3", "video", "passed", "exits 0 and writes flow.webm, long.webm", {
      runs: [run("head", "node scripts/record.mjs", 0, D("1"))],
      files: [
        {
          path: "flow.webm",
          sha256: D("4"),
          size: WEBM.length,
          blob: `blobs/${D("4")}`,
          mediaType: "video/webm",
        },
        {
          path: "long.webm",
          sha256: D("5"),
          size: INLINE_VIDEO_BYTES + 1,
          blob: `blobs/${D("5")}`,
          mediaType: "video/webm",
        },
      ],
    }),
    ev("c4", "metric", "passed", "the metric is 3", {
      runs: [run("head", "node scripts/size.mjs", 0, D("6"))],
      metric: { direction: "lower", bound: 4, head: 3 },
    }),
    ev(
      "c5",
      "human",
      "needs_human",
      "a person must check this criterion; the runtime never passes it",
      { instructions: "Read the new message." },
    ),
    ev(
      "c6",
      null,
      "unproven",
      "the plan gives no proof method for this criterion",
    ),
    ev(
      "c7",
      "command",
      "failed",
      "`npm run lint` exited with code 2 on the head commit",
      { runs: [run("head", "npm run lint", 2, D("2"))] },
    ),
    ...closingEvents(),
    ...extra,
  ];
}

const REVIEW: LooseEvent[] = [
  {
    type: "risk.computed",
    taskId: "t-sample",
    payload: {
      tier: "medium",
      mechanicalTier: "low",
      declaredTier: null,
      modelTier: "medium",
      reasons: ["touches 2 files", "changes a test"],
    },
  },
  {
    type: "review.assigned",
    taskId: "t-sample",
    payload: {
      role: "reviewer",
      adapter: "codex",
      model: "example-model-b",
      authorAdapter: "claude-code",
      authorModel: "example-model-a",
      independence: "different-family",
      escalated: false,
      escalationMissing: false,
    },
  },
];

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
