/**
 * Made-up answers for a task whose page gives a person's commands: what the session may do with
 * the task, and what the server does with the command. Every name is made up.
 */
import {
  type Acted,
  type Refused,
  type Session,
  SESSION_PATH,
  TASK_RIGHTS_PATH,
  type TaskRights,
} from "../../../../src/app/act.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct } from "../bench.ts";
import { FAILED, HELD, type Made, made, RUNNING, STATES } from "./seed.ts";

export const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};
export const DELEGATE: Session = {
  acts: { kind: "delegate", name: "foreman-bot" },
  token: "made-up",
};

export const ALL: TaskRights = { person: { may: true }, accept: { may: true } };
/** A delegate the machine config lets accept a change of this factory, and nothing else. */
export const ACCEPT_ONLY: TaskRights = {
  person: {
    may: false,
    reason:
      'this control room acts as the delegate "foreman-bot", and cancelling, retrying, resolving and writing to a task are a person\'s commands: run them in your own terminal',
  },
  accept: { may: true },
};

type View = typeof FAILED;

/** A task on a server that says what the page's session may do with it. */
export const commanding = (
  from: Made,
  view: View,
  session: Session,
  rights: TaskRights,
  act?: MadeUpAct,
): Made & { readonly act?: MadeUpAct } => ({
  at: from.at,
  answers: new Map<string, object>([
    ...from.answers,
    [SESSION_PATH, session],
    [`${TASK_RIGHTS_PATH}/${view.id}`, rights],
  ]),
  ...(act !== undefined && { act }),
});

/** What the server says of a command it took, and what it answers for the task from then on. */
export const taken = (view: View, runnerAlive = true): MadeUpAct => ({
  status: 200,
  says: {
    task: { id: view.id, factory: view.factory.id, status: view.status },
    runnerAlive,
  } satisfies Acted,
  after: {
    task: view.id,
    answers: made(view).answers,
  },
});

/** The held task once the change is accepted: it goes on where it was. */
const ACCEPTED: View = { ...HELD, holds: [] };
/** The held task once it is cancelled. */
const STOPPED: View = {
  ...HELD,
  holds: [],
  status: "cancelled",
  statusSince: minutesAgo(0),
  finishedAt: minutesAgo(0),
};
/** The failed task once it is retried: it runs its stage again. */
const { finishedAt: _ended, failureReason: _why, ...UNFAILED } = FAILED;
const RETRIED: View = {
  ...UNFAILED,
  status: "running",
  statusSince: minutesAgo(0),
};
/** The failed task once it is marked resolved. */
const SETTLED: View = {
  ...FAILED,
  resolved: {
    note: "Fixed by hand: the test read a clock that the job does not have.",
    by: "human",
    at: minutesAgo(0),
    actor: { kind: "person", name: "sam", via: "control-room" },
  },
  stepIns: 1,
  finishedByHand: { at: minutesAgo(0) },
};

const NOT_FAILED: Refused = {
  error: `task ${FAILED.id} is running; only a failed task can be retried`,
  command: `ofs retry ${FAILED.id}`,
};
const NOT_GIVEN: Refused = {
  error: "the command could not be given; it says why in a terminal",
  command: `ofs accept ${HELD.id}`,
};

/** The running task once it is cancelled. */
const RUN_STOPPED: View = {
  ...RUNNING,
  status: "cancelled",
  statusSince: minutesAgo(0),
  finishedAt: minutesAgo(0),
};

export const COMMAND_STATES = {
  running: commanding(STATES.running, RUNNING, PERSON, ALL, taken(RUN_STOPPED)),
  runningDelegate: commanding(STATES.running, RUNNING, DELEGATE, ACCEPT_ONLY),
  // The retry is taken and the task fails at once again: the page shows it failed, as before.
  failedAgain: commanding(STATES.failed, FAILED, PERSON, ALL, taken(FAILED)),
  held: commanding(STATES.held, HELD, PERSON, ALL, taken(ACCEPTED)),
  heldNoRunner: commanding(
    STATES.held,
    HELD,
    PERSON,
    ALL,
    taken(ACCEPTED, false),
  ),
  heldCancel: commanding(STATES.held, HELD, PERSON, ALL, taken(STOPPED)),
  heldDelegate: commanding(STATES.held, HELD, DELEGATE, ACCEPT_ONLY),
  heldSending: commanding(STATES.held, HELD, PERSON, ALL, { status: "never" }),
  heldRefused: commanding(STATES.held, HELD, PERSON, ALL, {
    status: 500,
    says: NOT_GIVEN,
  }),
  failed: commanding(STATES.failed, FAILED, PERSON, ALL, taken(RETRIED)),
  failedResolve: commanding(STATES.failed, FAILED, PERSON, ALL, taken(SETTLED)),
  failedDelegate: commanding(STATES.failed, FAILED, DELEGATE, ACCEPT_ONLY),
  // Somebody retried it first: the server says so, and from then on that the task runs.
  failedTooLate: commanding(STATES.failed, FAILED, PERSON, ALL, {
    status: 409,
    says: NOT_FAILED,
    after: {
      task: FAILED.id,
      answers: made(RETRIED).answers,
    },
  }),
} as const;
