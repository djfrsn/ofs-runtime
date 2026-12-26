/**
 * Made-up answers for a task whose page gives a person's commands: what the session may do with
 * the task, and what the server does with the command. Every name is made up.
 */
import {
  type Acted,
  type Refused,
  type Right,
  rightsWith,
  type Session,
  SESSION_PATH,
  TASK_RIGHTS_PATH,
  type TaskRights,
} from "../../../../src/app/act.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct } from "../bench.ts";
import {
  CANCELLED,
  FAILED,
  HELD,
  type Made,
  made,
  RUNNING,
  STATES,
} from "./seed.ts";

export const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};
export const DELEGATE: Session = {
  acts: { kind: "delegate", name: "foreman-bot" },
  token: "made-up",
};

export const ALL = rightsWith(() => ({ may: true }));

/** The sentence `ofs <command> --as foreman-bot` is refused with, where no rule gives it that. */
const noRuleFor = (command: string, action: string): Right => ({
  may: false,
  reason: `refusing to ${action} as foreman-bot: no rule of delegate "foreman-bot" gives it ${command} in factory storefront. The rule that would allow it, which a person declares in config.yaml (docs/config.md): delegates.foreman-bot.commands: [{ factory: storefront, commands: [${command}] }].`,
});
const NO_RESOLVE = noRuleFor("resolve", "resolve a task");
/** A delegate the machine config gives nothing for this factory's tasks: it may start and rename. */
export const NO_RULE: TaskRights = {
  cancel: noRuleFor("cancel", "cancel a task"),
  pause: noRuleFor("pause", "pause a task"),
  stop: noRuleFor("stop", "stop a task"),
  resume: noRuleFor("resume", "resume a task"),
  retry: noRuleFor("retry", "retry a task"),
  reopen: noRuleFor("reopen", "reopen a task"),
  resolve: NO_RESOLVE,
  confirm: NO_RESOLVE,
  refuse: NO_RESOLVE,
  say: noRuleFor("say", "write to a task"),
  rename: { may: true },
  accept: {
    may: false,
    reason:
      'delegate "foreman-bot" has no `accept` entry for factory storefront (a person declares it under `delegates` in config.yaml, see docs/config.md)',
  },
};
/** A delegate the machine config lets accept a change of this factory, and nothing else. */
export const ACCEPT_ONLY: TaskRights = { ...NO_RULE, accept: { may: true } };
/** A delegate the machine config gives the commands for this factory, and no accepting. */
const COMMANDS_ONLY: TaskRights = { ...ALL, accept: NO_RULE.accept };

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

/** The held task, which runs on older files, once it is moved to the present ones. */
const { factoryNow: PRESENT, ...UNMOVED } = HELD;
const ACCEPTED: View = {
  ...UNMOVED,
  ...(PRESENT !== undefined && { factoryDigest: PRESENT }),
};
/** The held task once it is cancelled. */
const STOPPED: View = {
  ...UNMOVED,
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
/** The cancelled task once it is retried: it goes on in the visit it was cancelled in. */
const { finishedAt: _stopped, ...UNCANCELLED } = CANCELLED;
const TAKEN_UP: View = {
  ...UNCANCELLED,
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
  error: `only a failed or cancelled task can be retried (task ${FAILED.id} is running)`,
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

/** The running task once it has another name. */
const RENAMED: View = { ...RUNNING, name: "Search index, rebuilt" };
/** What the runtime says of a name that is too long. */
const NOT_A_NAME: Refused = {
  error: "a name is at most 100 characters, and this one has 104",
  command: `ofs rename ${RUNNING.id} 'Search index'`,
};

export const COMMAND_STATES = {
  renamed: commanding(STATES.running, RUNNING, PERSON, ALL, taken(RENAMED)),
  renameRefused: commanding(STATES.running, RUNNING, PERSON, ALL, {
    status: 422,
    says: NOT_A_NAME,
  }),
  running: commanding(STATES.running, RUNNING, PERSON, ALL, taken(RUN_STOPPED)),
  runningDelegate: commanding(STATES.running, RUNNING, DELEGATE, ACCEPT_ONLY),
  runningGiven: commanding(
    STATES.running,
    RUNNING,
    DELEGATE,
    COMMANDS_ONLY,
    taken(RUN_STOPPED),
  ),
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
  failedGiven: commanding(
    STATES.failed,
    FAILED,
    DELEGATE,
    COMMANDS_ONLY,
    taken(RETRIED),
  ),
  cancelled: commanding(
    STATES.cancelled,
    CANCELLED,
    PERSON,
    ALL,
    taken(TAKEN_UP),
  ),
  cancelledDelegate: commanding(
    STATES.cancelled,
    CANCELLED,
    DELEGATE,
    ACCEPT_ONLY,
  ),
  cancelledGiven: commanding(
    STATES.cancelled,
    CANCELLED,
    DELEGATE,
    COMMANDS_ONLY,
    taken(TAKEN_UP),
  ),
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
