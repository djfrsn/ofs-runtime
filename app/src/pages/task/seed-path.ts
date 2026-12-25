/** Made-up tasks whose path through the blueprint is of interest: sent back, ahead, failed, folded. */
import type { TaskStepsAheadResponse } from "../../../../src/ui/server/api/steps-ahead-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MapData } from "./reads.ts";
import { MAP_PATH, task, taskPath, visit } from "./seed.ts";
import { own, REVIEWED, run, state } from "./seed-course-parts.ts";
import type { TaskDetailView } from "./seed-types.ts";

const NAMES = [
  "plan",
  "scoping",
  "implement",
  "note-change",
  "review",
  "deliver",
  "ask-for-help",
];

/** A factory with a stage only blocked work goes to, and one that runs a command at once. */
export const PATH_MAP = {
  blueprint: {
    scopes: [{ name: "root", stages: NAMES, start: [{ to: "plan" }] }],
    stages: NAMES.map((name) => ({
      name,
      kind: "leaf" as const,
      maxVisits: 4,
      maxAttempts: 2,
      gates: [],
    })),
  },
} satisfies MapData;

/** What the visit of a command did that took less than a second and left the work as it was. */
const noted = (
  from: number,
  visitNumber = 1,
  result: "success" | "fail" = "success",
) => ({
  stage: "note-change",
  visit: visitNumber,
  startedAt: minutesAgo(from),
  command: {
    command: "node factory/note.mjs",
    runs: [
      run(1, from, {
        exitCode: result === "success" ? 0 : 1,
        result,
        durationMs: 200,
      }),
    ],
    committed: false,
  },
});

const pathState = (
  name: string,
  view: TaskDetailView,
  visits: Parameters<typeof state>[2],
  ahead: readonly string[] = [],
  ends: TaskStepsAheadResponse["ends"] = { kind: "end" },
) => {
  const { answers, ...rest } = state(name, view, visits);
  const steps: TaskStepsAheadResponse = {
    steps: ahead.map((stage) => ({ stage })),
    ends,
  };
  return {
    ...rest,
    answers: new Map<string, object>([
      ...(answers ?? []),
      [MAP_PATH, PATH_MAP],
      [`${taskPath(view.id)}/steps-ahead`, steps],
    ]),
  };
};

const NO_MORE = { kind: "ended" } as const;

const SENT_BACK = [
  visit("plan", 61, 55),
  visit("implement", 52, 40),
  own("note-change", 40, 40),
  visit("review", 39, 30),
  visit("implement", 30, 20, { visit: 2, turns: 2 }),
  own("note-change", 20, 20, { visit: 2 }),
  visit("review", 19, 12, { visit: 2 }),
];

const SENT_BACK_COURSE = [
  undefined,
  undefined,
  noted(40),
  { ...REVIEWED, startedAt: minutesAgo(39) },
  undefined,
  noted(20, 2),
  {
    ...REVIEWED,
    visit: 2,
    startedAt: minutesAgo(19),
    ...(REVIEWED.review && { review: { ...REVIEWED.review, round: 2 } }),
  },
];

export const PATH_STATES = [
  [
    "path-sent-back",
    pathState(
      "Path: completed, sent back once",
      task("t-path1", {
        status: "completed",
        statusSince: minutesAgo(4),
        finishedAt: minutesAgo(4),
        stage: "deliver",
        position: { scopes: [], phase: "stage", stage: "deliver" },
        visits: {
          plan: 1,
          implement: 2,
          "note-change": 2,
          review: 2,
          deliver: 1,
        },
        stageVisits: [...SENT_BACK, visit("deliver", 8, 4)],
      }),
      [...SENT_BACK_COURSE, undefined],
      [],
      NO_MORE,
    ),
  ],
  [
    "path-scoping",
    pathState(
      "Path: running, with more than four stages",
      task("t-path2", {
        stage: "scoping",
        position: { scopes: [], phase: "stage", stage: "scoping" },
        visits: { plan: 1, scoping: 1 },
        stageVisits: [visit("plan", 61, 55), visit("scoping", 8, undefined)],
      }),
      [undefined, undefined],
      ["implement", "note-change", "review", "deliver"],
    ),
  ],
  [
    "path-again",
    pathState(
      "Path: running, and ahead is what ran before",
      task("t-path3", {
        stage: "implement",
        position: { scopes: [], phase: "stage", stage: "implement" },
        visits: { plan: 1, implement: 2, "note-change": 1, review: 1 },
        stageVisits: [
          ...SENT_BACK.slice(0, 4),
          visit("implement", 8, undefined, { visit: 2, turns: 1 }),
        ],
      }),
      SENT_BACK_COURSE.slice(0, 5),
      ["review", "deliver"],
    ),
  ],
  [
    "path-blocked",
    pathState(
      "Path: at the stage for blocked work, with nothing known ahead",
      task("t-path4", {
        stage: "ask-for-help",
        position: { scopes: [], phase: "stage", stage: "ask-for-help" },
        visits: { plan: 1, implement: 1, "ask-for-help": 1 },
        stageVisits: [
          visit("plan", 61, 55),
          visit("implement", 52, 40),
          visit("ask-for-help", 8, undefined),
        ],
      }),
      [undefined, undefined, undefined],
      [],
      { kind: "unread" },
    ),
  ],
  [
    "path-failed",
    pathState(
      "Path: failed at a step that took no time",
      task("t-path5", {
        status: "failed",
        statusSince: minutesAgo(40),
        finishedAt: minutesAgo(40),
        failureReason: "the command of note-change exited 1",
        stage: "note-change",
        position: { scopes: [], phase: "stage", stage: "note-change" },
        visits: { plan: 1, implement: 1, "note-change": 1 },
        stageVisits: SENT_BACK.slice(0, 3),
      }),
      [undefined, undefined, noted(40, 1, "fail")],
      [],
      NO_MORE,
    ),
  ],
] as const;
