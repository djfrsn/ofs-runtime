/**
 * Two made-up tasks whose timeline has several conversations. One was sent back to a stage: its
 * third visit was the first of it and has ended, and its fourth runs. In the last stage of the other
 * three workers ran, two of them of one name, and the only turn of the third failed. Every name is
 * made up.
 */
import type { VisitWorkerView } from "../../../../src/ui/server/api-types.ts";
import type { ConversationTurnView } from "../../../../src/ui/server/api/conversation-types.ts";
import { NOT_KEPT } from "../../../../src/model/conversation.ts";
import type { PageState } from "../bench.ts";
import { MANY, RUNNING, state, talkState } from "./seed-visit.ts";
import { textAnswers } from "./seed-visit-beside.ts";
import { BOARD_DONE } from "./seed-visit-board.ts";
import { answersOf, madeTurns } from "./seed-visit-talk.ts";

const { finishedAt: _none, stageVisits: visits, ...task } = RUNNING;
const before = MANY.stageVisits.slice(3, 4);
const going = visits.slice(3).map((one) => ({ ...one, visit: 2 }));

const WORKED = "t-depth3";
const TALK = `/api/task/${WORKED}/visit/4/conversation`;

const worker = (
  name: string,
  session: string,
  more: Partial<VisitWorkerView> = {},
): VisitWorkerView => ({
  name,
  session,
  adapter: "claude-code",
  model: "opus",
  turns: 1,
  turnsBegun: 1,
  ...more,
});

const WORKERS = [
  worker("lifecycle-worker", "lifecycle-worker:implement@1", {
    turns: 2,
    turnsBegun: 2,
  }),
  worker("lifecycle-worker", "lifecycle-worker:implement@1:2", { again: 2 }),
  worker("docs-worker", "docs-worker:implement@1", {
    model: "sonnet",
    turns: 0,
  }),
];

/** The turns of the visit by whose they are, with the one that failed at the end. */
function sharedOut(
  turns: readonly ConversationTurnView[],
): ConversationTurnView[] {
  const last = turns.at(-1);
  if (last === undefined) throw new Error("the made-up visit has turns");
  const { endedAt: _end, ...begun } = last.turn;
  return [
    ...turns.map((one, at) => ({ ...one, worker: at < 2 ? 1 : 2 })),
    {
      turn: {
        ...begun,
        seq: begun.seq + 1,
        n: begun.n + 1,
        events: ["e-failed-turn"],
        attempt: 1,
        calls: 0,
      },
      worker: 3,
      notKept: { why: "not-completed", text: NOT_KEPT["not-completed"] },
      entries: [],
    },
  ];
}

/** The answers about the visit as a whole and about each of its workers. */
function workersTalks(): [string, object][] {
  const { turns: made, contents } = madeTurns(WORKED, false);
  const turns = sharedOut(made);
  return [
    [TALK, { turns }],
    ...WORKERS.map((_, at): [string, object] => [
      `${TALK}?worker=${at + 1}`,
      { turns: turns.filter((turn) => turn.worker === at + 1) },
    ]),
    ...contents,
  ];
}

const workersState = (name: string, place: string): PageState => {
  const own = `/api/task/${WORKED}`;
  return state(
    name,
    {
      ...MANY,
      stage: "implement",
      position: { scopes: [], phase: "stage", stage: "implement" },
      stageVisits: MANY.stageVisits
        .slice(0, 4)
        .map((one, at) => (at === 3 ? { ...one, workers: WORKERS } : one)),
    },
    place,
    [...(talkState("", false, workersTalks()).answers ?? [])].filter(
      ([path]) => path !== own,
    ),
  );
};

/** The states with their ids in the address of the workbench. */
export const SENT_BACK_STATES: readonly (readonly [string, PageState])[] = [
  [
    "timeline-talks",
    state(
      "Two visits of a stage, each with its conversation open in the timeline",
      { ...task, stageVisits: [...visits.slice(0, 2), ...before, ...going] },
      "?conversation=3&conversation=4",
      [
        ...(talkState("", true, answersOf("t-depth2", true, true)).answers ??
          []),
        ...textAnswers("t-depth2", BOARD_DONE),
        ...answersOf("t-depth2", false).map(
          ([path, answer]): [string, object] => [
            path.replace("/visit/4/", "/visit/3/"),
            answer,
          ],
        ),
      ].filter(([path]) => path !== "/api/task/t-depth2"),
    ),
  ],
  [
    "timeline-workers",
    workersState("Three workers in one visit, one of which failed", ""),
  ],
  [
    "visit-workers",
    workersState(
      "The page of a visit in which three workers ran",
      "?stage=4&conversation=open.2",
    ),
  ],
];
