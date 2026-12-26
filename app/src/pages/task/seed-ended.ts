/**
 * Made-up answers for a worker that stopped to ask, and for what a person does with a completed
 * task: a message that opens it again, and a bug. Every name is made up.
 */
import {
  GATE_RIGHTS_PATH,
  SESSION_PATH,
  TASK_RIGHTS_PATH,
} from "../../../../src/app/act.ts";
import type { QaActed } from "../../../../src/app/act-qa.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { PageBench, PageState } from "../bench.ts";
import { blockedPath } from "./blocked.tsx";
import { reopenPath } from "./reopen-reads.ts";
import { NEEDS_DECISION } from "./seed-acting.ts";
import { ALL, NO_RULE, PERSON, DELEGATE, taken } from "./seed-commands.ts";
import { COMPLETE, made, RUNNING, task, visit } from "./seed.ts";

const { finishedAt: _ended, delivery: _landed, ...GOING_ON } = COMPLETE;
/** The completed task once a message opened it again. */
const OPENED_AGAIN = {
  ...GOING_ON,
  status: "running" as const,
  statusSince: minutesAgo(0),
  stage: "implement",
  position: { scopes: ["build"], phase: "stage" as const, stage: "implement" },
};

const ofPerson = [
  [SESSION_PATH, { ...PERSON, start: { may: true } }],
  [`${TASK_RIGHTS_PATH}/${COMPLETE.id}`, ALL],
] as const;

const { at, answers } = made(COMPLETE);

/** The worker stopped to ask, with two repositories that could take the change. */
const BLOCKED = task("t-block1", {
  title: "Show a preview when the pointer rests on a link to a note",
  name: "link-previews",
  ticket: "X-link-previews",
  request:
    "Show a preview when the pointer rests on a link to another note, and when the link has the focus.",
  status: "waiting_gate",
  blocked: true,
  statusSince: minutesAgo(6),
  createdAt: minutesAgo(18),
  stage: "implement",
  position: { scopes: ["build"], phase: "gate", stage: "implement" },
  visits: { plan: 1, implement: 1 },
  stageVisits: [
    visit("plan", 17, 12),
    visit("implement", 12, undefined, { turns: 1 }),
  ],
  repositories: ["storefront", "notes-core"].flatMap((name) =>
    RUNNING.repositories.map((one) => ({
      ...one,
      repository: `example-org/${name}`,
      branch: "ofs/t-block1",
    })),
  ),
  openGates: NEEDS_DECISION.map((gate) => ({
    ...gate,
    id: "g-block1",
    taskId: "t-block1",
    openedAt: minutesAgo(6),
    question:
      "Add an HTML export to `notes-core`, or render the note in `storefront`?\n\nReason: The preview needs a note as HTML, and `notes-core` gives only its tree.\n\nRecommended: The export in `notes-core`; the search page can use it too.\n\nDone so far: The card shows the first 240 characters, and opens after 350 ms or on focus.",
    answerCommands: ['ofs answer g-block1 --text "<your answer>"'],
  })),
});

const blocked = made(BLOCKED);

export const ENDED_STATES: PageBench = new Map<string, PageState>([
  [
    "blocked",
    {
      name: "Blocked: a worker needs a decision between two repositories",
      at: blocked.at,
      answers: new Map<string, object>([
        ...blocked.answers,
        [SESSION_PATH, PERSON],
        [`${TASK_RIGHTS_PATH}/${BLOCKED.id}`, ALL],
        [`${GATE_RIGHTS_PATH}/g-block1`, { may: true, choices: null }],
        [blockedPath(BLOCKED.id), { gates: ["g-block1"] }],
      ]),
    },
  ],
  [
    "complete-person",
    {
      name: "Completed: a message opens it again",
      at,
      answers: new Map<string, object>([...answers, ...ofPerson]),
      act: taken(OPENED_AGAIN),
    },
  ],
  [
    "complete-bug",
    {
      name: "Completed: a person reports a bug",
      at,
      answers: new Map<string, object>([...answers, ...ofPerson]),
      act: {
        status: 200,
        says: {
          task: {
            id: COMPLETE.id,
            factory: COMPLETE.factory.id,
            status: "completed",
          },
          runnerAlive: true,
          cycle: 1,
        } satisfies QaActed,
      },
    },
  ],
  [
    "complete-delegate",
    {
      name: "Completed: as a delegate",
      at,
      answers: new Map<string, object>([
        ...answers,
        [
          SESSION_PATH,
          { ...DELEGATE, start: { may: false, reason: "No sign-in." } },
        ],
        [`${TASK_RIGHTS_PATH}/${COMPLETE.id}`, NO_RULE],
      ]),
    },
  ],
  [
    "complete-closed",
    {
      name: "Completed: it cannot be opened again",
      at,
      answers: new Map<string, object>([
        ...answers,
        ...ofPerson,
        [
          reopenPath(COMPLETE.id),
          {
            refused: `task ${COMPLETE.id} has a pull request in the merge queue: wait until it landed`,
          },
        ],
      ]),
    },
  ],
]);
