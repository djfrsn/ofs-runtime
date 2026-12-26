/**
 * Made-up answers for the proposals that are tasks: one for each state such a proposal can be in,
 * the list with all of them, and what the server does with an answer. Every name is made up.
 */
import {
  type Answered,
  GATE_RIGHTS_PATH,
  type GateRights,
  type Refused,
  type Session,
  SESSION_PATH,
} from "../../../../src/app/act.ts";
import type { ImproveChangeResponse } from "../../../../src/ui/server/api/improve-change-types.ts";
import type { ImproveProposalRowView } from "../../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { FACTORY, path, report, row, state as seedState } from "./seed.ts";

const GATE = "g-7k2m9q";

const REQUEST =
  "Tell the implementer to run the tests of the files it changed before it says that it is done.\n\nThe check of the stage runs them too, but by then the turn is spent.";

const PROPOSED: ImproveChangeResponse["versions"][number] = {
  at: minutesAgo(9),
  kind: "factory",
  title: "Have the implementer run the tests before it finishes",
  finding:
    "Three tasks failed the check of their tests in the first round. Each time the implementer had said it was done without running them, and the next round only repaired the test.",
  request: REQUEST,
};

type Change = NonNullable<ImproveChangeResponse["change"]>;

const CHANGE: Change = {
  id: "t-c7h2ng",
  title: "Tell the implementer to run the tests",
  name: PROPOSED.title,
  status: "running",
  stage: "implement",
  createdAt: minutesAgo(4),
};

/** A proposal in one of its states, on a page of its own. */
function asked(
  id: string,
  state: ImproveProposalRowView["state"],
  other: Partial<ImproveChangeResponse> = {},
): ImproveChangeResponse {
  const { versions = [PROPOSED], change } = other;
  const last = versions.at(-1);
  const inList: NonNullable<ImproveProposalRowView["change"]> = {};
  if (last !== undefined) inList.kind = last.kind;
  if (change !== undefined) inList.task = change;
  return {
    now: minutesAgo(0),
    factory: FACTORY,
    proposal: row(id, {
      state,
      createdAt: minutesAgo(12),
      where: { kind: "none" },
      cost: "$0.1240",
      summary: last?.title ?? "",
      change: inList,
    }),
    problem: "check failed: tests",
    by: "sam",
    channel: "cli",
    interactive: true,
    startedBy: {
      kind: "manual",
      by: { kind: "person", name: "sam", via: "cli" },
    },
    task: {
      id,
      title: "Propose: check failed: tests",
      status: "waiting_gate",
      stage: "propose",
      createdAt: minutesAgo(12),
    },
    versions,
    answers: [],
    cases: [
      {
        eventId: "e-000041",
        taskId: "t-k3m9qa",
        title: "The basket has to say when an order arrives",
        name: "Show the delivery date in the basket",
        ticket: "SHOP-218",
        what: "check failed: tests at implement",
        shows: true,
      },
      {
        eventId: "e-000067",
        taskId: "t-p7wd2c",
        title: "Round prices to the currency's smallest unit",
        name: "Round prices to the currency's smallest unit",
        standIn: true,
        what: "check failed: tests at implement",
        shows: true,
      },
      {
        eventId: "e-000102",
        taskId: "t-x4hn8s",
        what: "check failed: tests at review",
        shows: false,
      },
    ],
    hiddenSignals: 0,
    ...other,
  };
}

const answer = (
  choice: string,
  minutes: number,
  text?: string,
): ImproveChangeResponse["answers"][number] => ({
  at: minutesAgo(minutes),
  by: "sam",
  channel: "control-room",
  choice,
  ...(text !== undefined && { text }),
});

const APPROVED = {
  answers: [answer("approve", 4)],
  approved: { at: minutesAgo(4), request: REQUEST, changed: false },
  change: CHANGE,
};
const NOTE = "Name the command that runs the tests.";

