/**
 * A made-up visit with a long activity, as the design draws one: three turns of many tool calls,
 * checks that failed, commits. Once while its third turn is under way, and once ended. Every name
 * is made up.
 */
import type { VisitAttemptView } from "../../../../src/ui/server/api-types.ts";
import type { TaskVisitResponse } from "../../../../src/ui/server/api/visit-types.ts";
import type { MadeCall } from "./seed-activity.ts";
import { count, DEPTH } from "./seed-visit-depth.ts";
import { type Listed, listed, type Made, ref } from "./seed-visit-events.ts";
import { at, MINUTE } from "./seed-visit-time.ts";

const REPOSITORY = "example-org/storefront";

/** When each turn began and how long the two that ended took, in seconds from the visit's start. */
const TURN_1 = 3;
const TURN_2 = 8 * MINUTE + 13;
const TURN_3 = 12 * MINUTE + 47;
const TOOK_1 = 7 * MINUTE + 26;
const TOOK_2 = 3 * MINUTE + 38;
const TOOK_3 = 13 * MINUTE + 41;

const turnEnd = (
  after: number,
  attempt: number,
  toolCalls: number,
  took: number,
  reply: string,
): Made => [
  "turn.completed",
  after,
  {
    kind: "stage",
    attempt,
    toolCalls,
    usage: { inputTokens: 141_000, outputTokens: 12_000, costUsd: 0.2 },
    durationMs: took * 1000,
    prompt: ref(2_048, "Implement the spec in docs/specs/push-opt-in.md."),
    reply: ref(1_024, reply),
  },
  `e-board-turn${attempt}`,
];

/** How long each check took: the tests, which failed sooner than they passed, and the lint. */
const tookOf = (name: string, passed: boolean) =>
  name === "npm test" ? (passed ? 44 : 41) : 6;

const check = (
  after: number,
  name: string,
  passed: boolean,
  id: string,
  attempt = 1,
): Made => [
  "check.ran",
  after,
  {
    name,
    command: name,
    passed,
    exitCode: passed ? 0 : 1,
    timedOut: false,
    durationMs: tookOf(name, passed) * 1000,
    attempt,
    output: ref(4_096, passed ? "38 passing" : "1 failing"),
  },
  id,
];

const commit = (
  after: number,
  hash: string,
  pathCount: number,
  id: string,
): Made => [
  "workspace.committed",
  after,
  {
    repository: REPOSITORY,
    commit: hash,
    paths: ["src/settings/Notifications.tsx", "src/flags.ts"],
    pathCount,
  },
  id,
];

/** Up to the third turn, which is under way. */
const BEGUN: readonly Made[] = [
  [
    "stage.started",
    0,
    { visit: 1, baseCommit: "9c41d07a55e1" },
    "e-board-start",
  ],
  ["turn.started", TURN_1, { kind: "stage", attempt: 1 }],
  turnEnd(TURN_1 + TOOK_1, 1, 38, TOOK_1, "Added the toggle behind the flag."),
  commit(TURN_1 + TOOK_1 + 1, "5d0b8f1c22aa90", 3, "e-board-commit1"),
  check(TURN_2 - 2, "npm test", false, "e-board-check1"),
  ["turn.started", TURN_2, { kind: "stage", attempt: 2 }],
  turnEnd(TURN_2 + TOOK_2, 2, 21, TOOK_2, "Kept the flag off by default."),
  commit(TURN_2 + TOOK_2 + 1, "b7a1e44c0d2f17", 2, "e-board-commit2"),
  check(TURN_3 - 11, "npm test", true, "e-board-check2", 2),
  check(TURN_3 - 5, "npx eslint .", false, "e-board-check3", 2),
  ["turn.started", TURN_3, { kind: "stage", attempt: 3 }],
];

const ENDED = TURN_3 + TOOK_3;

export const BOARD_RUNNING: Listed[] = listed("implement", 0, BEGUN);

export const BOARD_DONE: Listed[] = listed("implement", 0, [
  ...BEGUN,
  turnEnd(ENDED, 3, 58, TOOK_3, "Fixed the lint errors and added tests."),
  commit(ENDED + 1, "e02c9d7a41b6c3", 4, "e-board-commit3"),
  check(ENDED + 46, "npm test", true, "e-board-check4", 3),
  check(ENDED + 53, "npx eslint .", true, "e-board-check5", 3),
  [
    "edge.chosen",
    ENDED + 61,
    {
      from: "implement",
      to: "security-check",
      how: "model",
      reason: "checks passed",
      options: [{ to: "security-check" }],
      kickback: false,
    },
  ],
  ["stage.ended", ENDED + 61, { visit: 1, headCommit: "e02c9d7a41b6c3" }],
]);

