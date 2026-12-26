/**
 * Made-up answers for a failed task that is retried from its row, and for a card whose counts are
 * those of the Tasks page's lists and not of the statuses alone. Every name is made up.
 */
import {
  type Acted,
  type Refused,
  rightsWith,
  type Session,
  SESSION_PATH,
  TASK_RIGHTS_PATH,
  type TaskRights,
} from "../../../../src/app/act.ts";
import { madeUpCard } from "../../data/made-up.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { ALL, DELEGATE, PERSON } from "../task/seed-commands.ts";
import { NOTHING_WAITING, ONE_OF_EACH } from "./seed.ts";

const [FAILED] = ONE_OF_EACH.failed;
const ID = FAILED?.id ?? "";

const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";
const READER: Session = { acts: { kind: "none", reason: READ_ONLY } };

/** The overview once the task runs again: no failed task is in it. */
const RETRIED = {
  task: ID,
  answers: new Map<string, object>([
    ["/api/overview", { ...ONE_OF_EACH, failed: [] }],
  ]),
};

const TAKEN: MadeUpAct = {
  status: 200,
  says: {
    task: { id: ID, factory: FAILED?.factory.id ?? "", status: "queued" },
    runnerAlive: true,
  } satisfies Acted,
  after: RETRIED,
};

/** Somebody retried it first: the server says so, and from then on that the task runs. */
const TOO_LATE: MadeUpAct = {
  status: 409,
  says: {
    error: `only a failed or cancelled task can be retried (task ${ID} is running)`,
    command: `ofs retry ${ID}`,
  } satisfies Refused,
  after: RETRIED,
};

const retrying = (
  name: string,
  session: Session,
  rights: TaskRights,
  act?: MadeUpAct,
): PageState => ({
  name,
  overview: ONE_OF_EACH,
  answers: new Map<string, object>([
    [SESSION_PATH, session],
    [`${TASK_RIGHTS_PATH}/${ID}`, rights],
  ]),
  ...(act !== undefined && { act }),
});

/** Fifteen failed and a person landed each; a gate is answered, and a command waits to run again. */
const AS_LISTED = {
  ...NOTHING_WAITING,
  factories: [
    madeUpCard("storefront", 0, {
      counts: {
        queued: 1,
        running: 2,
        waiting_gate: 2,
        waiting_retry: 1,
        completed: 48,
        failed: 15,
        cancelled: 3,
      },
      listed: {
        waiting: ["t-wait1"],
        answered: ["t-wait2"],
        running: ["t-run1"],
        paused: [],
        retrying: ["t-again1"],
        limits: [],
        queued: 1,
        blocked: 1,
        held: 1,
        failed: 0,
      },
      openGates: 1,
      completedWeek: 24,
    }),
  ],
};

export const ACTING_STATES: [string, PageState][] = [
  [
    "retry",
    retrying("A failed task, a person may retry it", PERSON, ALL, TAKEN),
  ],
  [
    "retry-delegate",
    retrying("A failed task, a delegate may retry it", DELEGATE, ALL, TAKEN),
  ],
  [
    "retry-read-only",
    retrying(
      "A failed task, a server that only reads gives the command",
      READER,
      rightsWith(() => ({ may: false, reason: READ_ONLY })),
    ),
  ],
  [
    "retry-too-late",
    retrying(
      "A failed task that somebody retried first",
      PERSON,
      ALL,
      TOO_LATE,
    ),
  ],
  ["as-listed", { name: "Counts as the lists have them", overview: AS_LISTED }],
];
