/** Made-up answers of the server for the states of a task's page that show its visit. Every name is made up. */
import type { StageVisitView } from "../../../../src/ui/server/api-types.ts";
import type { TaskVisitResponse } from "../../../../src/ui/server/api/visit-types.ts";
import { madeUpCost } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import { made, task } from "./seed.ts";
import { activityAnswers, type Made, piecesOf } from "./seed-activity.ts";
import {
  BOARD_DONE,
  BOARD_DONE_DEPTH,
  BOARD_ENDED,
  BOARD_RUNNING,
  BOARD_RUNNING_DEPTH,
  boardAttempts,
  BOARD_THIRD_TURN,
  callsWhenDone,
  callsWhileRunning,
  LONG_CALL,
} from "./seed-visit-board.ts";
import { REVIEWED } from "./seed-course-parts.ts";
import { changeAnswers, textAnswers } from "./seed-visit-beside.ts";
import { DEPTH, REVIEW_DEPTH, REVIEW_EVENTS } from "./seed-visit-depth.ts";
import { MAP } from "./seed-visit-map.ts";
import { EVENTS, type Listed } from "./seed-visit-events.ts";
import { at, MINUTE } from "./seed-visit-time.ts";

const seen = (
  name: string,
  from: number,
  to: number | undefined,
  summary: string | undefined,
  other: Partial<StageVisitView> = {},
): StageVisitView => {
  const attempt: NonNullable<StageVisitView["attempts"]>[number] = {
    attempt: 1,
    startedAt: at(from),
  };
  const visit: StageVisitView = {
    stage: name,
    visit: 1,
    startedAt: at(from),
    worker: name === "research" ? "researcher" : "lifecycle-worker",
    adapter: "claude-code",
    model: "opus",
    checks: [],
    cost: madeUpCost(0.12, { inputTokens: 61_000, outputTokens: 4_200 }),
    turns: 3,
    attempts: [attempt],
  };
  if (to !== undefined) {
    visit.endedAt = at(to);
    attempt.endedAt = at(to);
    attempt.outcome = "accepted";
  }
  if (summary !== undefined) attempt.summary = summary;
  return { ...visit, ...other };
};

const IMPLEMENT = seen(
  "implement",
  0,
  21 * MINUTE + 5,
  "Implement: toggle, flag and settings copy",
  {
    checks: [
      { name: "npm test", passed: true, runs: 2, failedBefore: true },
      { name: "npx eslint .", passed: true, runs: 1, failedBefore: false },
    ],
    cost: madeUpCost(0.61, { inputTokens: 412_000, outputTokens: 38_000 }),
    turns: 14,
  },
);

const VISITS = [
  seen(
    "research",
    -15 * MINUTE,
    -13 * MINUTE + 10,
    "Research: settings screen and notification flags",
  ),
  seen(
    "triage",
    -12 * MINUTE,
    -8 * MINUTE + 2,
    "Triage: a toggle on the settings screen",
  ),
  seen("spec", -7 * MINUTE, -12, "Spec: docs/specs/push-opt-in.md"),
  IMPLEMENT,
  seen(
    "security-check",
    21 * MINUTE + 6,
    24 * MINUTE + 18,
    "Security check: audit and secret scan",
  ),
  seen(
    "review",
    24 * MINUTE + 20,
    30 * MINUTE,
    "Review: the change against the spec, one fix requested",
    { adapter: "codex", model: "gpt-terra" },
  ),
];

const DONE = task("t-depth1", {
  ticket: "X-push-opt-in",
  name: "push-opt-in",
  title: "Add a push opt-in prompt to the settings screen",
  request:
    "Add a push opt-in prompt to the settings screen. Keep it behind a flag and do not touch onboarding.",
  status: "completed",
  createdAt: at(-16 * MINUTE),
  statusSince: at(30 * MINUTE),
  finishedAt: at(30 * MINUTE),
  stage: "review",
  position: { scopes: [], phase: "stage", stage: "review" },
  visits: Object.fromEntries(VISITS.map((one) => [one.stage, 1])),
  stageVisits: VISITS,
  cost: madeUpCost(1.21, { inputTokens: 717_000, outputTokens: 59_000 }),
  durationMs: 46 * MINUTE * 1000,
});

const visitPath = (id: string, n: number | "all") =>
  `/api/task/${id}/visit/${n}`;

/** The activity of one visit, and of the whole task, from the events of each. */
const activityOf = (
  id: string,
  n: number,
  events: readonly Listed[],
  how: Made = {},
  rest: readonly Listed[] = [],
): [string, object][] => [
  ...activityAnswers(visitPath(id, n), piecesOf(events, how)),
  // The events of a later visit are numbered on, as those of one log are.
  ...activityAnswers(
    visitPath(id, "all"),
    piecesOf(
      [...events, ...rest.map((one) => ({ ...one, seq: one.seq + 1000 }))],
      how,
    ),
  ),
];

/** What the course has of these visits: the sixth is a review. */
const COURSE = {
  visits: VISITS.map(({ stage, startedAt }, place) => ({
    n: place + 1,
    seq: place * 100 + 1,
    stage,
    visit: 1,
    startedAt,
    review: place === 5 ? REVIEWED.review : undefined,
  })),
};

