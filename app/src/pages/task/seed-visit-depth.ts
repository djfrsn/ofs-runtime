/** The made-up visits in depth: what the server answers for one visit of a task. Every name is made up. */
import type {
  TaskVisitResponse,
  VisitEventKind,
} from "../../../../src/ui/server/api/visit-types.ts";
import { asked, EVENTS, type Listed, listed } from "./seed-visit-events.ts";
import { at, MINUTE } from "./seed-visit-time.ts";

export const count = (events: readonly Listed[]) => {
  const counts = {
    turns: 0,
    checks: 0,
    permissions: 0,
    commits: 0,
    gates: 0,
    errors: 0,
    runtime: 0,
    other: 0,
  } satisfies Record<VisitEventKind, number>;
  for (const { kind } of events) counts[kind] += 1;
  return counts;
};

/** The implement visit in depth: a check that failed once, a denial, commits and turns. */
export const DEPTH: TaskVisitResponse = {
  n: 4,
  of: 6,
  stage: "implement",
  visit: 1,
  maxVisits: 4,
  startedAt: at(0),
  endedAt: at(21 * MINUTE + 5),
  worker: "lifecycle-worker",
  adapter: "claude-code",
  model: "opus",
  baseCommit: "9c41d07a55e1",
  headCommit: "b7a1e44c0d2f",
  checks: [
    {
      name: "npm test",
      command: "npm test",
      passed: true,
      runs: [
        {
          attempt: 1,
          at: at(8 * MINUTE + 52),
          passed: false,
          exitCode: 1,
          timedOut: false,
          durationMs: 41_000,
          event: "e-check1",
        },
        {
          attempt: 2,
          at: at(12 * MINUTE + 37),
          passed: true,
          exitCode: 0,
          timedOut: false,
          durationMs: 44_000,
          event: "e-check2",
        },
      ],
    },
    {
      name: "npx eslint .",
      command: "npx eslint .",
      passed: true,
      runs: [
        {
          attempt: 2,
          at: at(12 * MINUTE + 43),
          passed: true,
          exitCode: 0,
          timedOut: false,
          durationMs: 6_000,
          event: "e-check3",
        },
      ],
    },
  ],
  allowed: 12,
  denied: 1,
  permissions: [
    {
      at: at(3 * MINUTE + 20),
      tool: "bash",
      toolKind: "execute",
      command: "npm install @example/push-notifications",
      decision: "denied",
      reason: "no new packages without a person",
      event: "e-denied1",
    },
    {
      at: at(40),
      tool: "bash",
      toolKind: "execute",
      command: "npm test",
      decision: "allowed",
      event: "e-allowed1",
    },
  ],
  commits: [
    {
      at: at(5 * MINUTE + 58),
      repository: "example-org/storefront",
      commit: "5d0b8f1c22aa90",
      paths: ["src/settings/Notifications.tsx", "src/flags.ts"],
      pathCount: 2,
      event: "e-commit1",
    },
    {
      at: at(18 * MINUTE + 21),
      repository: "example-org/storefront",
      commit: "b7a1e44c0d2f17",
      paths: ["src/settings/Notifications.test.tsx"],
      pathCount: 1,
      event: "e-commit2",
    },
  ],
  turns: [
    {
      kind: "stage",
      attempt: 1,
      startedAt: at(4),
      endedAt: at(3 * MINUTE + 31),
      toolCalls: 7,
      inputTokens: 241_000,
      outputTokens: 21_000,
      usd: 0.35,
      durationMs: 207_000,
      stopReason: "end_turn",
      event: "e-turn1",
    },
    {
      kind: "stage",
      attempt: 2,
      startedAt: at(9 * MINUTE + 10),
      endedAt: at(12 * MINUTE + 30),
      toolCalls: 6,
      inputTokens: 171_000,
      outputTokens: 17_000,
      usd: 0.26,
      durationMs: 200_000,
      stopReason: "end_turn",
      event: "e-turn2",
    },
    {
      kind: "edge",
      attempt: 1,
      startedAt: at(20 * MINUTE + 48),
      endedAt: at(21 * MINUTE + 4),
      toolCalls: 0,
      inputTokens: 1_800,
      outputTokens: 140,
      usd: 0.01,
      durationMs: 16_000,
      event: "e-turn3",
    },
  ],
  reviewedBy: {
    n: 6,
    stage: "review",
    adapter: "codex",
    model: "gpt-terra",
    role: "reviewer",
    independence: "different-family",
    tier: "low",
    tierReasons: ["3 files changed, none of them under a path named as risky"],
  },
  counts: count(EVENTS),
  total: EVENTS.length,
};

/** The review visit in depth: a reviewer, no check, nothing committed. */
export const REVIEW_EVENTS = listed("review", 24 * MINUTE + 20, [
  ["stage.started", 0, { visit: 1, baseCommit: "b7a1e44c0d2f17" }],
  [
    "review.assigned",
    1,
    {
      adapter: "codex",
      model: "gpt-terra",
      role: "reviewer",
      independence: "different-family",
    },
  ],
  ["turn.started", 2, { kind: "stage", attempt: 1 }],
  asked(40, "read"),
  asked(95, "read"),
  asked(170, "execute", "git diff --stat"),
  [
    "turn.completed",
    320,
    {
      kind: "stage",
      attempt: 1,
      toolCalls: 3,
      usage: { inputTokens: 58_000, outputTokens: 3_900, costUsd: 0.12 },
      durationMs: 318_000,
      reply: {
        sha256: "cd".repeat(32),
        size: 2_210,
        blob: true,
        preview: "The toggle is behind the flag. One fix: the tablet layout…",
        $text: true,
      },
    },
  ],
  ["output.accepted", 330, { attempt: 1, outputs: { verdict: "approved" } }],
  ["stage.ended", 340, { visit: 1, headCommit: "b7a1e44c0d2f17" }],
]);

export const REVIEW_DEPTH: TaskVisitResponse = {
  n: 6,
  of: 6,
  stage: "review",
  visit: 1,
  maxVisits: 4,
  startedAt: at(24 * MINUTE + 20),
  endedAt: at(30 * MINUTE),
  worker: "lifecycle-worker",
  adapter: "codex",
  model: "gpt-terra",
  checks: [],
  allowed: 3,
  denied: 0,
  permissions: [],
  commits: [],
  turns: [
    {
      kind: "stage",
      attempt: 1,
      startedAt: at(24 * MINUTE + 22),
      endedAt: at(29 * MINUTE + 40),
      toolCalls: 3,
      inputTokens: 58_000,
      outputTokens: 3_900,
      usd: 0.12,
      durationMs: 318_000,
      event:
        REVIEW_EVENTS.find(({ type }) => type === "turn.completed")?.id ?? "",
    },
  ],
  counts: count(REVIEW_EVENTS),
  total: REVIEW_EVENTS.length,
};
