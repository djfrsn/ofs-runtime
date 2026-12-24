/** Made-up answers for tasks whose application's guarantees were checked. Every name is made up. */
import type {
  FindingView,
  TaskFindingsView,
} from "../../../../src/ui/server/api-types.ts";
import { madeUpGate, minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import {
  COMPLETE,
  DONE_VISITS,
  FAILED,
  made,
  planGate,
  RUNNING,
  task,
  visit,
} from "./seed.ts";

const BASE = "1a2b3c4d5e6f708192a3b4c5d6e7f80912a3b4c5";

type Numbers = Omit<
  FindingView,
  "id" | "kind" | "says" | "command" | "seconds"
>;

const finding = (
  id: string,
  kind: string,
  says: string,
  numbers: Numbers,
): FindingView => ({
  id,
  kind,
  says,
  command: `node bench/${id}.mjs`,
  seconds: 1.2,
  ...numbers,
});

const SPEED = ["search-p95", "budget", "A search answers at once."] as const;

const slow = finding(...SPEED, {
  status: "broken",
  before: 41,
  measured: 53,
  limit: 43,
  unit: "ms",
  message: "53 ms is over the limit of 43 ms; bring it back to 43 ms or less.",
});

const fast = finding(...SPEED, {
  status: "kept",
  before: 41,
  measured: 42,
  limit: 43,
  unit: "ms",
  message: "42 ms is within the limit of at most 43 ms.",
});

const unmeasured = finding(...SPEED, {
  status: "error",
  before: 41,
  measured: null,
  limit: 43,
  unit: "ms",
  message: "The measure did not end within 600 seconds.",
});

/** The others, each kept: a most, a least, a pin, and two commands that must end well. */
const KEPT: readonly FindingView[] = [
  finding("index-size", "budget", "The index fits in memory.", {
    status: "kept",
    before: 1.42,
    measured: 1.44,
    limit: 1.5,
    unit: "MB",
    message: "1.44 MB is within the limit of at most 1.5 MB.",
  }),
  finding("found-share", "budget", "A search finds what was saved.", {
    status: "kept",
    before: 84.1,
    measured: 84.6,
    limit: 82,
    unit: "%",
    message: "84.6 % is within the limit of at least 82 %.",
  }),
  finding("open-todos", "ratchet", "What is left to do does not grow.", {
    status: "kept",
    before: 12,
    measured: 11,
    pin: 12,
    unit: "notes",
    message: "11 notes is better than the pin of 12 notes.",
  }),
  finding("old-links", "replay", "Every address that was sent still opens.", {
    status: "kept",
    before: 3.1,
    measured: 3.24,
    limit: 30,
    unit: "seconds",
    message:
      "The replay exited 0 after 3.24 seconds, within its limit of 30 seconds.",
  }),
  finding("busy-night", "stress", "The job ends while the shop is busy.", {
    status: "kept",
    before: null,
    beforeReason: "The guarantee does not exist at the base.",
    measured: 88,
    limit: 512,
    unit: "MB",
    message: "88 MB is within the limit of at most 512 MB.",
  }),
];

const run = (
  findings: readonly FindingView[],
  other: Partial<TaskFindingsView> = {},
): TaskFindingsView => ({
  runs: 1,
  at: minutesAgo(3),
  stage: "implement",
  visit: 1,
  kind: "check",
  name: "check guarantees",
  base: BASE,
  findings: [...findings],
  errors: [],
  ...other,
});

/** The stage of its own that a blueprint may have for the checker. */
const AT_STAGE = {
  stage: "unit-tests",
  kind: "command",
  name: "stage unit-tests",
} as const;

const kept = task("t-kept1", {
  ...COMPLETE,
  id: "t-kept1",
  findings: run([fast, ...KEPT], { at: minutesAgo(31), runs: 2 }),
});

const CHECKED = {
  attempt: 1,
  startedAt: minutesAgo(52),
  endedAt: minutesAgo(3),
  outcome: "check-failed",
  check: {
    name: "guarantees",
    command: "node guarantees/check.mjs --json",
    exitCode: 1,
    timedOut: false,
  },
} as const;

/** The check of a stage broke, and its agent is at it again in the same visit. */
const broken = task("t-broke1", {
  ...RUNNING,
  id: "t-broke1",
  visits: { plan: 1, implement: 1 },
  stageVisits: [
    visit("plan", 61, 55),
    visit("implement", 52, undefined, {
      attempts: [CHECKED, { attempt: 2, startedAt: minutesAgo(3) }],
    }),
  ],
  findings: run([...KEPT, slow]),
});

const THIRD = visit("unit-tests", 5, 3, { visit: 3, turns: 0 });

/** A stage that checks broke, and the task went back to the one before it. */
const sentBack = task("t-broke2", {
  ...RUNNING,
  id: "t-broke2",
  visits: { plan: 1, implement: 2, "unit-tests": 1 },
  stageVisits: [
    ...DONE_VISITS,
    visit("implement", 3, undefined, { visit: 2, turns: 1 }),
  ],
  findings: run([slow, ...KEPT], { ...AT_STAGE, at: minutesAgo(27) }),
});

/** It broke at the last visit the blueprint allows, so the runtime asks a person. */
const atLimit = task("t-broke3", {
  status: "waiting_gate",
  stage: "unit-tests",
  position: { scopes: ["build"], phase: "gate", stage: "unit-tests" },
  visits: { plan: 1, implement: 3, "unit-tests": 3 },
  stageVisits: [
    visit("plan", 61, 55),
    visit("implement", 20, 5, { visit: 3 }),
    THIRD,
  ],
  answeredGates: [planGate],
  openGates: [
    madeUpGate({ id: "storefront", name: "storefront" }, "limit", {
      id: "g-limit1",
      taskId: "t-broke3",
      stage: "unit-tests",
      gate: "visit-limit",
      question:
        "implement was visited 3 times, which is its limit. What should happen?",
      presented: "The last check says: 53 ms is over the limit of 43 ms.",
      answers: ["accept", "again", "stop"],
      openedAt: minutesAgo(3),
      answerCommands: [
        "ofs answer g-limit1 accept",
        "ofs answer g-limit1 again",
        "ofs answer g-limit1 stop",
      ],
    }),
  ],
  findings: run([slow, ...KEPT], { ...AT_STAGE, visit: 3, runs: 3 }),
});

const notMeasured = task("t-unknown1", {
  ...RUNNING,
  id: "t-unknown1",
  stage: "review",
  position: { scopes: [], phase: "stage", stage: "review" },
  visits: { plan: 1, implement: 1, "unit-tests": 1, review: 1 },
  stageVisits: [...DONE_VISITS, visit("review", 3, undefined, { turns: 1 })],
  findings: run([unmeasured, ...KEPT], { ...AT_STAGE, at: minutesAgo(27) }),
});

const nothing = task("t-unknown2", {
  ...FAILED,
  id: "t-unknown2",
  failureReason: "the check guarantees failed 3 times",
  findings: run([], {
    ...AT_STAGE,
    at: minutesAgo(9),
    kind: "check",
    name: "check guarantees",
    errors: [
      "guarantees.yaml: guarantees/2: must have the key 'says'",
      "guarantees.yaml: two guarantees have the id index-size",
    ],
  }),
});

const unreadable = task("t-unknown3", {
  ...notMeasured,
  id: "t-unknown3",
  findings: run([], {
    ...AT_STAGE,
    at: minutesAgo(27),
    unreadable: "standard output is not JSON: Unexpected token '>'",
  }),
});

/** Long names and texts, text that would be markup, a number under its limit, and many rows. */
const long = task("t-broke4", {
  ...broken,
  id: "t-broke4",
  findings: run(
    [
      finding(UNBROKEN, "budget", `<b>${LONG}</b>`, {
        status: "broken",
        before: null,
        beforeReason: LONG,
        measured: 1_234_567.25,
        limit: 2_000_000,
        unit: "search results",
        message: LONG,
      }),
      finding("old-pages", "replay", "Every page that was sent still opens.", {
        status: "broken",
        before: 3.1,
        measured: 30.02,
        limit: 30,
        unit: "seconds",
        message:
          "The replay did not end within 30 seconds; it must exit 0 within 30 seconds.",
      }),
      finding("no-pin", "ratchet", "The build gets no slower.", {
        status: "error",
        before: null,
        beforeReason: "The measure at the base exited 1.",
        measured: 88,
        pin: null,
        unit: "ms",
        message: "There is no pin to hold the number against.",
      }),
      ...Array.from({ length: 24 }, (_, at) => ({
        ...(KEPT[at % KEPT.length] ?? fast),
        id: `promise-${at + 1}`,
      })),
    ],
    { base: undefined, runs: 12 },
  ),
});

export const GUARANTEE_STATES = [
  ["guarantees-kept", { name: "Guarantees: all kept", ...made(kept) }],
  [
    "guarantees-broken",
    { name: "Guarantees: one broke, sent back by a check", ...made(broken) },
  ],
  [
    "guarantees-sent-back",
    { name: "Guarantees: one broke, sent back by a stage", ...made(sentBack) },
  ],
  [
    "guarantees-limit",
    { name: "Guarantees: one broke at the visit limit", ...made(atLimit) },
  ],
  [
    "guarantees-unmeasured",
    { name: "Guarantees: one not measured", ...made(notMeasured) },
  ],
  [
    "guarantees-nothing",
    { name: "Guarantees: nothing was checked", ...made(nothing) },
  ],
  [
    "guarantees-unreadable",
    {
      name: "Guarantees: an answer that cannot be read",
      ...made(unreadable),
    },
  ],
  [
    "guarantees-long",
    { name: "Guarantees: many, and long names", ...made(long) },
  ],
] as const;