/** The turn of the implement visit whose calls the made-up requests are of. */
const TURN = EVENTS.find(({ type }) => type === "turn.started")?.seq ?? 0;

const answersOf = (id: string): [string, object][] => [
  [visitPath(id, 4), DEPTH],
  ...activityOf(id, 4, EVENTS, {}, REVIEW_EVENTS),
  ...changeAnswers(id, DEPTH),
  ...textAnswers(id, [...EVENTS, ...REVIEW_EVENTS]),
  [visitPath(id, 6), REVIEW_DEPTH],
  ...activityAnswers(visitPath(id, 6), piecesOf(REVIEW_EVENTS)),
  // Each event as it is stored. The output of the check that failed would be markup, were it drawn as that.
  ...EVENTS.map(({ kind: _kind, ...event }): [string, object] => [
    `/api/task/${id}/event/${event.id}`,
    event.id === "e-check1"
      ? {
          ...event,
          payload: {
            ...event.payload,
            output: {
              sha256: "ab".repeat(32),
              size: 58,
              text: "1 failing\n<script>window.reached = true</script><b>bold</b>",
            },
          },
        }
      : event,
  ]),
  // The seventh request of the first turn was refused: its event names that call.
  [
    `/api/task/${id}/visit/of/e-denied1`,
    { n: 4, seq: 12, kind: "permissions", call: { turn: TURN, n: 7 } },
  ],
  [`/api/task/${id}/visit/of/e-step1`, { n: 4, seq: 3, kind: "runtime" }],
];

export const state = (
  name: string,
  view: ReturnType<typeof task>,
  place: string,
  answers: [string, object][],
): PageState => {
  const base = made(view, MAP);
  return {
    name,
    at: `${base.at}${place}`,
    answers: new Map([...base.answers, ...answers]),
  };
};

/** A task whose implement visit is under way, in its third turn. */
const { finishedAt: _finished, ...GOING } = DONE;
export const RUNNING = task("t-depth2", {
  ...GOING,
  id: "t-depth2",
  status: "running",
  statusSince: at(0),
  stage: "implement",
  position: { scopes: [], phase: "stage", stage: "implement" },
  stageVisits: [
    ...VISITS.slice(0, 3),
    seen("implement", 0, undefined, undefined, {
      // The third is under way.
      turns: 2,
      cost: madeUpCost(null),
      checks: [
        { name: "npm test", passed: true, runs: 2, failedBefore: true },
        { name: "npm run lint", passed: false, runs: 1, failedBefore: true },
      ],
      attempts: boardAttempts(true),
    }),
  ],
  doing: {
    kind: "agent",
    since: BOARD_THIRD_TURN,
    worker: "lifecycle-worker",
    adapter: "claude-code",
    model: "opus",
    call: { kind: "execute", what: "npm test", at: at(21 * MINUTE + 28) },
  },
  turnInProgress: {
    kind: "stage",
    sessionKey: "t-depth2:lifecycle-worker",
    attempt: 3,
    stage: "implement",
    worker: "lifecycle-worker",
    model: "opus",
    startedAt: BOARD_THIRD_TURN,
    runtimeAlive: true,
  },
});

/** The same visit once it has ended. */
export const MANY = task("t-depth3", {
  ...DONE,
  id: "t-depth3",
  stageVisits: VISITS.map((one) =>
    one === IMPLEMENT
      ? {
          ...one,
          endedAt: BOARD_ENDED,
          turns: 3,
          attempts: boardAttempts(false),
        }
      : one,
  ),
});

const LONG_NAME =
  "a-stage-with-a-name-that-does-not-fit-in-any-row-and-has-no-place-to-break";
const LONG_COMMAND =
  "npm install @example/a-package-with-a-name-that-is-much-longer-than-the-line-it-is-shown-on-and-does-not-break";

const LONG_VISITS = VISITS.map((one, n) =>
  n === 3
    ? {
        ...one,
        stage: LONG_NAME,
        worker: `${LONG_NAME}-worker`,
        checks: [
          { name: LONG_COMMAND, passed: false, runs: 3, failedBefore: true },
        ],
      }
    : one,
);

const LONG_TASK = task("t-depth5", {
  ...DONE,
  id: "t-depth5",
  name: "a-task-with-a-name-that-does-not-fit-in-the-way-back-of-a-visit-and-is-cut",
  stageVisits: LONG_VISITS,
});

const LONG_DEPTH: TaskVisitResponse = {
  ...DEPTH,
  stage: LONG_NAME,
  worker: `${LONG_NAME}-worker`,
  checks: DEPTH.checks.map((check) => ({
    ...check,
    name: LONG_COMMAND,
    command: LONG_COMMAND,
  })),
  permissions: DEPTH.permissions.map((one) => ({
    ...one,
    command: LONG_COMMAND,
  })),
};

/** The same events, of a stage and with commands that fit in no row. */
const longEvents = EVENTS.map((event) => ({
  ...event,
  stage: LONG_NAME,
  payload:
    event.type === "permission.decided" && "command" in event.payload
      ? { ...event.payload, command: `${LONG_COMMAND}\n${LONG_CALL}` }
      : event.payload,
}));

