/**
 * A made-up task that was sent back to a stage: its third visit was the first of it and has ended,
 * and its fourth runs. Each has a conversation of its own. Every name is made up.
 */
import type { PageState } from "../bench.ts";
import { MANY, RUNNING, state, talkState } from "./seed-visit.ts";
import { textAnswers } from "./seed-visit-beside.ts";
import { BOARD_DONE } from "./seed-visit-board.ts";
import { answersOf } from "./seed-visit-talk.ts";

const { finishedAt: _none, stageVisits: visits, ...task } = RUNNING;
const before = MANY.stageVisits.slice(3, 4);
const going = visits.slice(3).map((one) => ({ ...one, visit: 2 }));

/** The state with its id in the address of the workbench, which opens both conversations. */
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
];
