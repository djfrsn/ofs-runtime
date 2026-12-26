/**
 * A made-up task with a stage of every kind, none of them named for what it is: the page of a
 * visit tells the kinds apart by what the task recorded. Every name is made up.
 */
import type { StageVisitView } from "../../../../src/ui/server/api-types.ts";
import type { TaskVisitResponse } from "../../../../src/ui/server/api/visit-types.ts";
import { madeUpCost } from "../../data/made-up.ts";
import { type PageState, PlainText } from "../bench.ts";
import { documentPath, under } from "./depth-reads.ts";
import { planGate, task } from "./seed.ts";
import { activityAnswers, piecesOf } from "./seed-activity.ts";
import {
  CONFLICT_FILES,
  delivered,
  PULL,
  REVIEWED,
  state,
} from "./seed-course-parts.ts";
import { SOME_PASSED } from "./seed-pulls.ts";
import { changeAnswers, textAnswers } from "./seed-visit-beside.ts";
import { count, DEPTH } from "./seed-visit-depth.ts";
import { agent, type Kind, TOOK, turn } from "./seed-visit-kind.ts";
import { listed, ref } from "./seed-visit-events.ts";
import { at, MINUTE } from "./seed-visit-time.ts";

const ID = "t-kinds1";

const OPUS = { adapter: "claude-code", model: "opus" };
const PLAN_NAME = "nightly-plan.md";
const RUN = "e-kinds-run";
const REVIEW_FROM = 20 * MINUTE;
const ANSWER_FROM = 26 * MINUTE;
const OPENED = at(ANSWER_FROM + 1);
const ANSWERED = at(ANSWER_FROM + 4 * MINUTE + 1);

const ASKED_FROM = 33 * MINUTE;
const STOPPED_FROM = 40 * MINUTE;
const FOUND_NAME = "findings.md";

const { delivery } = delivered(ID, 11);

