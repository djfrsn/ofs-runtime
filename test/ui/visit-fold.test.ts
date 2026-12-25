/** The pure folds of the visit routes (`src/ui/server/api/visit-fold.ts`). */
import { describe, expect, it } from "vitest";
import type { VisitEvent } from "../../src/numbers/index.js";
import {
  emptyVisitDetail,
  emptyVisitIndex,
  endOfVisit,
  foldVisitDetail,
  foldVisitIndex,
  kindOf,
  reviewedBy,
  visitAt,
  type VisitSpan,
} from "../../src/ui/server/api/visit-fold.js";

const at = (minute: number) =>
  `2026-12-01T10:${String(minute).padStart(2, "0")}:00.000Z`;

const event = (
  minute: number,
  type: string,
  stage: string,
  payload: VisitEvent["payload"],
): VisitEvent => ({
  type,
  time: at(minute),
  stage,
  id: `e-${minute}`,
  payload,
});

/** The visits of `events`, each at the sequence number of its place, counted from 1. */
function spansOf(events: readonly VisitEvent[]): VisitSpan[] {
  const index = emptyVisitIndex();
  for (const [place, one] of events.entries())
    foldVisitIndex(index, one, place + 1);
  return index.spans;
}

function detailOf(events: readonly VisitEvent[]) {
  const detail = emptyVisitDetail();
  for (const one of events) foldVisitDetail(detail, one.type, one);
  return detail;
}

describe("the kind of an event", () => {
  it("is read from its type; a type nobody knows is other", () => {
    const kinds = Object.fromEntries(
      [
        "turn.started",
        "session.configured",
        "check.ran",
        "command.retry_scheduled",
        "permission.decided",
        "workspace.committed",
        "gate.opened",
        "error",
        "task.failed",
        "deliver.failed",
        "output.rejected",
        "visit.limit",
        "step.committed",
        "runner.started",
        "work.stopped",
        "visit.counted",
        "workspace.prepared",
        "workspace.lock_removed",
        "scope.entered",
        "stage.started",
        "review.post_failed",
        "deploy.announced",
        "constructor",
      ].map((type) => [type, kindOf(type)]),
    );
    expect(kinds).toEqual({
      "turn.started": "turns",
      "session.configured": "runtime",
      "check.ran": "checks",
      "command.retry_scheduled": "checks",
      "permission.decided": "permissions",
      "workspace.committed": "commits",
      "gate.opened": "gates",
      error: "errors",
      "task.failed": "errors",
      "deliver.failed": "errors",
      "output.rejected": "errors",
      "visit.limit": "errors",
      "step.committed": "runtime",
      "runner.started": "runtime",
      "work.stopped": "runtime",
      "visit.counted": "runtime",
      "workspace.prepared": "runtime",
      "workspace.lock_removed": "runtime",
      "scope.entered": "runtime",
      "stage.started": "other",
      "review.post_failed": "other",
      "deploy.announced": "other",
      constructor: "other",
    });
  });
});