const FILES = [
  "src/settings/Notifications.tsx",
  "src/flags.ts",
  "src/settings/usePushOptIn.ts",
  "test/settings/notifications.test.tsx",
];
const COMMANDS = [
  "npx vitest test/settings/notifications.test.tsx",
  "git diff --stat",
  "npx eslint src/settings",
];
const DENIED = "npm install @example/push-notifications";
const REASON = "no new packages without a person";

/** A command of two lines, longer than any row. */
export const LONG_CALL =
  'npx vitest test/settings --reporter=dot 2>&1 | grep -aE "Tests|Error:|expected" | cut -c1-600 | head -50\nls -l test-output/settings.html';

const file = (place: number) => FILES[place % FILES.length] ?? "src/flags.ts";

/** What a turn does over and over: looks at two files, changes one, tries it. */
function step(place: number, from: number): MadeCall {
  const began = at(from);
  const kind = (["read", "read", "edit", "execute"] as const)[place % 4];
  if (kind === "execute")
    return {
      kind,
      title: COMMANDS[(place >> 2) % COMMANDS.length] ?? "npm test",
      decision: "allowed",
      status: "completed",
      at: began,
      endedAt: at(from + 7),
    };
  return {
    kind: kind ?? "read",
    title:
      kind === "edit" ? `Edit ${file(place)}` : `Read ${file(place)} (1 - 120)`,
    decision: "allowed",
    status: "completed",
    at: began,
    endedAt: at(from + 1),
  };
}

/** That many calls of a turn, a few seconds apart; the ones at `denied` (from 1) were refused. */
function calls(
  turn: number,
  many: number,
  from: number,
  every: number,
  denied: readonly number[] = [],
): MadeCall[] {
  return Array.from({ length: many }, (_, place): MadeCall => {
    const began = from + 4 + place * every;
    const event = `e-call-${turn}-${place + 1}`;
    if (denied.includes(place + 1))
      return {
        kind: "execute",
        title: DENIED,
        decision: "denied",
        reason: REASON,
        status: "failed",
        at: at(began),
        event,
      };
    return { ...step(place, began), event };
  });
}

/** The newest calls of the turn that is under way; the last has not ended. */
const NEWEST: readonly MadeCall[] = [
  {
    kind: "read",
    title: "Read src/settings/Notifications.tsx",
    at: at(TURN_3 + 453),
    endedAt: at(TURN_3 + 454),
  },
  {
    kind: "edit",
    title: "Edit src/settings/Notifications.tsx",
    decision: "allowed",
    at: at(TURN_3 + 462),
    endedAt: at(TURN_3 + 463),
  },
  {
    kind: "execute",
    title: LONG_CALL.split("\n")[0] ?? "",
    command: LONG_CALL,
    decision: "allowed",
    at: at(TURN_3 + 480),
    endedAt: at(TURN_3 + 498),
  },
  {
    kind: "edit",
    title: "Edit src/settings/usePushOptIn.ts",
    decision: "allowed",
    at: at(TURN_3 + 501),
    endedAt: at(TURN_3 + 502),
  },
  {
    kind: "execute",
    title: "npx eslint src/settings",
    decision: "allowed",
    at: at(TURN_3 + 508),
    endedAt: at(TURN_3 + 517),
  },
  {
    kind: "execute",
    title: "npm test",
    decision: "allowed",
    at: at(TURN_3 + 521),
  },
];

const plain = ({ event: _event, ...call }: MadeCall): MadeCall => call;

/** The calls of each turn while the third is under way: 38, 21, and 47 so far. */
export const callsWhileRunning = (n: number): MadeCall[] | undefined =>
  [
    calls(1, 38, TURN_1, 11),
    calls(2, 21, TURN_2, 10),
    [...calls(3, 41, TURN_3, 10).map(plain), ...NEWEST],
  ][n - 1];

/** The calls once it has ended: 38, 21 of which three were refused, and 58. */
export const callsWhenDone = (n: number): MadeCall[] | undefined =>
  [
    calls(1, 38, TURN_1, 11),
    calls(2, 21, TURN_2, 10, [5, 9, 14]),
    calls(3, 58, TURN_3, 14),
  ][n - 1];

const run = (
  after: number,
  passed: boolean,
  seconds: number,
  id: string,
  attempt = 1,
) => ({
  attempt,
  at: at(after),
  passed,
  exitCode: passed ? 0 : 1,
  timedOut: false,
  durationMs: seconds * 1000,
  event: id,
});

const TURNS: TaskVisitResponse["turns"] = [
  {
    kind: "stage",
    attempt: 1,
    startedAt: at(TURN_1),
    endedAt: at(TURN_1 + TOOK_1),
    toolCalls: 38,
    inputTokens: 141_000,
    outputTokens: 12_000,
    usd: 0.2,
    durationMs: TOOK_1 * 1000,
    event: "e-board-turn1",
  },
  {
    kind: "stage",
    attempt: 2,
    startedAt: at(TURN_2),
    endedAt: at(TURN_2 + TOOK_2),
    toolCalls: 21,
    inputTokens: 141_000,
    outputTokens: 12_000,
    usd: 0.2,
    durationMs: TOOK_2 * 1000,
    event: "e-board-turn2",
  },
];