const KINDS: readonly Kind[] = [
  {
    stage: "sizing",
    from: -10 * MINUTE,
    to: -8 * MINUTE,
    ...agent(-10 * MINUTE, "e-kinds-size", "A small change: one screen.", OPUS),
    events: [
      ...turn(
        "e-kinds-size",
        "Say how large the work is.",
        "One screen and one flag: **small**.",
      ),
      [
        "output.accepted",
        TOOK + 1,
        {
          attempt: 1,
          outputs: {
            summary: "A small change: one screen.",
            size: "small",
            screens: ["Settings", "Notifications"],
            reasoning:
              "The settings screen has a list of toggles already.\n\n- The flag is new.\n- The service is there.",
          },
        },
      ],
    ],
  },
  {
    stage: "drawing-board",
    from: -7 * MINUTE,
    to: -5 * MINUTE,
    ...agent(-7 * MINUTE, "e-kinds-draw", "Wrote the plan.", OPUS),
    events: turn("e-kinds-draw", "Write a plan.", "The plan is written."),
  },
  {
    stage: "workbench",
    from: 0,
    to: 6 * MINUTE,
    ...agent(0, "e-kinds-made", "Added the toggle behind its flag.", OPUS),
    events: [
      ...turn("e-kinds-made", "Build the plan.", "The toggle is there."),
      [
        "workspace.committed",
        TOOK + 5,
        {
          repository: "example-org/storefront",
          commit: "5d0b8f1c22aa90",
          paths: ["src/flags.ts"],
          pathCount: 1,
        },
        "e-commit1",
      ],
    ],
  },
  {
    stage: "smoke",
    from: 7 * MINUTE,
    to: 7 * MINUTE + 38,
    events: [
      [
        "command.ran",
        38,
        {
          command: "npm test -- smoke",
          exitCode: 1,
          result: "fail",
          output: ref(2_048, "12 pages opened\n1 page did not answer"),
        },
        RUN,
      ],
    ],
    course: {
      command: {
        command: "npm test -- smoke",
        runs: [
          {
            run: 1,
            startedAt: at(7 * MINUTE),
            endedAt: at(7 * MINUTE + 38),
            exitCode: 1,
            result: "fail",
            durationMs: 38_000,
            event: RUN,
          },
        ],
        committed: false,
      },
    },
  },
  {
    stage: "second-pair-of-eyes",
    from: REVIEW_FROM,
    to: REVIEW_FROM + 5 * MINUTE + 40,
    ...agent(REVIEW_FROM, "e-kinds-read", "One fix asked for.", {
      adapter: "codex",
      model: "gpt-terra",
    }),
    events: [
      [
        "review.assigned",
        1,
        {
          adapter: "codex",
          model: "gpt-terra",
          independence: "different-family",
          why: "turn",
          candidates: [
            {
              adapter: "codex",
              model: "gpt-terra",
              independence: "different-family",
            },
            {
              adapter: "claude-code",
              model: "sonnet",
              independence: "different-model",
            },
          ],
        },
      ],
      ...turn("e-kinds-read", "Review the change.", "One fix is asked for."),
    ],
    course: {
      review: {
        round: 1,
        tier: "medium",
        tierReasons: ["no rule matched: the factory default is medium"],
        reviewer: {
          adapter: "codex",
          model: "gpt-terra",
          independence: "different-family",
        },
        verdict: "changes_requested",
        criteria: REVIEWED.review?.criteria ?? [],
        findings: [
          {
            file: "src/flags.ts",
            line: 12,
            severity: "medium",
            description: "The flag is on where nobody set it.",
            blocks: "criterion",
          },
        ],
      },
    },
  },
  {
    stage: "your-call",
    from: ANSWER_FROM,
    to: ANSWER_FROM + 4 * MINUTE + 2,
    events: [
      [
        "gate.opened",
        1,
        {
          gateId: "g-kinds1",
          gate: "ship",
          mode: "human",
          prompt: "Ship this change?",
          question: "The toggle works, and the flag is off. Ship it?",
          answers: ["ship", "rework"],
          presented: JSON.stringify({ risk: "low" }),
        },
      ],
      ["gate.answered", 4 * MINUTE + 1, { gateId: "g-kinds1", choice: "ship" }],
    ],
  },
  {
    stage: "hand-over",
    from: 31 * MINUTE,
    to: 32 * MINUTE,
    events: [
      [
        "deliver.pull_request",
        50,
        {
          action: "opened",
          url: PULL,
          number: 132,
          base: "main",
          head: `ofs/${ID}`,
        },
      ],
    ],
    course: delivery === undefined ? {} : { delivery },
  },
  // An agent that asked something on its way, was answered, and then wrote what it found.
  {
    stage: "field-notes",
    from: ASKED_FROM,
    to: ASKED_FROM + 6 * MINUTE,
    ...agent(ASKED_FROM, "e-kinds-found", "Wrote down what was found.", OPUS),
    events: [
      ...turn(
        "e-kinds-found",
        "Find out who opted in.",
        "Which month is meant?",
      ),
      [
        "gate.opened",
        TOOK + 10,
        {
          gateId: "g-kinds2",
          gate: "blocked",
          mode: "human",
          question: "Which month is meant?",
          answers: ["go-on", "stop"],
        },
      ],
      [
        "gate.answered",
        TOOK + 10 + 2 * MINUTE,
        { gateId: "g-kinds2", choice: "go-on" },
      ],
    ],
  },
  // A delivery that git could not merge with its target: nothing was pushed.
  {
    stage: "set-sail",
    from: STOPPED_FROM,
    to: STOPPED_FROM + MINUTE,
    events: [
      [
        "deliver.synced",
        20,
        {
          outcome: "conflict",
          base: "main",
          conflicts: CONFLICT_FILES,
          conflictCount: 3,
        },
      ],
    ],
    course: {
      delivery: {
        repository: "example-org/storefront",
        branch: `ofs/${ID}`,
        base: "main",
        syncs: [
          {
            at: at(STOPPED_FROM + 20),
            outcome: "conflict",
            base: "main",
            target: "e41c09a7d1e2f3",
            conflicts: CONFLICT_FILES,
            // One more than are listed, as where there are too many.
            conflictCount: 3,
            overlapCount: 0,
          },
        ],
        artifacts: [],
      },
    },
  },
];

const VISITS = KINDS.map(
  ({ stage, from, to, visit }): StageVisitView => ({
    stage,
    visit: 1,
    startedAt: at(from),
    endedAt: at(to),
    checks: [],
    cost: madeUpCost(null),
    turns: 0,
    ...visit,
  }),
);