describe("the visits of a task", () => {
  const log = [
    event(0, "task.created", "", {}),
    event(1, "visit.counted", "build", { visit: 1, maxVisits: 2 }),
    event(2, "stage.started", "build", { visit: 1, headCommit: "c0" }),
    event(3, "visit.counted", "implement", { visit: 1, maxVisits: 5 }),
    {
      ...event(4, "stage.started", "implement", { visit: 1, headCommit: "c0" }),
      worker: "builder",
    },
    event(5, "stage.ended", "implement", { visit: 1, headCommit: "c1" }),
    event(6, "stage.ended", "build", { visit: 1, headCommit: "c1" }),
    event(7, "visit.counted", "build", { visit: 2, maxVisits: 2 }),
    event(8, "stage.started", "build", { visit: 2, headCommit: "c1" }),
    event(9, "visit.counted", "implement", { visit: 1, maxVisits: 5 }),
    event(10, "stage.started", "implement", { visit: 1, headCommit: "c1" }),
    { type: "stage.started", time: at(11), payload: { visit: 1 } },
  ];

  it("numbers them in log order, also where a scope is entered again and its stage counts from 1", () => {
    const spans = spansOf(log);
    expect(spans).toEqual([
      {
        n: 1,
        stage: "build",
        visit: 1,
        seq: 3,
        startedAt: at(2),
        baseCommit: "c0",
        maxVisits: 2,
        // The scope ended after the stage inside it: its end lies outside its own range.
        endedAt: at(6),
        headCommit: "c1",
      },
      {
        n: 2,
        stage: "implement",
        visit: 1,
        seq: 5,
        startedAt: at(4),
        worker: "builder",
        baseCommit: "c0",
        maxVisits: 5,
        endedAt: at(5),
        headCommit: "c1",
      },
      {
        n: 3,
        stage: "build",
        visit: 2,
        seq: 9,
        startedAt: at(8),
        baseCommit: "c1",
        maxVisits: 2,
      },
      {
        n: 4,
        stage: "implement",
        visit: 1,
        seq: 11,
        startedAt: at(10),
        baseCommit: "c1",
        maxVisits: 5,
      },
    ]);
    expect([1, 2, 3, 4].map((n) => endOfVisit(spans, n))).toEqual([
      5,
      9,
      11,
      undefined,
    ]);
    expect(
      [1, 2, 3, 4, 5, 8, 9, 10, 11, 400].map((s) => visitAt(spans, s)),
    ).toEqual([null, null, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

describe("a turn its agent refused for a usage limit", () => {
  it("ended then, and the turn asked after the wait is another one", () => {
    const { turns } = detailOf([
      event(1, "turn.started", "implement", { kind: "stage", attempt: 1 }),
      event(2, "turn.limited", "implement", { kind: "stage", refused: true }),
      // A turn that was not asked never started.
      event(3, "turn.limited", "implement", { kind: "stage", refused: false }),
      event(40, "turn.started", "implement", { kind: "stage", attempt: 1 }),
    ]);
    const turn = { kind: "stage", attempt: 1 };
    expect(turns).toEqual([
      { ...turn, startedAt: at(1), endedAt: at(2), stopReason: "usage limit" },
      { ...turn, startedAt: at(40) },
    ]);
  });
});

/** The events of one visit: a check that fails and then passes, permissions, a commit, three turns. */
const visitEvents: VisitEvent[] = [
  { ...event(0, "stage.started", "implement", { visit: 1 }), worker: "w" },
  event(1, "turn.started", "implement", { kind: "stage", attempt: 1 }),
  event(2, "permission.decided", "implement", {
    tool: "Bash",
    toolKind: "execute",
    command: "npm test",
    decision: "allowed",
    decidedAt: at(1),
  }),
  event(2, "permission.decided", "implement", {
    tool: "Bash",
    decision: "allowed",
  }),
  event(2, "permission.decided", "implement", {
    tool: "Write",
    toolKind: "edit",
    decision: "denied",
    reason: "outside the workspace",
  }),
  // A refusal from before the reason was recorded.
  event(2, "permission.decided", "implement", {
    tool: "WebFetch",
    toolKind: "fetch",
    decision: "denied",
  }),
  event(2, "permission.decided", "implement", { decision: "asked" }),
  {
    ...event(3, "turn.completed", "implement", {
      kind: "stage",
      attempt: 1,
      toolCalls: 3,
      usage: { costUsd: 0.25, inputTokens: 1000, outputTokens: 200 },
      durationMs: 90_000,
      stopReason: "end_turn",
    }),
    worker: "builder",
    adapter: "claude-code",
    model: "sonnet",
  },
  event(4, "check.ran", "implement", {
    visit: 1,
    attempt: 1,
    name: "test",
    command: "npm test",
    passed: false,
    exitCode: 1,
    timedOut: false,
    durationMs: 4000,
  }),
  event(4, "output.rejected", "implement", { reason: "check test failed" }),
  event(5, "turn.started", "implement", { kind: "stage", attempt: 2 }),
  event(6, "turn.completed", "implement", {
    kind: "stage",
    attempt: 2,
    toolCalls: 1,
    usage: { estimatedCostUsd: 0.1, inputTokens: Number.NaN },
  }),
  event(7, "check.ran", "implement", {
    visit: 1,
    attempt: 2,
    name: "test",
    command: "npm test",
    passed: true,
    exitCode: 0,
    timedOut: false,
  }),
  event(8, "workspace.committed", "implement", {
    visit: 1,
    repository: "acme/shop",
    dir: "repo",
    commit: "c1",
    paths: ["src/a.ts", "src/b.ts"],
    pathCount: 2,
  }),
  event(9, "stage.ended", "implement", { visit: 1 }),
  event(10, "turn.completed", "implement", { kind: "edge", attempt: 1 }),
  event(11, "deploy.announced", "implement", { n: 1 }),
  event(12, "step.committed", "implement", {}),
];

describe("one visit in depth", () => {
  it("holds no turn that wrote the task's title beside it", () => {
    const title = { kind: "title", attempt: 1 };
    const events = [event(1, "turn.completed", "build", title)];
    expect(detailOf(events).turns).toEqual([]);
  });

  it("gives its checks run by run, its permissions, the runtime's commits and its turns", () => {
    expect(detailOf(visitEvents)).toEqual({
      worker: "builder",
      adapter: "claude-code",
      model: "sonnet",
      checks: [
        {
          name: "test",
          command: "npm test",
          passed: true,
          runs: [
            {
              attempt: 1,
              at: at(4),
              passed: false,
              exitCode: 1,
              timedOut: false,
              durationMs: 4000,
              event: "e-4",
            },
            {
              attempt: 2,
              at: at(7),
              passed: true,
              exitCode: 0,
              timedOut: false,
              event: "e-7",
            },
          ],
        },
      ],
      allowed: 2,
      denied: 2,
      permissions: [
        {
          at: at(1),
          tool: "Bash",
          toolKind: "execute",
          command: "npm test",
          decision: "allowed",
          event: "e-2",
        },
        {
          at: at(2),
          tool: "Write",
          toolKind: "edit",
          decision: "denied",
          reason: "outside the workspace",
          event: "e-2",
        },
        {
          at: at(2),
          tool: "WebFetch",
          toolKind: "fetch",
          decision: "denied",
          event: "e-2",
        },
      ],
      commits: [
        {
          at: at(8),
          repository: "acme/shop",
          commit: "c1",
          paths: ["src/a.ts", "src/b.ts"],
          pathCount: 2,
          event: "e-8",
        },
      ],
      turns: [
        {
          kind: "stage",
          attempt: 1,
          startedAt: at(1),
          endedAt: at(3),
          toolCalls: 3,
          inputTokens: 1000,
          outputTokens: 200,
          usd: 0.25,
          durationMs: 90_000,
          stopReason: "end_turn",
          event: "e-3",
        },
        {
          kind: "stage",
          attempt: 2,
          startedAt: at(5),
          endedAt: at(6),
          toolCalls: 1,
          usd: 0.1,
          event: "e-6",
        },
        { kind: "edge", attempt: 1, endedAt: at(10), event: "e-10" },
      ],
      counts: {
        turns: 5,
        checks: 2,
        permissions: 5,
        commits: 1,
        gates: 0,
        errors: 1,
        runtime: 1,
        other: 3,
      },
      total: 18,
    });
  });

  it("counts an event whose body could not be read, and one of a type it does not know", () => {
    const detail = emptyVisitDetail();
    foldVisitDetail(detail, "check.ran", undefined);
    foldVisitDetail(detail, "toString", undefined);
    expect(detail.total).toBe(2);
    expect(detail.counts).toMatchObject({ checks: 1, other: 1 });
    expect(detail.checks).toEqual([]);
  });
});

describe("the review that looked at a visit", () => {
  it("is the next visit of a review stage, with its reviewer and why its tier is what it is", () => {
    const log = [
      event(0, "stage.started", "implement", { visit: 1 }),
      event(1, "stage.started", "review", { visit: 1 }),
      event(2, "risk.computed", "review", { tier: "low", reasons: ["docs"] }),
      event(3, "review.skipped", "review", { reason: "only documents" }),
      event(4, "stage.started", "implement", { visit: 2 }),
      event(5, "stage.started", "review", { visit: 2 }),
      event(6, "risk.computed", "review", {
        tier: "high",
        reasons: ["src/exec matches a high-risk path", "200 lines changed"],
      }),
      event(7, "review.assigned", "review", {
        role: "reviewer",
        adapter: "codex",
        model: "gpt-terra",
        independence: "different-family",
      }),
      event(8, "stage.started", "deliver", { visit: 1 }),
    ];
    const spans = spansOf(log);
    const reviews = log
      .map((one, place) => ({ event: one, seq: place + 1 }))
      .filter(({ event: one }) => !one.type.startsWith("stage."));
    expect(reviewedBy(spans, 1, reviews)).toEqual({
      n: 2,
      stage: "review",
      tier: "low",
      tierReasons: ["docs"],
      skipped: "only documents",
    });
    expect(reviewedBy(spans, 3, reviews)).toEqual({
      n: 4,
      stage: "review",
      tier: "high",
      tierReasons: ["src/exec matches a high-risk path", "200 lines changed"],
      adapter: "codex",
      model: "gpt-terra",
      role: "reviewer",
      independence: "different-family",
    });
    // No review came after the last review, or after the delivery.
    expect(reviewedBy(spans, 4, reviews)).toBeUndefined();
    expect(reviewedBy(spans, 5, reviews)).toBeUndefined();
  });
});
