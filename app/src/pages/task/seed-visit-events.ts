/** The made-up events of a visit, as the server lists them. Every name is made up. */
import type { VisitEventKind } from "../../../../src/ui/server/api/visit-types.ts";
import { at, MINUTE } from "./seed-visit-time.ts";

export interface Listed {
  id: string;
  seq: number;
  type: string;
  time: string;
  stage: string;
  worker: string;
  adapter: string;
  model: string;
  kind: VisitEventKind;
  payload: object;
}

const KINDS: readonly (readonly [RegExp, VisitEventKind])[] = [
  [/^(error|visit\.limit)$|\.(failed|rejected)$/, "errors"],
  [/^(check\.ran|command\.)/, "checks"],
  [/^permission\./, "permissions"],
  [/^workspace\.committed$/, "commits"],
  [
    /^(step\.committed|work\.stopped|visit\.counted|workspace\.prepared|runner\.|scope\.)/,
    "runtime",
  ],
  [/^(turn|session)\./, "turns"],
  [/^gate\./, "gates"],
];

/** The kind the server would give a type: written out here for the made-up answers only. */
const kindOf = (type: string): VisitEventKind =>
  KINDS.find(([types]) => types.test(type))?.[1] ?? "other";

type Made = readonly [
  type: string,
  after: number,
  payload: object,
  id?: string,
];

/** Events of one stage: each that many seconds after `from`, in the order given. */
export function listed(
  stage: string,
  from: number,
  events: readonly Made[],
  firstSeq = 1,
): Listed[] {
  return events.map(([type, after, payload, id], n) => ({
    id: id ?? `e-${stage}-${firstSeq + n}`,
    seq: firstSeq + n,
    type,
    time: at(from + after),
    stage,
    worker: "lifecycle-worker",
    adapter: "claude-code",
    model: "opus",
    kind: kindOf(type),
    payload,
  }));
}

const ref = (size: number, preview: string) => ({
  sha256: "ab".repeat(32),
  size,
  blob: true,
  preview,
  $text: true,
});

