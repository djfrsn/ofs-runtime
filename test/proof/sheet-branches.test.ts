/**
 * The evidence sheet and the text summary on logs the sample does not hold: a plan nobody
 * approved, evidence whose files are missing or too large, runs that timed out or kept no output,
 * metrics and mutation checks with every field, and a review that escalated or was skipped.
 */
import { describe, expect, it } from "vitest";
import { renderSheet, renderTextSummary } from "../../src/proof/sheet.js";
import type { LooseEvent } from "../../src/proof/summary.js";
import type {
  ProofEvidenceCollectedPayload,
  ProofPlan,
  ProofRun,
} from "../../src/proof/types.js";

const HEAD = "b".repeat(40);
const D = (c: string) => c.repeat(64);
const BIG = Buffer.alloc(11 * 1024 * 1024);
const blobs = new Map<string, Buffer>([
  [`blobs/${D("1")}`, Buffer.from("a text file\n")],
  [`blobs/${D("2")}`, BIG],
]);
const readBlob = (ref: string) => blobs.get(ref);

const plan: ProofPlan = {
  criteria: [
    {
      id: "c1",
      text: "the build is fast",
      proof: {
        type: "metric",
        run: "node size.mjs",
        direction: "higher",
        minChange: 1,
      },
    },
    {
      id: "c2",
      text: "the report exists",
      proof: { type: "artifact", path: "report.txt" },
    },
  ],
};

const run = (over: Partial<ProofRun>): ProofRun => ({
  label: "head",
  command: "node size.mjs",
  commit: HEAD,
  exitCode: 0,
  timedOut: false,
  durationMs: 1,
  output: { sha256: D("0"), size: 0 },
  ...over,
});

function evidence(
  criterion: string,
  type: ProofEvidenceCollectedPayload["type"],
  more: Partial<ProofEvidenceCollectedPayload>,
): LooseEvent {
  return {
    type: "proof.evidence.collected",
    payload: {
      visit: 1,
      attempt: 1,
      planDigest: D("9"),
      criterion,
      text: "",
      type,
      status: "failed",
      reason: "see the runs",
      repository: null,
      baseCommit: null,
      headCommit: null,
      runs: [],
      files: [],
      ...more,
    } satisfies ProofEvidenceCollectedPayload,
  };
}

/** A log without `task.created`: a plan recorded, never approved, and evidence anyway. */
const log: LooseEvent[] = [
  {
    type: "proof.plan.recorded",
    stage: "plan",
    payload: {
      visit: 1,
      planDigest: D("9"),
      gate: "approve-plan",
      approve: ["approve"],
      plan,
      unproven: [],
      commands: [],
    },
  },
  {
    type: "proof.agent_evidence.ignored",
    payload: { visit: 2, attempt: 3, keys: ["outputs.passed"], digest: D("8") },
  },
  evidence("c1", "metric", {
    metric: {
      direction: "higher",
      head: null,
      base: null,
      bound: 2,
      minChange: 1,
    },
    mutation: {
      reverted: ["a.ts", "b.ts"],
      killed: ["a.ts"],
      survived: ["b.ts"],
      skipped: 4,
    },
    runs: [
      run({
        timedOut: true,
        exitCode: null,
        output: {
          sha256: D("0"),
          size: 9,
          excerpt: { head: "start", tail: "END-OF-OUTPUT" },
        },
      }),
      run({
        label: "base",
        exitCode: null,
        output: {
          sha256: D("0"),
          size: 5,
          excerpt: { head: "ONLY-HEAD", tail: "" },
        },
      }),
      run({ label: "again", exitCode: 1 }),
    ],
  }),
  evidence("c2", "artifact", {
    files: [
      {
        path: "gone.png",
        sha256: D("3"),
        size: 10,
        blob: `blobs/${D("3")}`,
        mediaType: "image/png",
      },
      {
        path: "huge.png",
        sha256: D("4"),
        size: 99,
        blob: null,
        mediaType: "image/png",
      },
      {
        path: "big.png",
        sha256: D("2"),
        size: BIG.length,
        blob: `blobs/${D("2")}`,
        mediaType: "image/png",
      },
      {
        path: "report.txt",
        sha256: D("1"),
        size: 12,
        blob: `blobs/${D("1")}`,
        mediaType: "text/plain",
      },
    ],
  }),
];

describe("the sheet of a plan nobody approved", () => {
  const html = renderSheet(log, { readBlob });

  it("says the plan was not approved and that nothing was committed", () => {
    expect(html).toContain("<title>Evidence: task</title>");
    expect(html).toContain(", not approved");
    expect(html).toContain(
      "0 of 2 criteria proven by the runtime; the plan was not approved.",
    );
    expect(html).toContain("<p>No evidence was collected on a commit.</p>");
    expect(html).toContain("<p>No runtime commit is recorded in the log.</p>");
    expect(html).not.toContain("last stage ended at");
    expect(html).toContain(
      "<p>None: no test file named in a proof was modified or deleted.</p>",
    );
    expect(html).not.toContain("Commands of the approved plan");
  });

  it("lists evidence the agent reported without a stage", () => {
    expect(html).toContain(
      "<li>visit 2, attempt 3: <code>outputs.passed</code></li>",
    );
  });
});

