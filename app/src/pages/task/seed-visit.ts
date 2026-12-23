/** Made-up answers of the server for the states of a task's page that show its visit. Every name is made up. */
import type { StageVisitView } from "../../../../src/ui/server/api-types.ts";
import type { TaskVisitResponse } from "../../../../src/ui/server/api/visit-types.ts";
import { madeUpCost } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import type { MapData } from "./reads.ts";
import { made, task } from "./seed.ts";
import {
  count,
  DEPTH,
  REVIEW_DEPTH,
  REVIEW_EVENTS,
} from "./seed-visit-depth.ts";
import { EVENTS, type Listed, LONG_EVENTS } from "./seed-visit-events.ts";
import { at, MINUTE } from "./seed-visit-time.ts";

const stage = (name: string, description: string) => ({
  name,
  description,
  worker: name === "research" ? "researcher" : "lifecycle-worker",
  model: "opus",
  kind: "leaf" as const,
  maxVisits: 4,
  maxAttempts: 2,
  gates: [],
});

/** The blueprint of the made-up factory these tasks are of. */
const MAP = {
  blueprint: {
    scopes: [
      {
        name: "root",
        stages: [
          "research",
          "triage",
          "spec",
          "implement",
          "security-check",
          "review",
        ],
        start: [{ to: "research" }],
      },
    ],
    stages: [
      stage("research", "Reads the code the request is about"),
      stage("triage", "Says how large the work is"),
      stage("spec", "Writes what will be built"),
      stage("implement", "Changes the code as the spec says"),
      stage("security-check", "Looks for what must not ship"),
      stage("review", "Reads the change against the spec"),
    ],
  },
} satisfies MapData;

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

const visitPath = (id: string, n: number) => `/api/task/${id}/visit/${n}`;

/** The pages of a visit's events as the page asks for them: all but the runtime's, 100 at a time. */
function pages(
  path: string,
  events: readonly Omit<Listed, "kind">[],
  kind?: string,
): [string, object][] {
  const out: [string, object][] = [];
  let after = 0;
  for (let from = 0; from === 0 || from < events.length; from += 100) {
    const some = events.slice(from, from + 100);
    const next = some.at(-1)?.seq ?? after;
    // As the page writes it: the commas between kinds are written as a search writes them.
    const search = new URLSearchParams({
      after: String(after),
      limit: "100",
    });
    if (kind !== undefined) search.set("kind", kind);
    out.push([
      `${path}?${search}`,
      { events: some, next, done: from + 100 >= events.length },
    ]);
    after = next;
  }
  return out;
}

const shown = (events: readonly Listed[]) =>
  events.filter(({ kind }) => kind !== "runtime");

const EVERY = "turns,checks,permissions,commits,gates,errors,other,runtime";

const answersOf = (id: string): [string, object][] => [
  [visitPath(id, 4), DEPTH],
  ...pages(`${visitPath(id, 4)}/events`, shown(EVENTS)),
  ...pages(`${visitPath(id, 4)}/events`, EVENTS, EVERY),
  ...pages(`${visitPath(id, 4)}/events`, [], "gates"),
  ...pages(
    `${visitPath(id, 4)}/events`,
    EVENTS.filter(({ kind }) => kind === "checks"),
    "checks",
  ),
  [visitPath(id, 6), REVIEW_DEPTH],
  ...pages(`${visitPath(id, 6)}/events`, shown(REVIEW_EVENTS)),
  // All the events of the task, as the older route lists them: they carry no kind.
  ...pages(
    `/api/task/${id}/events`,
    [...EVENTS, ...REVIEW_EVENTS].map(({ kind: _kind, ...event }) => event),
  ),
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
  [`/api/task/${id}/visit/of/e-denied1`, { n: 4, seq: 12 }],
  [`/api/task/${id}/visit/of/e-step1`, { n: 4, seq: 3 }],
];

const state = (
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

/** A task whose implement visit is under way. */
const { finishedAt: _finished, ...GOING } = DONE;
const RUNNING = task("t-depth2", {
  ...GOING,
  id: "t-depth2",
  status: "running",
  statusSince: at(0),
  stage: "implement",
  position: { scopes: [], phase: "stage", stage: "implement" },
  stageVisits: [
    ...VISITS.slice(0, 3),
    seen("implement", 0, undefined, undefined, {
      turns: 1,
      cost: madeUpCost(null),
      checks: [],
    }),
  ],
  turnInProgress: {
    kind: "stage",
    sessionKey: "t-depth2:lifecycle-worker",
    attempt: 1,
    stage: "implement",
    worker: "lifecycle-worker",
    model: "opus",
    startedAt: at(4),
    runtimeAlive: true,
  },
});

const RUNNING_EVENTS = EVENTS.slice(0, 4);
const {
  endedAt: _ended,
  headCommit: _head,
  reviewedBy: _reviewed,
  ...BEGUN
} = DEPTH;
const RUNNING_DEPTH: TaskVisitResponse = {
  ...BEGUN,
  checks: [],
  allowed: 1,
  denied: 0,
  permissions: [],
  commits: [],
  turns: [{ kind: "stage", attempt: 1, startedAt: at(4) }],
  counts: count(RUNNING_EVENTS),
  total: RUNNING_EVENTS.length,
};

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

const longEvents = EVENTS.map((event) => ({ ...event, stage: LONG_NAME }));

const MANY_DEPTH: TaskVisitResponse = {
  ...DEPTH,
  counts: count(LONG_EVENTS),
  total: LONG_EVENTS.length,
};

/** Each state with its id in the address of the workbench. */
export const VISIT_STATES: readonly (readonly [string, PageState])[] = [
  [
    "stage-open",
    state("A stage opened in place", DONE, "?open=4", answersOf("t-depth1")),
  ],
  ["visit", state("A visit in depth", DONE, "?stage=4", answersOf("t-depth1"))],
  [
    "visit-review",
    state("A review visit in depth", DONE, "?stage=6", answersOf("t-depth1")),
  ],
  [
    "visit-running",
    state("A visit that is running", RUNNING, "?stage=4", [
      [visitPath("t-depth2", 4), RUNNING_DEPTH],
      ...pages(`${visitPath("t-depth2", 4)}/events`, shown(RUNNING_EVENTS)),
    ]),
  ],
  [
    "visit-long",
    state(
      "A visit with a long activity",
      { ...DONE, id: "t-depth3" },
      "?stage=4",
      [
        [visitPath("t-depth3", 4), MANY_DEPTH],
        ...pages(`${visitPath("t-depth3", 4)}/events`, shown(LONG_EVENTS)),
      ],
    ),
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
        ["/api/task/t-depth6/visit/of/e-denied1", { n: null, seq: 12 }],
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
      ...pages(`${visitPath("t-depth5", 4)}/events`, shown(longEvents)),
    ]),
  ],
];
