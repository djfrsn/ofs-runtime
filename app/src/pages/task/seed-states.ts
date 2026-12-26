/** Made-up tasks of a factory that names states: how far each is in them. Every name is made up. */
import { madeUpGate, minutesAgo } from "../../data/made-up.ts";
import {
  type MadeUpState,
  madeUpStates,
  THREE_STATES,
} from "../../data/made-up-states.ts";
import { UNBROKEN } from "../../kit/samples.ts";
import type { MapData } from "./reads.ts";
import { MAP_PATH, task, taskPath, visit } from "./seed.ts";
import { own, state } from "./seed-course-parts.ts";
import type { TaskDetailView } from "./seed-types.ts";

const EARLY = ["triage", "plan", "scoping", "implement"];
const NAMES = [
  ...EARLY,
  ...THREE_STATES.flatMap(([, parts]) => parts).filter(
    (name) => !name.startsWith("+"),
  ),
];

const STATES_MAP = {
  blueprint: {
    scopes: [{ name: "root", stages: NAMES, start: [{ to: "triage" }] }],
    stages: NAMES.map((name) => ({
      name,
      kind: "leaf" as const,
      maxVisits: 4,
      maxAttempts: 2,
      gates: [],
    })),
  },
} satisfies MapData;

const VISITS = [
  visit("triage", 178, 176),
  visit("plan", 176, 160),
  visit("scoping", 160, 150),
  visit("implement", 150, 70, { turns: 5 }),
  own("unit-tests", 70, 64),
  own("browser-tests", 64, 40),
  visit("review", 40, 14),
  own("approve-merge", 14, 12),
  own("merge", 12, 10),
];

/** A task that was at the first `at` stages of the factory; the last of them goes on, or has ended. */
const taskAt = (
  id: string,
  at: number,
  other: Partial<TaskDetailView>,
): TaskDetailView => {
  const stage = NAMES[at - 1];
  const isOver = other.status === "completed";
  return task(id, {
    title: "Keep heading anchors in exported HTML",
    name: "heading-anchors",
    ticket: "X-heading-anchors",
    request:
      "Keep the anchors of headings when a note is exported to HTML, so that a link to a part of it still opens that part.",
    createdAt: minutesAgo(180),
    ...(stage !== undefined && {
      stage,
      position: { scopes: [], phase: "stage", stage },
    }),
    visits: Object.fromEntries(NAMES.slice(0, at).map((name) => [name, 1])),
    stageVisits: VISITS.slice(0, at).map(({ endedAt, ...one }, n) =>
      n === at - 1 && !isOver
        ? { ...one, startedAt: minutesAgo(6) }
        : { ...one, ...(endedAt !== undefined && { endedAt }) },
    ),
    runSince: minutesAgo(6),
    ...(isOver && {
      statusSince: minutesAgo(10),
      finishedAt: minutesAgo(10),
    }),
    ...other,
  });
};

const stateOf = (name: string, view: TaskDetailView, ahead: number) => {
  const { answers, ...rest } = state(name, view, []);
  const steps = NAMES.slice(NAMES.length - ahead).map((stage) => ({ stage }));
  return {
    ...rest,
    answers: new Map<string, object>([
      ...(answers ?? []),
      [MAP_PATH, STATES_MAP],
      [`${taskPath(view.id)}/steps-ahead`, { steps, ends: { kind: "end" } }],
    ]),
  };
};

const COMPLETED = { status: "completed" } as const;
const FAILED_ON_MAIN = "2 of 214 failed";

const waitingAt = (id: string, states: TaskDetailView["states"]) =>
  taskAt(id, 8, {
    status: "waiting_gate",
    statusSince: minutesAgo(4),
    position: { scopes: [], phase: "gate", stage: "approve-merge" },
    ...(states !== undefined && { states }),
    openGates: [
      madeUpGate(task(id, {}).factory, id.slice(2), {
        id: "g-merge1",
        taskId: id,
        stage: "approve-merge",
        gate: "approve-merge",
        question: "Merge this change?",
        presented: "The anchors are kept, and the review found nothing.",
        answers: ["approve", "reject"],
        openedAt: minutesAgo(4),
        answerCommands: [
          "ofs answer g-merge1 approve",
          "ofs answer g-merge1 reject",
        ],
      }),
    ],
  });