describe("runs, metrics and mutation checks", () => {
  const html = renderSheet(log, { readBlob });

  it("shows a timed-out run, a run without an exit code, and the output that is left", () => {
    expect(html).toContain('<span class="exit bad">timed out</span>');
    expect(html).toContain('<span class="exit bad">exit none</span>');
    expect(html).toContain("<pre>…END-OF-OUTPUT</pre>");
    expect(html).toContain("<pre>ONLY-HEAD</pre>");
    expect(html).toContain('<div class="meta">no output</div>');
  });

  it("shows every field of the metric and the mutation check", () => {
    expect(html).toContain("<tr><th>head</th><td>none</td></tr>");
    expect(html).toContain("<tr><th>base</th><td>none</td></tr>");
    expect(html).toContain("<tr><th>bound</th><td>2</td></tr>");
    expect(html).toContain("<tr><th>min change</th><td>1</td></tr>");
    expect(html).toContain(
      "mutation check: 1 of 2 reverts made the proof fail, 4 files not tried; survived: b.ts",
    );
  });
});

describe("evidence files", () => {
  const html = renderSheet(log, { readBlob });

  it("says why a file is not shown: missing, over the size cap, or over the inline cap", () => {
    expect(html).toContain("the stored file is missing; its digest is above");
    expect(html).toContain(
      "the file was over the size cap and was not stored; its digest is above",
    );
    expect(html).toContain(
      `not inlined: ${BIG.length} bytes is over the inline cap of`,
    );
  });

  it("names a file that is not an image or a video by its type", () => {
    expect(html).toContain(`text/plain, kept as blobs/${D("1")}`);
  });

  it("without a blob reader, no stored file is shown", () => {
    expect(renderSheet(log)).not.toContain("text/plain, kept as");
  });
});

describe("the text summary of a task without a proof plan", () => {
  it("names what is unknown, the runtime's commits, the checks and the review", () => {
    const text = renderTextSummary([
      {
        type: "workspace.committed",
        payload: {
          visit: 1,
          repository: "a/b",
          dir: "b",
          commit: HEAD,
          paths: ["x"],
          pathCount: 1,
        },
      },
      {
        type: "check.ran",
        stage: "build",
        payload: { name: "unit", passed: true },
      },
      {
        type: "check.ran",
        stage: "build",
        payload: { name: "lint", passed: false },
      },
      {
        type: "risk.computed",
        payload: {
          tier: "high",
          mechanicalTier: "high",
          declaredTier: null,
          modelTier: null,
          reasons: [],
        },
      },
      {
        type: "review.assigned",
        payload: {
          role: "reviewer",
          adapter: "codex",
          model: "m",
          authorAdapter: "claude-code",
          authorModel: "o",
          independence: "different-family",
          escalated: true,
          escalationMissing: true,
        },
      },
    ]);
    expect(text).toBe(
      [
        "task ?: no proof plan, so there is no evidence sheet",
        "  request: ",
        "  status: queued",
        `  runtime commit ${HEAD.slice(0, 12)} in a/b (stage ?, 1 file)`,
        "  checks run: 2, passed: 1",
        "  risk tier: high (mechanical high, declared none, model none)",
        "  reviewer: codex/m, different-family from the author on claude-code/o, escalated, no escalation model set",
        "",
      ].join("\n"),
    );
  });

  it("says when the review was skipped", () => {
    expect(
      renderTextSummary([
        {
          type: "review.skipped",
          payload: { visit: 1, tier: "low", reason: "risk tier low" },
        },
      ]),
    ).toContain("  review skipped: risk tier low\n");
  });
});

describe("the review section of the sheet", () => {
  it("shows an escalated review and one without an escalation model", () => {
    const html = renderSheet([
      ...log,
      {
        type: "risk.computed",
        payload: { tier: "high", reasons: ["rule 1 matched"] },
      },
      {
        type: "review.assigned",
        payload: {
          role: "reviewer",
          adapter: "codex",
          model: "m",
          authorAdapter: "claude-code",
          authorModel: "o",
          independence: "different-family",
          escalated: true,
          escalationMissing: true,
        },
      },
      {
        type: "review.skipped",
        payload: { visit: 2, tier: "low", reason: "low risk" },
      },
    ]);
    expect(html).toContain("(mechanical none, declared none, model none)");
    expect(html).toContain("<li>rule 1 matched</li>");
    expect(html).toContain(
      ", escalated, high risk but no escalation model is set",
    );
    expect(html).toContain("<p>Review skipped (tier low): low risk</p>");
  });
});