const TASK = task(ID, {
  ticket: "X-push-opt-in",
  name: "push-opt-in",
  title: "Add a push opt-in prompt to the settings screen",
  status: "completed",
  createdAt: at(-11 * MINUTE),
  statusSince: at(41 * MINUTE),
  finishedAt: at(41 * MINUTE),
  stage: "set-sail",
  position: { scopes: [], phase: "stage", stage: "set-sail" },
  visits: Object.fromEntries(KINDS.map(({ stage }) => [stage, 1])),
  stageVisits: VISITS,
  answeredGates: [
    {
      ...planGate,
      id: "g-kinds1",
      taskId: ID,
      stage: "your-call",
      gate: "ship",
      question: "The toggle works, and the flag is off. Ship it?",
      openedAt: OPENED,
      answeredAt: ANSWERED,
      choice: "ship",
      text: "After the weekend.",
    },
    {
      ...planGate,
      id: "g-kinds2",
      taskId: ID,
      stage: "field-notes",
      gate: "blocked",
      question: "Which month is meant?",
      openedAt: at(ASKED_FROM + TOOK + 10),
      answeredAt: at(ASKED_FROM + TOOK + 10 + 2 * MINUTE),
      choice: "go-on",
      text: "The last one.",
    },
  ],
  documents: [
    {
      name: PLAN_NAME,
      title: "The plan",
      kind: "markdown",
      size: 412,
      version: 1,
      by: { kind: "stage", stage: "drawing-board", visit: 1 },
      at: at(-6 * MINUTE),
    },
    {
      name: FOUND_NAME,
      title: "What was found",
      kind: "markdown",
      size: 96,
      version: 1,
      by: { kind: "stage", stage: "field-notes", visit: 1 },
      at: at(ASKED_FROM + 5 * MINUTE),
    },
  ],
});

const EVENTS = KINDS.map(({ stage, from, events }, n) =>
  listed(stage, from, events, n * 100 + 1),
);

const COMMITS = DEPTH.commits.slice(0, 1);

const DEPTHS = KINDS.map(
  ({ stage, from, to, depth }, n): TaskVisitResponse => ({
    n: n + 1,
    of: KINDS.length,
    stage,
    visit: 1,
    maxVisits: 4,
    startedAt: at(from),
    endedAt: at(to),
    checks: [],
    allowed: 0,
    denied: 0,
    permissions: [],
    commits: stage === "workbench" ? COMMITS : [],
    turns: [],
    counts: count(EVENTS[n] ?? []),
    total: EVENTS[n]?.length ?? 0,
    ...depth,
  }),
);

const ANSWERS: readonly [string, object][] = [
  ...DEPTHS.flatMap((depth, place): [string, object][] => {
    const events = EVENTS[place] ?? [];
    const path = under(ID, `visit/${depth.n}`);
    return [
      [path, depth],
      ...activityAnswers(path, piecesOf(events)),
      ...textAnswers(ID, events),
      ...(depth.stage === "workbench" ? changeAnswers(ID, depth) : []),
    ];
  }),
  [
    `${documentPath(ID, PLAN_NAME)}?version=1`,
    new PlainText("# The plan\n\n1. A flag.\n2. A toggle, **off** at first."),
  ],
  [
    `${documentPath(ID, FOUND_NAME)}?version=1`,
    new PlainText("# What was found\n\nOne in five opted in."),
  ],
];

const one = (name: string, n: number, more = ""): PageState => {
  const base = state(
    name,
    TASK,
    KINDS.map(({ stage, from, course }) => ({
      stage,
      visit: 1,
      startedAt: at(from),
      ...course,
    })),
    SOME_PASSED,
  );
  return {
    name,
    at: `${base.at}?stage=${n}${more}`,
    answers: new Map([...(base.answers ?? []), ...ANSWERS]),
  };
};

/** Each state with its id in the address of the workbench. */
export const KIND_STATES: readonly (readonly [string, PageState])[] = [
  ["kind-results", one("A stage of any name: results", 1)],
  ["kind-documents", one("A stage of any name: a document", 2)],
  ["kind-change", one("A stage of any name: a change", 3)],
  ["kind-command", one("A stage of any name: a command", 4)],
  ["kind-review", one("A stage of any name: a review", 5)],
  ["kind-answer", one("A stage of any name: a person's answer", 6)],
  ["kind-delivery", one("A stage of any name: a delivery", 7)],
  ["kind-asked", one("A stage of any name: an agent that asked", 8)],
  [
    "kind-conflict",
    one("A stage of any name: a delivery that met a conflict", 9),
  ],
];