const WAITING = asked("t-w4it1n", "waiting", { gateId: GATE });
const AT_LIMIT = asked("t-l1m1ta", "waiting", {
  answers: [answer("send-back", 2, NOTE)],
});
const MACHINE = asked("t-m4ch1n", "waiting", {
  gateId: GATE,
  versions: [
    {
      at: minutesAgo(9),
      kind: "machine",
      title: "Sign in to the package registry again",
      finding:
        "Three tasks could not install their packages: the sign-in of this machine has expired.",
      request: "npm login --registry https://registry.example.com",
    },
  ],
});
const PROPOSING = asked("t-pr0p0s", "proposing", {
  versions: [],
  by: "runtime",
  channel: "poll",
  interactive: false,
  automation: "repeated-problems",
  startedBy: {
    kind: "trigger",
    automation: "repeated-problems",
    key: "p-1a2b3c4d-0123456789ab",
    loop: "repeated-problems",
  },
});
const SENT_BACK = asked("t-s3ntb4", "sent-back", {
  answers: [answer("send-back", 2, NOTE)],
});
const REJECTED = asked("t-r3j3ct", "rejected", {
  versions: [
    PROPOSED,
    { ...PROPOSED, at: minutesAgo(6), title: "Name the test command" },
  ],
  answers: [
    answer("send-back", 7, NOTE),
    answer("reject", 3, "The check already does this, and it is cheap."),
  ],
});
const IN_FLIGHT = asked("t-fl1ght", "in-flight", {
  ...APPROVED,
  approved: {
    at: minutesAgo(4),
    request: `${REQUEST}\n\nThe command is npm test.`,
    changed: true,
  },
});
const AT_GATE = asked("t-g4t3wa", "at-gate", {
  ...APPROVED,
  change: { ...CHANGE, status: "waiting_gate", stage: "ship", gateId: "g-1" },
});
const MERGED = asked("t-m3rg3d", "merged", {
  ...APPROVED,
  change: { ...CHANGE, status: "completed" },
});
const NOTHING = asked("t-n0th1n", "nothing", {
  versions: [
    {
      at: minutesAgo(9),
      kind: "nothing",
      title: "",
      finding:
        "Each task failed for a reason of its own: a missing file, a wrong date and a slow network.",
    },
  ],
});
/** Made from the grades of a scorer that has lost its trust since. */
const HIDDEN = asked("t-h1dd3n", "waiting", {
  gateId: GATE,
  problem: "judge failed the run: pr-quality",
  cases: [],
  hiddenSignals: 3,
});
const ALL = [
  WAITING,
  MACHINE,
  PROPOSING,
  SENT_BACK,
  AT_LIMIT,
  IN_FLIGHT,
  AT_GATE,
  MERGED,
  REJECTED,
  NOTHING,
];

const askedPath = (id: string) =>
  `/api/improve/change/${id}?factory=${encodeURIComponent(FACTORY.id)}`;

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};
const MAY: GateRights = {
  may: true,
  choices: ["approve", "send-back", "reject"],
};

/** The page of one proposal, with who is at it and what the server does with an answer. */
function at(
  name: string,
  of: ImproveChangeResponse,
  who: {
    session?: Session;
    rights?: GateRights;
    act?: MadeUpAct;
  } = {},
): PageState {
  const { session = PERSON, rights = MAY, act } = who;
  const listed = report({
    proposals: ALL.map(({ proposal }) => proposal),
  });
  const base = seedState(name, listed, { at: `improvement/${of.proposal.id}` });
  return {
    ...base,
    answers: new Map<string, object>([
      ...(base.answers ?? []),
      ...[...ALL, of].map((one): [string, object] => [
        askedPath(one.proposal.id),
        one,
      ]),
      [SESSION_PATH, session],
      [`${GATE_RIGHTS_PATH}/${GATE}`, rights],
    ]),
    ...(act !== undefined && { act }),
  };
}

const TAKEN: Answered = {
  gate: { id: GATE, taskId: WAITING.proposal.id },
  started: CHANGE.id,
  runnerAlive: true,
};
const NOT_TAKEN: Refused = {
  error: "the factory cannot be read, so no task was started",
  command: `ofs answer ${GATE} approve`,
};
const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";

const flying = asked(WAITING.proposal.id, "in-flight", APPROVED);

export const ASKED_STATES = {
  "asked-list": {
    ...at("Proposals that are tasks, in every state", WAITING),
    at: "improvement",
  },
  "asked-waiting": at("A proposed request waiting for an answer", WAITING),
  "asked-machine": at("Something to do on this machine", MACHINE),
  "asked-locked": at(
    "A proposed request in a control room that only reads",
    WAITING,
    {
      session: { acts: { kind: "none", reason: READ_ONLY } },
      rights: { may: false, reason: READ_ONLY },
    },
  ),
  "asked-approves": at("An approval the server takes", WAITING, {
    act: {
      status: 200,
      says: TAKEN,
      after: {
        task: "",
        answers: new Map<string, object>([
          [askedPath(WAITING.proposal.id), flying],
          [path, report({ proposals: [flying.proposal] })],
        ]),
      },
    },
  }),
  "asked-refused": at("An approval the server did not take", WAITING, {
    act: { status: 500, says: NOT_TAKEN },
  }),
  "asked-proposing": at("A proposal its agent is at work on", PROPOSING),
  "asked-sent-back": at("A proposal that was sent back", SENT_BACK),
  "asked-at-limit": at("A proposal whose task waits at another gate", AT_LIMIT),
  "asked-rejected": at("A rejected proposal", REJECTED),
  "asked-in-flight": at("A proposal whose task makes the change", IN_FLIGHT),
  "asked-at-gate": at("A proposal whose task waits at its gate", AT_GATE),
  "asked-merged": at("A proposal whose change is merged", MERGED),
  "asked-nothing": at("Problems with nothing in common", NOTHING),
  "asked-hidden": at("A proposal whose grades are hidden now", HIDDEN),
} satisfies Record<string, PageState>;
