/**
 * Made-up answers for a runner that is started and stopped from the Dashboard: who the page acts
 * as, what the server says of the runner, and what it does with the command. Every name is made up.
 */
import {
  type Refused,
  RUNNER_PATH,
  type RunnerActed,
  type Session,
  SESSION_PATH,
} from "../../../../src/app/act.ts";
import type { OverviewResponse } from "../../../../src/ui/server/api-types.ts";
import type { RunnerResponse } from "../../../../src/ui/server/api/runner-types.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { NOTHING_WAITING, RUNNER_NOT_RUNNING } from "./seed.ts";

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};
const DELEGATE: Session = {
  acts: { kind: "delegate", name: "foreman-bot" },
  token: "made-up",
};
const READER: Session = {
  acts: {
    kind: "none",
    reason:
      "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine",
  },
};

const PID = 48213;
const NONE: RunnerResponse = {
  now: RUNNER_NOT_RUNNING.now,
  home: ".ofs",
  alive: false,
  running: 0,
  limit: 4,
  serves: false,
};
const ALIVE: RunnerResponse = {
  now: NOTHING_WAITING.now,
  home: ".ofs",
  alive: true,
  pid: PID,
  startedAt: NOTHING_WAITING.now,
  running: 2,
  limit: 4,
  serves: false,
};

const state = (
  name: string,
  overview: OverviewResponse,
  session: Session,
  runner: RunnerResponse,
  act?: MadeUpAct,
): PageState => ({
  name,
  overview,
  answers: new Map<string, object>([
    [SESSION_PATH, session],
    [RUNNER_PATH, runner],
  ]),
  ...(act !== undefined && { act }),
});

/** What the server answers once it took a command: the runner as it is then, on every read. */
const then = (
  says: RunnerActed,
  overview: OverviewResponse,
  runner: RunnerResponse,
): MadeUpAct => ({
  status: 200,
  says,
  after: {
    task: "",
    answers: new Map<string, object>([
      ["/api/overview", overview],
      [RUNNER_PATH, runner],
    ]),
  },
});

const STARTED = then(
  { act: "start", outcome: "started", pid: PID },
  {
    ...RUNNER_NOT_RUNNING,
    machine: { slotsUsed: 0, limit: 4, runtimeAlive: true },
  },
  { ...ALIVE, running: 0 },
);
const ASKED = then(
  { act: "drain", outcome: "asked", pid: PID, steps: 2 },
  NOTHING_WAITING,
  { ...ALIVE, stopping: "after-steps" },
);
const STOPPING_STARTS_NONE = {
  status: 409,
  says: {
    error: `the runner (pid ${PID}) is stopping; start one when it has stopped`,
    command: "ofs start",
  } satisfies Refused,
} satisfies MadeUpAct;

export const RUNNER_STATES: [string, PageState][] = [
  [
    "runner-start",
    state(
      "Runner not running, a person may start it",
      RUNNER_NOT_RUNNING,
      PERSON,
      NONE,
      STARTED,
    ),
  ],
  [
    "runner-starting",
    state("Runner starting", RUNNER_NOT_RUNNING, PERSON, NONE, {
      status: "never",
    }),
  ],
  [
    "runner-start-refused",
    state(
      "Runner not started: the server refused",
      RUNNER_NOT_RUNNING,
      PERSON,
      NONE,
      STOPPING_STARTS_NONE,
    ),
  ],
  [
    "runner-start-delegate",
    state(
      "Runner not running, a delegate gets the command",
      RUNNER_NOT_RUNNING,
      DELEGATE,
      NONE,
    ),
  ],
  [
    "runner-stop",
    state(
      "Runner running, a person may stop it",
      NOTHING_WAITING,
      PERSON,
      ALIVE,
      ASKED,
    ),
  ],
  [
    "runner-stop-serves",
    state(
      "Runner running, and it serves this page",
      NOTHING_WAITING,
      PERSON,
      { ...ALIVE, serves: true },
      ASKED,
    ),
  ],
  [
    "runner-stopping",
    state(
      "Runner stopping after its running steps",
      NOTHING_WAITING,
      PERSON,
      { ...ALIVE, stopping: "after-steps" },
      then(
        { act: "stop", outcome: "asked", pid: PID, steps: 2 },
        NOTHING_WAITING,
        { ...ALIVE, stopping: "now" },
      ),
    ),
  ],
  [
    "runner-quitting",
    state("Runner stopping at once", NOTHING_WAITING, PERSON, {
      ...ALIVE,
      stopping: "now",
    }),
  ],
  [
    "runner-stop-read-only",
    state(
      "Runner running, a server that only reads gives the commands",
      NOTHING_WAITING,
      READER,
      ALIVE,
    ),
  ],
];
