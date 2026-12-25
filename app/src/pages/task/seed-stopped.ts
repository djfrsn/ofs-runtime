/**
 * Made-up answers for a task of a factory that declares checkpoints: one that runs to a checkpoint,
 * and one that stopped there, for each kind of session. Every name is made up.
 */
import {
  type Answered,
  GATE_RIGHTS_PATH,
  type GateRights,
  type Refused,
  type Session,
  SESSION_PATH,
} from "../../../../src/app/act.ts";
import type {
  RunUntilResponse,
  TaskCheckpointsResponse,
} from "../../../../src/ui/server/api/checkpoint-types.ts";
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct, PageBench } from "../bench.ts";
import {
  answer,
  DONE_VISITS,
  type Made,
  made,
  planGate,
  RUNNING,
  taskPath,
  visit,
  WAITING,
} from "./seed.ts";

const STOP = "g-stop1";
const ANSWERS = ["continue", "iterate"];

const checkpointsPath = (id: string) => `/api/task/${id}/checkpoints`;

/** What the factory declares: one after its tests, one after its review and the gate there. */
const CHECKPOINTS = [
  { name: "built", stage: "unit-tests" },
  { name: "reviewed", stage: "review" },
];

/** What the runtime writes at its gate there. */
const ASKED = [
  "The task ran to checkpoint reviewed and stopped after stage review, because of the answer approve at gate approve-plan (g-plan1). This gate was opened by the runtime.",
  "",
  "What each answer does:",
  "- continue: the task goes on, as far as --to says; without --to it goes on to the next gate that opens.",
  "- iterate: stage review runs again with your note (--text), and the task stops here again.",
].join("\n");

const [ship] = WAITING.openGates;
if (ship === undefined) throw new Error("the made-up task has no gate");

/** The gate `ship`, which the answer at `approve-plan` approved ahead. */
const AHEAD = {
  ...planGate,
  id: "g-ship1",
  stage: "review",
  gate: "ship",
  question: ship.question,
  openedAt: minutesAgo(12),
  answeredAt: minutesAgo(12),
  choice: "approve",
};

/** The task that ran to `reviewed` and waits there. */
const AT_CHECKPOINT = {
  ...WAITING,
  id: "t-stop2",
  answeredGates: [planGate, AHEAD],
  openGates: [
    {
      ...ship,
      id: STOP,
      taskId: "t-stop2",
      gate: "run-to",
      question: ASKED,
      presented: "",
      answers: ANSWERS,
      answerCommands: ANSWERS.map((one) => `ofs answer ${STOP} ${one}`),
    },
  ],
};

const RUN_TO = { to: "reviewed", gate: "approve-plan" };

const SAID: TaskCheckpointsResponse = {
  checkpoints: CHECKPOINTS,
  runTo: RUN_TO,
  preApproved: [
    {
      gateId: "g-ship1",
      gate: "ship",
      stage: "review",
      byGate: "approve-plan",
      byGateId: "g-plan1",
      answerEvent: "e-plan-answer",
      to: "reviewed",
      at: minutesAgo(12),
    },
  ],
  reached: [
    {
      checkpoint: "built",
      stage: "unit-tests",
      stopped: false,
      to: "reviewed",
      sinceGate: "approve-plan",
      at: minutesAgo(27),
    },
    {
      checkpoint: "reviewed",
      stage: "review",
      stopped: true,
      to: "reviewed",
      sinceGate: "approve-plan",
      at: minutesAgo(12),
    },
  ],
  stop: {
    gateId: STOP,
    checkpoint: "reviewed",
    stage: "review",
    sinceGate: "approve-plan",
    stoppedAt: minutesAgo(12),
    stagesRun: ["implement", "unit-tests", "review"],
    filesChanged: 5,
    checks: { passed: 2, total: 2 },
    cost: madeUpCost(1.46),
    targets: ["next", "pull-request"],
    ahead: [{ name: "deliver", kind: "stage" }],
  },
};

const DELIVER = { name: "deliver", kind: "stage" } as const;

/** How far each answer at the stop sends the task, for the form with every one of them. */
const WAYS: RunUntilResponse = {
  gate: "run-to",
  answers: [
    {
      choice: "continue",
      without: { steps: [{ ...DELIVER, does: "runs" }] },
      targets: [
        { to: "next", kind: "next", steps: [{ ...DELIVER, does: "stops" }] },
        {
          to: "pull-request",
          kind: "end",
          steps: [
            { ...DELIVER, does: "runs" },
            { name: "pull-request", kind: "checkpoint", does: "stops" },
          ],
        },
      ],
    },
    {
      choice: "iterate",
      without: {
        standing: "reviewed",
        steps: [
          { name: "review", kind: "stage", does: "runs" },
          { name: "reviewed", kind: "checkpoint", does: "stops" },
        ],
      },
      targets: [],
    },
  ],
};

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};

const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";

