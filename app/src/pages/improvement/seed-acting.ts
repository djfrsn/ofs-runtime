/**
 * Made-up answers for a proposal that is answered from the page: who the page acts as, and what
 * the server does with the dismissal. Every name is made up.
 */
import {
  type Refused,
  type Session,
  SESSION_PATH,
} from "../../../../src/app/act.ts";
import type { Dismissed } from "../../../../src/app/act-improve.ts";
import type { ImproveDetailResponse } from "../../../../src/ui/server/api/improve-detail-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import {
  answerable,
  FACTORY,
  OPEN,
  path,
  proposal,
  proposalPath,
  report,
  SECOND,
  state,
} from "./seed.ts";
import { detailPath } from "./seed-detail.ts";

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};

const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";

const COMMAND = `ofs improve dismiss ${OPEN.id} --factory ${FACTORY.id}`;

function acting(name: string, session: Session, act?: MadeUpAct): PageState {
  const base = state(name, report(), { at: `improvement/${OPEN.id}` });
  return {
    ...base,
    answers: new Map<string, object>([
      ...(base.answers ?? []),
      [SESSION_PATH, session],
    ]),
    ...(act !== undefined && { act }),
  };
}

const GONE = { ...OPEN, state: "dismissed" as const };

/** What the server says once the proposal is dismissed: its record, and the list with it. */
const after = {
  task: "",
  answers: new Map<string, object>([
    [
      proposalPath(OPEN.id),
      proposal(GONE, {
        diffCommand: `ofs improve diff ${OPEN.id}`,
        dismissed: { at: minutesAgo(0), by: "sam", reason: "applied by hand" },
      }),
    ],
    [
      path,
      report({
        proposals: report().proposals.map((one) =>
          one.id === OPEN.id ? GONE : one,
        ),
      }),
    ],
  ]),
};

const TAKEN: Dismissed = { proposal: { id: OPEN.id, state: "dismissed" } };

const REFUSED: Refused = {
  error:
    "the dismissal could not be recorded; the command says why in a terminal",
  command: COMMAND,
};

const TOO_LATE: Refused = {
  error: `proposal ${OPEN.id} is not open: it is dismissed`,
  command: COMMAND,
};

/** A proposal whose change is not in the repository any more, and one of a server without detail. */
const without = (
  name: string,
  detail: ImproveDetailResponse | undefined,
): PageState => {
  const base = state(name, report(), { at: `improvement/${OPEN.id}` });
  const answers = new Map<string, object>(base.answers);
  const at = detailPath(FACTORY.id, OPEN.id);
  if (detail === undefined) answers.delete(at);
  else answers.set(at, detail);
  // The record says how its change is printed, as every open one does.
  answers.set(proposalPath(OPEN.id), proposal(OPEN, answerable(OPEN)));
  return { ...base, answers };
};

export const ACTING_STATES = {
  "answer-person": acting("A person at a proposal", PERSON),
  "answer-delegate": acting("A delegate at a proposal", {
    acts: { kind: "delegate", name: "foreman-bot" },
    token: "made-up",
  }),
  "answer-read-only": acting("A proposal in a control room that only reads", {
    acts: { kind: "none", reason: READ_ONLY },
  }),
  "answer-sending": acting("A dismissal on its way", PERSON, {
    status: "never",
  }),
  "answer-refused": acting("A dismissal the server did not take", PERSON, {
    status: 500,
    says: REFUSED,
  }),
  "answer-too-late": acting(
    "A proposal somebody else dismissed first",
    PERSON,
    { status: 409, says: TOO_LATE, after },
  ),
  "answer-dismisses": acting("A dismissal the server takes", PERSON, {
    status: 200,
    says: TAKEN,
    after,
  }),
  "change-cut": state(
    "A proposal whose change is longer than is shown",
    report(),
    {
      at: `improvement/${SECOND.id}`,
    },
  ),
  "change-gone": without("A proposal whose change cannot be read", {
    now: minutesAgo(0),
    change: { kind: "gone" },
    signals: [],
    signalCount: 0,
    hiddenSignals: 0,
    turns: 1,
    compare: [],
  }),
  "no-detail": without("A proposal on a server without its detail", undefined),
} satisfies Record<string, PageState>;
