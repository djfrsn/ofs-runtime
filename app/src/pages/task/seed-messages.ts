/**
 * Made-up answers for a task a person writes to from its page: the messages that were sent and
 * where each stands, and what the server does with one that is sent. Every name is made up.
 */
import {
  type Acted,
  type Refused,
  rightsWith,
  type Session,
  SESSION_PATH,
  TASK_RIGHTS_PATH,
} from "../../../../src/app/act.ts";
import type {
  TaskMessagesResponse,
  TaskMessageView,
} from "../../../../src/ui/server/api/messages-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { ALL, COMMAND_STATES } from "./seed-commands.ts";
import { messagesPath } from "./messages.ts";
import { messagesOf } from "./seed-reply-to.ts";
import { made, RUNNING, task } from "./seed.ts";

const WORKER = "implement-worker";

const DELIVERED: TaskMessageView = {
  id: "m-1",
  to: WORKER,
  text: "Keep the old index until the new one is whole.",
  sentAt: minutesAgo(45),
  from: "sam",
  deliveredAt: minutesAgo(41),
};
const DURING: TaskMessageView = { ...DELIVERED, duringTurn: true };
const BY_DELEGATE: TaskMessageView = {
  id: "m-2",
  to: WORKER,
  text: "The nightly job starts at 02:00:\nno second one may start beside it.",
  sentAt: minutesAgo(3),
  from: "foreman-bot (delegate) for sam",
};
/** The agent has this one: it took it into the turn that runs. */
const TAKEN: TaskMessageView = { ...BY_DELEGATE, inTurn: true };
export const SENT: TaskMessageView = {
  id: "m-3",
  to: WORKER,
  text: "Log how long the build of the index took.",
  sentAt: minutesAgo(0),
  from: "sam",
};

const REVIEWER = "review-worker";
const TO_REVIEWER: TaskMessageView = {
  id: "m-4",
  to: REVIEWER,
  text: "The slow query is known. Look at the rest.",
  sentAt: minutesAgo(1),
  from: "sam",
};

/** The stage of its worker is over, and no way leads back to one. */
const TOO_LATE: TaskMessageView = {
  ...TO_REVIEWER,
  id: "m-5",
  to: "plan-worker",
  noTurnAhead: true,
};

/** Twenty lines and more, with a list, code, and markup that must stay words. */
const LONG_TEXT = `Two things, from reading the first build:

- Swap the two indexes **in one step**, never one after the other.
- Leave \`search.ts\` as it is; it reads whichever is there.
- A build that fails keeps the old index.

<img src="x" onerror="document.title = 'ran'"><script>document.title = 'ran'</script>

The name of the new one comes from the night it was built:

\`\`\`
index-2026-03-04.db
index-2026-03-05.db
index-2026-03-06.db
\`\`\`

Then add a test for each of these:

1. Two builds in one night.
2. A build that is stopped halfway.
3. A night without a change.
4. A disk with no room for two.
5. A search while the two are swapped.

What each says when it fails is in [the notes](https://example.com/notes).`;
const LONG_ONE: TaskMessageView = {
  ...SENT,
  text: LONG_TEXT,
  deliveredAt: minutesAgo(0),
  duringTurn: true,
};

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};
const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";
const NOBODY: Session = { acts: { kind: "none", reason: READ_ONLY } };
const MAY_NOT = rightsWith(() => ({ may: false, reason: READ_ONLY }));

type View = typeof RUNNING;

/** The task with these messages, on a server that says what the session may do. */
export function writing(
  view: View,
  messages: readonly TaskMessageView[],
  act?: MadeUpAct,
  session = PERSON,
): Omit<PageState, "name"> {
  const { at, answers } = made(view, undefined, messages);
  return {
    at,
    answers: new Map<string, object>([
      ...answers,
      [SESSION_PATH, session],
      [
        `${TASK_RIGHTS_PATH}/${view.id}`,
        session.acts.kind === "person" ? ALL : MAY_NOT,
      ],
    ]),
    ...(act !== undefined && { act }),
  };
}

/** What the server says from then on: the task as `view`, with these messages. */
const then = (view: View, messages: readonly TaskMessageView[]) => ({
  task: view.id,
  answers: made(view, undefined, messages).answers,
});

const taken = (view: View, runnerAlive = true): MadeUpAct => ({
  status: 200,
  says: {
    task: { id: view.id, factory: view.factory.id, status: view.status },
    runnerAlive,
  } satisfies Acted,
  after: then(view, [DELIVERED, SENT]),
});

/** The running task once it has ended. */
const { turnInProgress: _turn, ...IDLE } = RUNNING;
const OVER: View = {
  ...IDLE,
  status: "completed",
  statusSince: minutesAgo(0),
  finishedAt: minutesAgo(0),
};
const refusedFor = ({ reply }: TaskMessagesResponse) =>
  "refused" in reply ? reply.refused : "";