/** The task at its checkpoint, on a server that says who the page acts as there. */
const stopped = (
  session: Session,
  rights: GateRights,
  act?: MadeUpAct,
): Made & { readonly act?: MadeUpAct } => {
  const { at, answers } = made(AT_CHECKPOINT);
  return {
    at,
    answers: new Map<string, object>([
      ...answers,
      [checkpointsPath(AT_CHECKPOINT.id), SAID],
      [SESSION_PATH, session],
      [`${GATE_RIGHTS_PATH}/${STOP}`, rights],
      [`/api/gate/${STOP}/run-until`, WAYS],
    ]),
    ...(act !== undefined && { act }),
  };
};

/** The same task while a delegate says that it is at the gate. */
function lookedAt(): Made {
  const { at, answers } = stopped(PERSON, EVERY_ANSWER);
  const openGates = AT_CHECKPOINT.openGates.map((one) => ({
    ...one,
    note: {
      by: "sam",
      delegate: "foreman-bot",
      text: "Reading the review before anybody continues.",
      at: minutesAgo(2),
      stale: false,
    },
  }));
  return {
    at,
    answers: new Map([
      ...answers,
      [taskPath(AT_CHECKPOINT.id), answer({ ...AT_CHECKPOINT, openGates })],
    ]),
  };
}

const EVERY_ANSWER: GateRights = { may: true, choices: ANSWERS };

const TAKEN: Answered = {
  gate: { id: STOP, taskId: AT_CHECKPOINT.id },
  runnerAlive: true,
};

const REFUSED: Refused = {
  error: "the answer could not be recorded; the command says why in a terminal",
  command: `ofs answer ${STOP} continue --to pull-request`,
};

/** The same task once it was told to go on: it is at the stage after the checkpoint. */
const { stop: _, ...PAST } = SAID;
const WENT_ON = new Map<string, object>([
  [
    taskPath(AT_CHECKPOINT.id),
    answer({
      ...AT_CHECKPOINT,
      status: "running",
      statusSince: minutesAgo(0),
      openGates: [],
      answeredGates: [
        planGate,
        AHEAD,
        {
          ...planGate,
          id: STOP,
          stage: "review",
          gate: "run-to",
          question: ASKED,
          openedAt: minutesAgo(12),
          answeredAt: minutesAgo(0),
          choice: "continue",
          actor: { kind: "person", name: "sam", via: "control-room" },
        },
      ],
      stageVisits: [
        ...AT_CHECKPOINT.stageVisits,
        visit("deliver", 0, undefined, { turns: 1 }),
      ],
      stage: "deliver",
      position: { scopes: [], phase: "stage", stage: "deliver" },
      visits: { ...AT_CHECKPOINT.visits, deliver: 1 },
    }),
  ],
  [
    checkpointsPath(AT_CHECKPOINT.id),
    { ...PAST, runTo: { to: "pull-request", gate: "run-to" } },
  ],
]);

/** A task on its way: nothing reached yet. */
const ON_ITS_WAY = {
  ...RUNNING,
  id: "t-run2",
  stageVisits: [...DONE_VISITS.slice(0, 1), visit("implement", 8, undefined)],
};
const running = made(ON_ITS_WAY);

export const STOPPED_STATES: PageBench = new Map([
  [
    "at-checkpoint",
    {
      name: "Stopped at a checkpoint",
      ...stopped(PERSON, EVERY_ANSWER, {
        status: 200,
        says: TAKEN,
        after: { task: AT_CHECKPOINT.id, answers: WENT_ON },
      }),
    },
  ],
  [
    "at-checkpoint-read-only",
    {
      name: "Stopped at a checkpoint: read only",
      ...stopped(
        { acts: { kind: "none", reason: READ_ONLY } },
        { may: false, reason: READ_ONLY },
      ),
    },
  ],
  [
    "at-checkpoint-delegate",
    {
      name: "Stopped at a checkpoint: as a delegate",
      ...stopped(
        { acts: { kind: "delegate", name: "foreman-bot" }, token: "made-up" },
        { may: true, choices: ["continue"] },
      ),
    },
  ],
  [
    "at-checkpoint-looked-at",
    {
      name: "Stopped at a checkpoint: a delegate is at it",
      ...lookedAt(),
    },
  ],
  [
    "at-checkpoint-refused",
    {
      name: "Stopped at a checkpoint: an answer the server refuses",
      ...stopped(PERSON, EVERY_ANSWER, { status: 500, says: REFUSED }),
    },
  ],
  [
    "running-to-checkpoint",
    {
      name: "Running to a checkpoint",
      at: running.at,
      answers: new Map<string, object>([
        ...running.answers,
        [
          checkpointsPath(ON_ITS_WAY.id),
          {
            checkpoints: CHECKPOINTS,
            runTo: RUN_TO,
            preApproved: [],
            reached: [],
          } satisfies TaskCheckpointsResponse,
        ],
      ]),
    },
  ],
]);
