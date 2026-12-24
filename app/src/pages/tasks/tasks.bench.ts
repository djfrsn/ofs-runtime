/** The Tasks page's states, each at `/workbench/shell?state=tasks/<id>`. */
import type { PageBench } from "../bench.ts";
import {
  CHOSEN_IDS,
  FIELDS_ABSENT,
  FINISHED,
  FIVE_THOUSAND,
  LOOK_FINISHED,
  LONG_NAMES,
  NO_TASK,
  NO_TASK_NO_RUNNER,
  ONE_OF_EACH,
  RUNNER_STOPPED,
} from "./seed.ts";
import { WITH_GUARANTEES } from "./seed-guarantees.ts";

export const BENCH: PageBench = new Map([
  ["one-of-each", { name: "One task of each kind", answers: ONE_OF_EACH }],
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
  [
    "fields-absent",
    { name: "A server that does not say everything", answers: FIELDS_ABSENT },
  ],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