const running = (id: string): [string, object][] => [
  [visitPath(id, 4), BOARD_RUNNING_DEPTH],
  ...changeAnswers(id, BOARD_RUNNING_DEPTH),
  ...textAnswers(id, BOARD_RUNNING),
  ...activityOf(id, 4, BOARD_RUNNING, {
    calls: callsWhileRunning,
    running: true,
  }),
];

/** The first turn of the long visit, and one of its calls that an address names. */
const FIRST_TURN = BOARD_DONE.find(({ type }) => type === "turn.started");
const NAMED_CALL = 20;

const many = (id: string): [string, object][] => [
  [visitPath(id, 4), BOARD_DONE_DEPTH],
  ...changeAnswers(id, BOARD_DONE_DEPTH),
  ...textAnswers(id, BOARD_DONE),
  ...activityOf(id, 4, BOARD_DONE, { calls: callsWhenDone }),
  // A commit that lies in the middle of the list, and a request that lies under its turn's line.
  [
    `/api/task/${id}/visit/of/e-board-commit1`,
    { n: 4, seq: 4, kind: "commits" },
  ],
  [
    `/api/task/${id}/visit/of/e-call-1-${NAMED_CALL}`,
    {
      n: 4,
      seq: 900,
      kind: "permissions",
      call: { turn: FIRST_TURN?.seq ?? 0, n: NAMED_CALL },
    },
  ],
];

/** The visit with its conversation open, or another place of its task, ended or under way, with these answers over its own. */
export const talkState = (
  name: string,
  live: boolean,
  answers: [string, object][],
  place = "?stage=4&conversation=open",
): PageState =>
  state(name, live ? RUNNING : MANY, place, [
    ...(live ? running("t-depth2") : many("t-depth3")),
    ...answers,
  ]);

/** Each state with its id in the address of the workbench. */
export const VISIT_STATES: readonly (readonly [string, PageState])[] = [
  [
    "stage-open",
    state("A stage opened in place", DONE, "?open=4", answersOf("t-depth1")),
  ],
  ["visit", state("A visit in depth", DONE, "?stage=4", answersOf("t-depth1"))],
  [
    "visit-review",
    state("A review visit in depth", DONE, "?stage=6", [
      ...answersOf("t-depth1"),
      ["/api/task/t-depth1/course", COURSE],
    ]),
  ],
  [
    "visit-running",
    state("A visit that is running", RUNNING, "?stage=4", running("t-depth2")),
  ],
  [
    "visit-long",
    state("A visit with a long activity", MANY, "?stage=4", many("t-depth3")),
  ],
  [
    "visit-filtered",
    state(
      "A visit's activity filtered to nothing",
      DONE,
      "?stage=4&kind=gates",
      answersOf("t-depth1"),
    ),
  ],
  [
    "event",
    state(
      "The address of one event",
      DONE,
      "/events/e-denied1",
      answersOf("t-depth1"),
    ),
  ],
  [
    "event-middle",
    state(
      "The address of an event in the middle of a long activity",
      MANY,
      "/events/e-board-commit1",
      many("t-depth3"),
    ),
  ],
  [
    "event-call",
    state(
      "The address of a request under its turn's line",
      MANY,
      `/events/e-call-1-${NAMED_CALL}`,
      many("t-depth3"),
    ),
  ],
  [
    "event-runtime",
    state(
      "The address of an event of the runtime's own",
      DONE,
      "/events/e-step1",
      answersOf("t-depth1"),
    ),
  ],
  [
    "event-no-visit",
    state(
      "The address of an event of no visit",
      { ...DONE, id: "t-depth6" },
      "/events/e-denied1",
      [
        ...answersOf("t-depth6"),
        [
          "/api/task/t-depth6/visit/of/e-denied1",
          { n: null, seq: 12, kind: "permissions", call: { turn: TURN, n: 7 } },
        ],
      ],
    ),
  ],
  [
    "event-missing",
    state(
      "An event that is not there",
      DONE,
      "/events/e-none",
      answersOf("t-depth1"),
    ),
  ],
  [
    "events-all",
    state(
      "All events of the task",
      DONE,
      "?stage=4&events=all",
      answersOf("t-depth1"),
    ),
  ],
  [
    "visit-old-server",
    state(
      "A visit on a server without the visit route",
      { ...DONE, id: "t-depth4" },
      "?stage=4",
      [],
    ),
  ],
  [
    "stage-open-old-server",
    state(
      "A stage opened in place on a server without the visit route",
      { ...DONE, id: "t-depth4" },
      "?open=4",
      [],
    ),
  ],
  [
    "visit-long-names",
    state("A visit with long names", LONG_TASK, "?stage=4", [
      [visitPath("t-depth5", 4), LONG_DEPTH],
      ...activityOf("t-depth5", 4, longEvents),
    ]),
  ],
  ["visit-talk", talkState("A visit with its conversation open", false, [])],
  [
    "visit-talk-running",
    talkState("A running visit with its conversation open", true, []),
  ],
];