const STOPPED = task("t-stop2", {
  ...IDLE,
  id: "t-stop2",
  status: "cancelled",
  statusSince: minutesAgo(1),
  finishedAt: minutesAgo(1),
});
const NO_RUNNER: View = { ...IDLE, runtimeAlive: false };

/** The running task, whose worker's agent takes no message during a turn. */
function takesNone(): Omit<PageState, "name"> {
  const state = writing(RUNNING, [DELIVERED], taken(RUNNING));
  const said = messagesOf(RUNNING, [DELIVERED]);
  const workers = said.workers?.map((worker) =>
    worker.name === WORKER
      ? { ...worker, adapter: "antigravity", takesMessageInTurn: false }
      : worker,
  );
  const answers = new Map(state.answers);
  answers.set(messagesPath(RUNNING.id), { ...said, workers });
  return { ...state, answers };
}

export const MESSAGE_STATES: readonly (readonly [string, PageState])[] = [
  [
    "message-sent",
    {
      name: "A message the server takes",
      ...writing(RUNNING, [DELIVERED], taken(RUNNING)),
    },
  ],
  [
    "message-sending",
    {
      name: "A message the server has not taken yet",
      ...writing(RUNNING, [DELIVERED], { status: "never" }),
    },
  ],
  [
    "message-refused",
    {
      name: "A message the server refuses: the task ended",
      ...writing(RUNNING, [DELIVERED], {
        status: 409,
        says: {
          error: refusedFor(messagesOf(OVER)),
          command: `ofs say ${RUNNING.id} --to ${WORKER} '${SENT.text}'`,
        } satisfies Refused,
        after: then(OVER, [DELIVERED]),
      }),
    },
  ],
  [
    "message-later",
    {
      name: "A message that waits for the next prompt",
      ...writing(RUNNING, [DELIVERED, BY_DELEGATE]),
    },
  ],
  [
    "message-held",
    {
      name: "A message that waits for the turn to end",
      ...writing(RUNNING, [DELIVERED, { ...SENT, way: "after-turn" }]),
    },
  ],
  [
    "message-not-working",
    {
      name: "A message to a worker that isn't working",
      ...writing(RUNNING, [DELIVERED, TO_REVIEWER], taken(RUNNING)),
    },
  ],
  [
    "message-no-turn",
    {
      name: "A message to a worker with no turn ahead",
      ...writing(RUNNING, [DELIVERED, TOO_LATE]),
    },
  ],
  [
    "message-takes-none",
    {
      name: "An agent that takes no message during a turn",
      ...takesNone(),
    },
  ],
  [
    "message-taken",
    {
      name: "A message the agent has, and one it has not",
      ...writing(RUNNING, [DELIVERED, TAKEN, SENT]),
    },
  ],
  [
    "message-long",
    {
      name: "A long message, the newest entry",
      ...writing(RUNNING, [DELIVERED, LONG_ONE]),
    },
  ],
  [
    "message-older",
    {
      name: "Long messages with a newer one that waits",
      ...writing(RUNNING, [
        { ...LONG_ONE, id: "m-0", sentAt: minutesAgo(6) },
        { ...BY_DELEGATE, text: LONG_TEXT },
        SENT,
      ]),
    },
  ],
  [
    "message-arrives",
    {
      name: "A message that arrives once the server is told of anything",
      ...writing(RUNNING, [SENT], {
        status: 200,
        after: then(RUNNING, [{ ...SENT, deliveredAt: minutesAgo(0) }]),
      }),
    },
  ],
  [
    "message-during",
    {
      name: "A message that arrived during a turn",
      ...writing(RUNNING, [DURING]),
    },
  ],
  [
    "message-no-runner",
    {
      name: "A message with no runner alive",
      ...writing(NO_RUNNER, [DELIVERED], taken(NO_RUNNER, false)),
    },
  ],
  [
    "message-read-only",
    {
      name: "A server that only reads: no message can be sent",
      ...writing(RUNNING, [DELIVERED], undefined, NOBODY),
    },
  ],
  [
    "message-delegate",
    {
      name: "A delegate's page: no message can be sent",
      ...COMMAND_STATES.runningDelegate,
    },
  ],
  [
    "message-ended",
    {
      name: "Cancelled before a message was delivered",
      ...writing(STOPPED, [DELIVERED, BY_DELEGATE]),
    },
  ],
  [
    "message-never",
    {
      name: "Cancelled before a worker was reached",
      ...writing(STOPPED, [
        DELIVERED,
        { ...TO_REVIEWER, sentAt: minutesAgo(58) },
      ]),
    },
  ],
];
