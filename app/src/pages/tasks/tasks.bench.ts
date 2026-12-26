/** The Tasks page's states, each at `/workbench/shell?state=tasks/<id>`. */
import { BOARD_STATES } from "../../plans/seed-board.ts";
import { DRAFT_STATES } from "../../plans/seed-drafts.ts";
import { PLAN_STATES } from "../../plans/seed.ts";
import type { PageBench } from "../bench.ts";
import {
  BLOCKED,
  CHOSEN_IDS,
  FIELDS_ABSENT,
  FINISHED,
  FIVE_THOUSAND,
  LOOK_FINISHED,
  LONG_FACTS,
  LONG_NAMES,
  NO_TASK,
  NO_TASK_NO_RUNNER,
  ONE_OF_EACH,
  RUNNER_STOPPED,
  WITH_STATES,
} from "./seed.ts";
import {
  CROWDED,
  LONG_BOARD,
  LOST,
  MANY_FINISHED,
  NONE_STANDING,
  STANDING,
  STANDING_BLOCKED,
  STANDING_IN_STATES,
} from "./seed-board.ts";
import { EVERY_MOMENT } from "./seed-doing.ts";
import { WITH_GUARANTEES } from "./seed-guarantees.ts";

export const BENCH: PageBench = new Map([
  ["one-of-each", { name: "One task of each kind", answers: ONE_OF_EACH }],
  ["states", { name: "Tasks with states", answers: WITH_STATES }],
  ["no-task", { name: "No task yet", answers: NO_TASK }],
  [
    "no-task-no-runner",
    { name: "No task yet, runner not running", answers: NO_TASK_NO_RUNNER },
  ],
  [
    "failed",
    {
      name: "The tab of failed tasks",
      at: "tasks?status=failed",
      answers: ONE_OF_EACH,
    },
  ],
  [
    "blocked",
    {
      name: "The tab of blocked tasks",
      at: "tasks?status=blocked",
      answers: BLOCKED,
    },
  ],
  [
    "slowest",
    {
      name: "The slowest first",
      at: "tasks?sort=slowest&view=list",
      answers: ONE_OF_EACH,
    },
  ],
  [
    "looks-finished",
    { name: "Two tasks that look finished", answers: LOOK_FINISHED },
  ],
  [
    "complete",
    {
      name: "The tab of complete tasks",
      at: "tasks?status=completed",
      answers: FINISHED,
    },
  ],
  [
    "guarantees",
    {
      name: "Tasks whose guarantees were checked",
      answers: WITH_GUARANTEES,
    },
  ],
  [
    "by-hand",
    {
      name: "The complete tasks a person finished",
      at: "tasks?status=completed&by=hand",
      answers: FINISHED,
    },
  ],
  [
    "none-in-tab",
    {
      name: "A tab with no task",
      at: "tasks?status=failed",
      answers: RUNNER_STOPPED,
    },
  ],
  [
    "no-match",
    {
      name: "A search that finds nothing",
      at: "tasks?q=no-such-task&stage=spec",
      answers: ONE_OF_EACH,
    },
  ],
  [
    "chosen",
    {
      name: "The tasks a link chose",
      at: `tasks?ids=${CHOSEN_IDS.join(",")}`,
      answers: ONE_OF_EACH,
    },
  ],
  ["runner-stopped", { name: "Runner not running", answers: RUNNER_STOPPED }],
  ["five-thousand", { name: "Five thousand tasks", answers: FIVE_THOUSAND }],
  ["long-names", { name: "Long names", answers: LONG_NAMES }],
  ["long-facts", { name: "A long trigger beside a wait", answers: LONG_FACTS }],
  [
    "fields-absent",
    { name: "A server that does not say everything", answers: FIELDS_ABSENT },
  ],
  [
    "board",
    {
      name: "The board",
      at: "tasks?view=board",
      answers: STANDING,
    },
  ],
  [
    "board-blocked",
    {
      name: "The board, a task that is blocked",
      at: "tasks?view=board",
      answers: STANDING_BLOCKED,
    },
  ],
  [
    "board-states",
    {
      name: "The board, tasks with states",
      at: "tasks?view=board",
      answers: STANDING_IN_STATES,
    },
  ],
  [
    "board-none",
    {
      name: "The board, every stage empty",
      at: "tasks?view=board",
      answers: NONE_STANDING,
    },
  ],
  [
    "board-finished",
    {
      name: "The board, remembered with the finished tasks",
      answers: MANY_FINISHED,
      kept: new Map([
        ["ofs-app-tasks-view", "board"],
        ["ofs-app-tasks-finished", "true"],
      ]),
    },
  ],
  [
    "board-lost-stage",
    {
      name: "The board, a stage the blueprint no longer has",
      at: "tasks?view=board",
      answers: LOST,
    },
  ],
  [
    "board-no-blueprint",
    {
      name: "The board, no blueprint to read",
      at: "tasks?view=board",
      answers: ONE_OF_EACH,
    },
  ],
  [
    "board-crowded",
    {
      name: "The board, 240 tasks at one stage",
      at: "tasks?view=board",
      answers: CROWDED,
    },
  ],
  [
    "board-long-names",
    {
      name: "The board, long names",
      at: "tasks?view=board",
      answers: LONG_BOARD,
    },
  ],
  [
    "every-moment",
    { name: "A task in each state its card tells", answers: EVERY_MOMENT },
  ],
  ...PLAN_STATES,
  ...DRAFT_STATES,
  ...BOARD_STATES,
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
