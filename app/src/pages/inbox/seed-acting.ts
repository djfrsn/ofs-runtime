/**
 * Made-up answers for a gate that is answered from its card in the Inbox: who the page acts as,
 * what that session may do at the gate, and what the server does with the answer. Every name is
 * made up.
 */
import {
  type Answered,
  GATE_RIGHTS_PATH,
  type GateRights,
  type Refused,
  type Session,
  SESSION_PATH,
} from "../../../../src/app/act.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { answered, MANY, OPEN, pagesOf, WAITING } from "./seed.ts";

const [gate, other] = OPEN;
const GATE = gate?.id ?? "";
const TASK = gate?.taskId ?? "";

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

const EVERY_ANSWER: GateRights = { may: true, choices: gate?.answers ?? null };

/** The Inbox with the form of its first gate shown, on a server that says who the page acts as. */
const acting = (
  name: string,
  session: Session,
  rights: GateRights,
  act?: MadeUpAct,
): PageState => ({
  name,
  at: `inbox?answer=${GATE}`,
  answers: new Map<string, object>([
    ...WAITING,
    [SESSION_PATH, session],
    [`${GATE_RIGHTS_PATH}/${GATE}`, rights],
  ]),
  ...(act !== undefined && { act }),
});

/** The lists once the gate is answered: it left the open ones and leads the answered ones. */
const AFTER = new Map<string, object>(
  pagesOf(
    {},
    [
      answered("open0", 0, {
        id: GATE,
        taskId: TASK,
        name: gate?.name ?? "",
        stage: "scoping",
        gate: "scope",
        question: gate?.question ?? "",
        actor: { kind: "person", name: "sam", via: "control-room" },
        who: { kind: "person", name: "sam", via: "control-room" },
      }),
      ...MANY,
    ],
    { open: other === undefined ? [] : [other] },
  ),
);

const taken = (runnerAlive: boolean): MadeUpAct => ({
  status: 200,
  says: {
    gate: { id: GATE, taskId: TASK },
    runnerAlive,
  } satisfies Answered,
  after: { task: TASK, answers: AFTER },
});

const REFUSED: Refused = {
  error: "the answer could not be recorded; the command says why in a terminal",
  command: `ofs answer ${GATE} approve`,
};

/** Somebody else answered first: the server says so, and from then on that the gate is answered. */
const TOO_LATE: Refused = {
  error: `gate ${GATE} was already answered`,
  command: `ofs answer ${GATE} approve`,
};

export const ACTING_STATES: readonly (readonly [string, PageState])[] = [
  ["answer", acting("Answering a gate in its card", PERSON, EVERY_ANSWER)],
  [
    "answer-read-only",
    acting(
      "Answering: read only",
      { acts: { kind: "none", reason: READ_ONLY } },
      { may: false, reason: READ_ONLY },
    ),
  ],
  [
    "answer-delegate",
    acting("Answering: as a delegate", DELEGATE, {
      may: true,
      choices: ["approve"],
    }),
  ],
  [
    "answer-criteria",
    acting("Answering: an answer that may change the criteria", PERSON, {
      may: true,
      choices: gate?.answers ?? null,
      criteria: {
        list: [{ id: "c1", text: "A checkout takes at most 50 items." }],
        with: ["approve"],
      },
    }),
  ],
  [
    "answering",
    acting("Answering: sent, not yet answered", PERSON, EVERY_ANSWER, {
      status: "never",
    }),
  ],
  [
    "answer-refused",
    acting("Answering: the server refuses", PERSON, EVERY_ANSWER, {
      status: 500,
      says: REFUSED,
    }),
  ],
  [
    "answer-too-late",
    acting("Answering: too late", PERSON, EVERY_ANSWER, {
      status: 409,
      says: TOO_LATE,
      after: { task: TASK, answers: AFTER },
    }),
  ],
  [
    "answer-taken",
    acting("Answering: the server takes it", PERSON, EVERY_ANSWER, taken(true)),
  ],
  [
    "answer-no-runner",
    acting("Answering: no runner alive", PERSON, EVERY_ANSWER, taken(false)),
  ],
];
