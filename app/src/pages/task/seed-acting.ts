/**
 * Made-up answers for a gate that is answered from the page: who the page acts as, what that
 * session may do at the gate, and what the server does with the answer. Every name is made up.
 */
import {
  type Answered,
  GATE_RIGHTS_PATH,
  type GateRights,
  type Refused,
  rightsWith,
  type Session,
  SESSION_PATH,
  TASK_RIGHTS_PATH,
  type TaskRights,
} from "../../../../src/app/act.ts";
import type { RunUntilResponse } from "../../../../src/ui/server/api/checkpoint-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { blockedPath } from "./blocked.tsx";
import type { MadeUpAct } from "../bench.ts";
import { ALL, NO_RULE } from "./seed-commands.ts";
import {
  answer,
  type Made,
  planGate,
  STATES,
  taskPath,
  visit,
  WAITING,
} from "./seed.ts";

const [gate] = WAITING.openGates;
const GATE = gate?.id ?? "";
const RIGHTS_PATH = `${GATE_RIGHTS_PATH}/${GATE}`;

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};

const DELEGATE: Session = {
  acts: { kind: "delegate", name: "foreman-bot" },
  token: "made-up",
};

const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";

/**
 * How far an answer at the gate sends the task: `approve` goes on to `deliver`, the last stage,
 * which opens the pull request; `reject` ends the task.
 */
const WAYS: RunUntilResponse = {
  gate: gate?.gate ?? "",
  answers: [
    {
      choice: "approve",
      without: { steps: [{ name: "deliver", kind: "stage", does: "runs" }] },
      targets: [
        {
          to: "next",
          kind: "next",
          steps: [{ name: "deliver", kind: "stage", does: "stops" }],
        },
        {
          to: "pull-request",
          kind: "end",
          steps: [
            { name: "deliver", kind: "stage", does: "runs" },
            { name: "pull-request", kind: "checkpoint", does: "stops" },
          ],
        },
      ],
    },
    { choice: "reject", ends: true, targets: [] },
  ],
};

/** What the same session may do with the task: a person all of it, anybody else nothing. */
const taskRightsOf = ({ acts }: Session): TaskRights =>
  acts.kind === "none"
    ? rightsWith(() => ({ may: false, reason: acts.reason }))
    : acts.kind === "person"
      ? ALL
      : NO_RULE;

/** The task that waits at its gate, on a server that says who the page acts as there. */
const acting = (
  session: Session,
  rights: GateRights,
  act?: MadeUpAct,
): Made & { readonly act?: MadeUpAct } => ({
  at: STATES.waiting.at,
  answers: new Map<string, object>([
    ...STATES.waiting.answers,
    [SESSION_PATH, session],
    [RIGHTS_PATH, rights],
    [`${TASK_RIGHTS_PATH}/${WAITING.id}`, taskRightsOf(session)],
    [`/api/gate/${GATE}/run-until`, WAYS],
  ]),
  ...(act !== undefined && { act }),
});

const EVERY_ANSWER: GateRights = { may: true, choices: gate?.answers ?? null };

/** The same task once its gate is answered, with these words: it goes on at the stage after it. */
const answered = (text?: string, begun = true) =>
  answer({
    ...WAITING,
    status: "running",
    statusSince: minutesAgo(0),
    openGates: [],
    answeredGates: [
      planGate,
      {
        ...planGate,
        id: GATE,
        stage: "review",
        gate: "ship",
        question: gate?.question ?? "",
        openedAt: minutesAgo(12),
        answeredAt: minutesAgo(0),
        choice: "approve",
        ...(text !== undefined && { text }),
        actor: { kind: "person", name: "sam", via: "control-room" },
      },
    ],
    ...(begun && {
      stageVisits: [
        ...WAITING.stageVisits,
        visit("deliver", 0, undefined, { turns: 1 }),
      ],
      stage: "deliver",
      position: { scopes: [], phase: "stage", stage: "deliver" },
      visits: { ...WAITING.visits, deliver: 1 },
    }),
  });
const ANSWERED = answered();

const NOTE = `Keep it to the index. The search page can wait: it has its own cache.

Two things I care about:

- The old index is there until the new one is whole.
- A build that fails says so in the morning.`;

/** Its gate was answered with a note, and the next stage begins once the server is told of anything. */
function noted(): Made & { readonly act: MadeUpAct } {
  const { at, answers } = acting(PERSON, EVERY_ANSWER);
  return {
    at,
    answers: new Map<string, object>([
      ...answers,
      [taskPath(WAITING.id), answered(NOTE, false)],
    ]),
    act: {
      status: 200,
      after: {
        task: WAITING.id,
        answers: new Map<string, object>([
          [taskPath(WAITING.id), answered(NOTE)],
        ]),
      },
    },
  };
}

const TAKEN: Answered = {
  gate: { id: GATE, taskId: WAITING.id },
  runnerAlive: true,
};