const COMMITS: TaskVisitResponse["commits"] = [
  {
    at: at(TURN_1 + TOOK_1 + 1),
    repository: REPOSITORY,
    commit: "5d0b8f1c22aa90",
    paths: ["src/settings/Notifications.tsx", "src/flags.ts"],
    pathCount: 3,
    event: "e-board-commit1",
  },
  {
    at: at(TURN_2 + TOOK_2 + 1),
    repository: REPOSITORY,
    commit: "b7a1e44c0d2f17",
    paths: ["src/settings/Notifications.tsx", "src/flags.ts"],
    pathCount: 2,
    event: "e-board-commit2",
  },
];

const {
  endedAt: _ended,
  headCommit: _head,
  reviewedBy: _reviewed,
  ...BEGUN_DEPTH
} = DEPTH;

/** What the card says of the visit while its third turn is under way. */
export const BOARD_RUNNING_DEPTH: TaskVisitResponse = {
  ...BEGUN_DEPTH,
  checks: [
    {
      name: "npm test",
      command: "npm test",
      passed: true,
      runs: [
        run(TURN_2 - 2, false, 41, "e-board-check1"),
        run(TURN_3 - 11, true, 44, "e-board-check2", 2),
      ],
    },
    {
      name: "npx eslint .",
      command: "npx eslint .",
      passed: false,
      runs: [run(TURN_3 - 5, false, 6, "e-board-check3", 2)],
    },
  ],
  allowed: 106,
  denied: 0,
  permissions: [],
  commits: COMMITS,
  turns: [...TURNS, { kind: "stage", attempt: 3, startedAt: at(TURN_3) }],
  counts: count(BOARD_RUNNING),
  total: BOARD_RUNNING.length,
};

/** What it says once the visit has ended. */
export const BOARD_DONE_DEPTH: TaskVisitResponse = {
  ...DEPTH,
  endedAt: at(ENDED + 61),
  headCommit: "e02c9d7a41b6",
  checks: [
    {
      name: "npm test",
      command: "npm test",
      passed: true,
      runs: [
        run(TURN_2 - 2, false, 41, "e-board-check1"),
        run(TURN_3 - 11, true, 44, "e-board-check2", 2),
        run(ENDED + 46, true, 44, "e-board-check4", 3),
      ],
    },
    {
      name: "npx eslint .",
      command: "npx eslint .",
      passed: true,
      runs: [
        run(TURN_3 - 5, false, 6, "e-board-check3", 2),
        run(ENDED + 53, true, 6, "e-board-check5", 3),
      ],
    },
  ],
  allowed: 114,
  denied: 3,
  permissions: [5, 9, 14].map((place) => ({
    at: at(TURN_2 + 4 + (place - 1) * 10),
    tool: "bash",
    toolKind: "execute",
    command: DENIED,
    decision: "denied" as const,
    reason: REASON,
    event: `e-call-2-${place}`,
  })),
  commits: [
    ...COMMITS,
    {
      at: at(ENDED + 1),
      repository: REPOSITORY,
      commit: "e02c9d7a41b6c3",
      paths: ["src/settings/Notifications.tsx", "src/flags.ts"],
      pathCount: 4,
      event: "e-board-commit3",
    },
  ],
  turns: [
    ...TURNS,
    {
      kind: "stage",
      attempt: 3,
      startedAt: at(TURN_3),
      endedAt: at(ENDED),
      toolCalls: 58,
      inputTokens: 141_000,
      outputTokens: 12_000,
      usd: 0.2,
      durationMs: TOOK_3 * 1000,
      event: "e-board-turn3",
    },
  ],
  counts: count(BOARD_DONE),
  total: BOARD_DONE.length,
};

/** What the agent said it did in each attempt, which is the words of its turns. */
const SUMMARIES = [
  "added the toggle behind the flag",
  "kept the flag off by default",
  "fixed the lint errors and added tests",
];
const TURNS_BEGAN = [TURN_1, TURN_2, TURN_3].map((after) => at(after));

export const BOARD_THIRD_TURN = at(TURN_3);
export const BOARD_ENDED = at(ENDED + 61);

/** The attempts of the visit, as the task's own answer has them; the third under way or ended. */
export const boardAttempts = (running: boolean): VisitAttemptView[] =>
  SUMMARIES.map((summary, n) => {
    const startedAt = TURNS_BEGAN[n] ?? at(0);
    if (running && n === 2) return { attempt: 3, startedAt };
    return {
      attempt: n + 1,
      startedAt,
      endedAt: TURNS_BEGAN[n + 1] ?? BOARD_ENDED,
      outcome: n === 2 ? "accepted" : "check-failed",
      summary,
    };
  });