/** The implement visit: a denial, a check that failed once, commits, an event of a kind nobody knows. */
export const EVENTS: Listed[] = listed("implement", 0, [
  ["visit.counted", 0, { visit: 1, maxVisits: 4 }],
  ["stage.started", 0, { visit: 1, baseCommit: "9c41d07a55e1" }],
  ["step.committed", 1, { step: "stage", status: "running" }, "e-step1"],
  ["session.started", 2, { sessionKey: "t-depth1:lifecycle-worker" }],
  ["turn.started", 4, { kind: "stage", attempt: 1 }],
  [
    "permission.decided",
    40,
    {
      tool: "bash",
      toolKind: "execute",
      command: "npm test",
      decision: "allowed",
    },
    "e-allowed1",
  ],
  [
    "permission.decided",
    95,
    { tool: "read", toolKind: "read", decision: "allowed" },
  ],
  [
    "permission.decided",
    130,
    { tool: "edit", toolKind: "edit", decision: "allowed" },
  ],
  [
    "permission.decided",
    150,
    { tool: "edit", toolKind: "edit", decision: "allowed" },
  ],
  [
    "permission.decided",
    170,
    { tool: "read", toolKind: "read", decision: "allowed" },
  ],
  [
    "permission.decided",
    185,
    { tool: "edit", toolKind: "edit", decision: "allowed" },
  ],
  [
    "permission.decided",
    3 * MINUTE + 20,
    {
      tool: "bash",
      toolKind: "execute",
      command: "npm install @example/push-notifications",
      decision: "denied",
      reason: "no new packages without a person",
      rule: "policy:14",
    },
    "e-denied1",
  ],
  [
    "turn.completed",
    3 * MINUTE + 31,
    {
      kind: "stage",
      attempt: 1,
      toolCalls: 27,
      usage: { inputTokens: 241_000, outputTokens: 21_000, costUsd: 0.35 },
      durationMs: 207_000,
      prompt: ref(12_288, "Implement the spec in docs/specs/push-opt-in.md."),
      reply: ref(
        3_072,
        "Push permission already goes through the notifications service, so no new package is needed. Added a toggle to Settings › Notifications behind flags.pushOptIn, off by default…",
      ),
    },
    "e-turn1",
  ],
  [
    "workspace.committed",
    5 * MINUTE + 58,
    {
      repository: "example-org/storefront",
      commit: "5d0b8f1c22aa90",
      paths: ["src/settings/Notifications.tsx", "src/flags.ts"],
      pathCount: 2,
    },
    "e-commit1",
  ],
  [
    "check.ran",
    8 * MINUTE + 52,
    {
      name: "npm test",
      command: "npm test",
      passed: false,
      exitCode: 1,
      timedOut: false,
      durationMs: 41_000,
      attempt: 1,
      output: ref(4_096, "1 failing"),
    },
    "e-check1",
  ],
  [
    "output.rejected",
    8 * MINUTE + 53,
    { attempt: 1, reason: "the check npm test failed" },
  ],
  ["turn.started", 9 * MINUTE + 10, { kind: "stage", attempt: 2 }],
  [
    "turn.completed",
    12 * MINUTE + 30,
    {
      kind: "stage",
      attempt: 2,
      toolCalls: 6,
      usage: { inputTokens: 171_000, outputTokens: 17_000, costUsd: 0.26 },
      durationMs: 200_000,
      prompt: ref(2_048, "The check npm test failed. Fix it."),
      reply: ref(1_024, "Fixed the flag check in Notifications.tsx."),
    },
    "e-turn2",
  ],
  [
    "check.ran",
    12 * MINUTE + 37,
    {
      name: "npm test",
      command: "npm test",
      passed: true,
      exitCode: 0,
      timedOut: false,
      durationMs: 44_000,
      attempt: 2,
      output: ref(2_048, "38 passing"),
    },
    "e-check2",
  ],
  [
    "check.ran",
    12 * MINUTE + 43,
    {
      name: "npx eslint .",
      command: "npx eslint .",
      passed: true,
      exitCode: 0,
      timedOut: false,
      durationMs: 6_000,
      attempt: 2,
      output: ref(120, ""),
    },
    "e-check3",
  ],
  [
    "workspace.committed",
    18 * MINUTE + 21,
    {
      repository: "example-org/storefront",
      commit: "b7a1e44c0d2f17",
      paths: ["src/settings/Notifications.test.tsx"],
      pathCount: 1,
    },
    "e-commit2",
  ],
  [
    "output.accepted",
    20 * MINUTE + 48,
    { attempt: 2, outputs: { summary: "…", filesChanged: 3 } },
  ],
  [
    "x-review-bot.sampled",
    20 * MINUTE + 52,
    { sample: 0.2, picked: true, reviewer: "style-guide" },
    "e-unknown1",
  ],
  [
    "turn.completed",
    21 * MINUTE + 4,
    {
      kind: "edge",
      attempt: 1,
      toolCalls: 0,
      usage: { inputTokens: 1_800, outputTokens: 140, costUsd: 0.01 },
      durationMs: 16_000,
    },
    "e-turn3",
  ],
  [
    "edge.chosen",
    21 * MINUTE + 5,
    {
      from: "implement",
      to: "security-check",
      how: "model",
      reason: "checks passed",
      options: [{ to: "security-check" }],
      kickback: false,
    },
  ],
  ["stage.ended", 21 * MINUTE + 5, { visit: 1, headCommit: "b7a1e44c0d2f17" }],
]);

/** Several hundred events of one visit: turns, requests and checks, over and over. */
const LONG_FIRST: Made = [
  "stage.started",
  0,
  { visit: 1, baseCommit: "9c41d07a55e1" },
];
const LONG_LAST: Made = ["stage.ended", 21 * MINUTE + 5, { visit: 1 }];

export const LONG_EVENTS: Listed[] = listed("implement", 0, [
  LONG_FIRST,
  ...Array.from({ length: 86 }, (_, n): Made[] => [
    [
      "permission.decided",
      n * 14 + 3,
      { tool: "read", toolKind: "read", decision: "allowed" },
    ],
    [
      "permission.decided",
      n * 14 + 6,
      {
        tool: "bash",
        toolKind: "execute",
        command: `npm test -- part-${n + 1}`,
        decision: "allowed",
      },
    ],
    [
      "check.ran",
      n * 14 + 12,
      {
        name: "npm test",
        command: `npm test -- part-${n + 1}`,
        passed: n % 9 !== 4,
        exitCode: n % 9 === 4 ? 1 : 0,
        timedOut: false,
        durationMs: 5_000,
        attempt: n + 1,
      },
    ],
  ]).flat(),
  LONG_LAST,
]);