const REFUSED: Refused = {
  error: "the answer could not be recorded; the command says why in a terminal",
  command: `ofs answer ${GATE} approve`,
};

/** Somebody else answered first: the server says so, and from then on that the gate is answered. */
const TOO_LATE: Refused = {
  error: `gate ${GATE} was already answered`,
  command: `ofs answer ${GATE} approve`,
};

/** The answer that sends the task back may change its criteria; the other may not. */
const WITH_CRITERIA: GateRights = {
  may: true,
  choices: gate?.answers ?? null,
  criteria: {
    list: [
      { id: "AC1", text: "Given two indexes, the swap is atomic." },
      { id: "AC2", text: "Given a failed swap, the old index still answers." },
    ],
    with: ["reject"],
  },
};

/** The task with other gates open, on a server where a person may answer each. */
export function withGates(
  openGates: typeof WAITING.openGates,
  {
    asked = [],
    rights = EVERY_ANSWER,
  }: {
    /** The gates the worker asked for itself. */
    readonly asked?: readonly string[];
    readonly rights?: GateRights;
  } = {},
): Made {
  const { at, answers } = acting(PERSON, rights);
  return {
    at,
    answers: new Map<string, object>([
      ...answers,
      ...openGates.map(
        ({ id }) => [`${GATE_RIGHTS_PATH}/${id}`, rights] as const,
      ),
      [blockedPath(WAITING.id), { gates: [...asked] }],
      [taskPath(WAITING.id), answer({ ...WAITING, openGates })],
    ]),
  };
}

/** A second question, asked after the first. */
const TWO_GATES = WAITING.openGates.flatMap((one) => [
  {
    ...one,
    id: "g-docs1",
    gate: "docs",
    question: "Do the docs say enough about the nightly job?",
    presented: "",
    openedAt: minutesAgo(4),
    answerCommands: ["ofs answer g-docs1 approve", "ofs answer g-docs1 reject"],
  },
  one,
]);

/** The worker stopped in the middle of its work to ask: nothing is presented, and any words answer. */
export const NEEDS_DECISION = WAITING.openGates.map(
  ({ answers: _any, ...one }) => ({
    ...one,
    stage: "implement",
    gate: "blocked",
    question:
      "Which index should the nightly job build from: `orders` or `orders_archive`?\n\nI recommend `orders`: the archive has no rows of this week. I have written the job, and only its source is open.",
    presented: "",
    answerCommands: [`ofs answer ${one.id} --text "<your answer>"`],
  }),
);

/** The gate while a delegate says that it is at it. */
const LOOKED_AT = WAITING.openGates.map((one) => ({
  ...one,
  note: {
    by: "sam",
    delegate: "foreman-bot",
    text: "Reading the diff against the plan.",
    at: minutesAgo(2),
    stale: false,
  },
}));

/** The task while its worker waits for the answer to what it asked. */
export const needing = (gates: typeof NEEDS_DECISION) =>
  withGates(gates, {
    asked: gates.map(({ id }) => id),
    rights: { may: true, choices: null },
  });

export const ACTING_STATES = {
  waiting: acting(PERSON, EVERY_ANSWER),
  twoGates: withGates(TWO_GATES),
  noted: noted(),
  lookedAt: withGates(LOOKED_AT),
  needsDecision: needing(NEEDS_DECISION),
  readOnly: acting(
    { acts: { kind: "none", reason: READ_ONLY } },
    { may: false, reason: READ_ONLY },
  ),
  delegate: acting(DELEGATE, { may: true, choices: ["approve"] }),
  criteria: acting(PERSON, WITH_CRITERIA, {
    status: 200,
    says: TAKEN,
    after: {
      task: WAITING.id,
      answers: new Map([[taskPath(WAITING.id), ANSWERED]]),
    },
  }),
  answering: acting(PERSON, EVERY_ANSWER, { status: "never" }),
  refused: acting(PERSON, EVERY_ANSWER, { status: 500, says: REFUSED }),
  tooLate: acting(PERSON, EVERY_ANSWER, {
    status: 409,
    says: TOO_LATE,
    after: {
      task: WAITING.id,
      answers: new Map([[taskPath(WAITING.id), ANSWERED]]),
    },
  }),
  answers: acting(PERSON, EVERY_ANSWER, {
    status: 200,
    says: TAKEN,
    after: {
      task: WAITING.id,
      answers: new Map([[taskPath(WAITING.id), ANSWERED]]),
    },
  }),
  noRunner: acting(PERSON, EVERY_ANSWER, {
    status: 200,
    says: { ...TAKEN, runnerAlive: false },
    after: {
      task: WAITING.id,
      answers: new Map([
        [
          taskPath(WAITING.id),
          answer({ ...ANSWERED.task, stageVisits: WAITING.stageVisits }),
        ],
      ]),
    },
  }),
} as const;