const LONG: readonly MadeUpState[] = [
  ["Tested by every check the shop has, on each browser", NAMES.slice(4, 7)],
  [UNBROKEN, NAMES.slice(7)],
  ["Done", ["+checks-on-main"]],
];

const SIX: readonly MadeUpState[] = [
  ["Planned", ["plan", "scoping"]],
  ["Built", ["implement"]],
  ["Tested", ["unit-tests", "browser-tests"]],
  ["Reviewed", ["review"]],
  ["Merged", ["approve-merge", "merge"]],
  ["Done", ["+checks-on-main"]],
];

const REOPENED = {
  round: 2,
  startedAt: minutesAgo(9),
  reason: "Links into an exported note no longer open.",
};
const FIRST_ROUND = {
  round: 1,
  startedAt: minutesAgo(180),
  end: "completed" as const,
  states: madeUpStates("ooo oo f-", THREE_STATES, FAILED_ON_MAIN),
};

export const STATES_STATES = [
  [
    "states-queued",
    stateOf(
      "States: queued",
      taskAt("t-state1", 0, {
        status: "queued",
        statusSince: minutesAgo(3),
        visits: {},
        position: { scopes: [], phase: "stage" },
        states: madeUpStates("--- -- --"),
      }),
      9,
    ),
  ],
  [
    "states-early",
    stateOf(
      "States: running before the first",
      taskAt("t-state2", 2, { states: madeUpStates("--- -- --") }),
      7,
    ),
  ],
  [
    "states-running",
    stateOf(
      "States: running in the first",
      taskAt("t-state3", 6, { states: madeUpStates("or- -- --") }),
      3,
    ),
  ],
  [
    "states-waiting",
    stateOf(
      "States: one reached, waiting on a person",
      waitingAt("t-state4", madeUpStates("ooo w- --")),
      1,
    ),
  ],
  [
    "states-failed-after",
    stateOf(
      "States: failed after the task ended",
      taskAt("t-state5", 9, {
        ...COMPLETED,
        states: madeUpStates("ooo oo f-", THREE_STATES, FAILED_ON_MAIN),
      }),
      0,
    ),
  ],
  [
    "states-reopened",
    stateOf(
      "States: opened again by a failed check",
      taskAt("t-state6", 6, {
        states: madeUpStates("or- -- --"),
        rounds: [
          FIRST_ROUND,
          {
            ...REOPENED,
            check: {
              name: "checks-on-main",
              url: "https://example.org/example-org/storefront/runs/7",
            },
          },
        ],
      }),
      3,
    ),
  ],
  [
    "states-third-round",
    stateOf(
      "States: opened again twice, by a person",
      taskAt("t-state7", 6, {
        states: madeUpStates("or- -- --"),
        rounds: [
          FIRST_ROUND,
          {
            ...REOPENED,
            startedAt: minutesAgo(90),
            end: "failed",
            states: madeUpStates("of- -- --"),
          },
          { ...REOPENED, round: 3 },
        ],
      }),
      3,
    ),
  ],
  [
    "states-all",
    stateOf(
      "States: every one reached",
      taskAt("t-state8", 9, {
        ...COMPLETED,
        states: madeUpStates("ooo oo oo"),
      }),
      0,
    ),
  ],
  [
    "states-long",
    stateOf(
      "States: long names",
      waitingAt("t-state9", madeUpStates("ooo w- -", LONG)),
      1,
    ),
  ],
  [
    "states-one",
    stateOf(
      "States: only one",
      taskAt("t-state10", 6, {
        states: madeUpStates("or-", THREE_STATES.slice(0, 1)),
      }),
      3,
    ),
  ],
  [
    "states-six",
    stateOf(
      "States: six",
      waitingAt("t-state11", madeUpStates("oo o oo o w- -", SIX)),
      1,
    ),
  ],
] as const;
