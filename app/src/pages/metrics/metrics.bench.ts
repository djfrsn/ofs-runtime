/** The Metrics page's states, each at `/workbench/shell?state=metrics/<id>`. */
import type { PageBench } from "../bench.ts";
import {
  FIELDS_ABSENT,
  LONG_NAMES,
  NONE_EVER,
  NONE_IN_RANGE,
  NONE_TODAY,
  ONE_TASK,
  READY,
  UNREADABLE,
} from "./seed.ts";

export const METRICS_BENCH: PageBench = new Map([
  ["ninety-days", { name: "The last 90 days", answers: READY }],
  [
    "by-model",
    { name: "Split by model", at: "metrics?split=model", answers: READY },
  ],
  [
    "one-worker",
    {
      name: "The tasks of one worker",
      at: "metrics?worker=reviewer&split=none",
      answers: READY,
    },
  ],
  ["all-time", { name: "All time", at: "metrics?range=all", answers: READY }],
  ["one-task", { name: "One task, none before", answers: ONE_TASK }],
  [
    "none-today",
    {
      name: "Nothing finished today",
      at: "metrics?range=today",
      answers: NONE_TODAY,
    },
  ],
  [
    "none-in-range",
    { name: "Nothing finished in any range", answers: NONE_IN_RANGE },
  ],
  ["none-ever", { name: "No task has finished yet", answers: NONE_EVER }],
  [
    "unreadable",
    { name: "A factory that cannot be read", answers: UNREADABLE },
  ],
  [
    "long-names",
    { name: "Long names", at: "metrics?split=worker", answers: LONG_NAMES },
  ],
  [
    "fields-absent",
    { name: "A server that does not say everything", answers: FIELDS_ABSENT },
  ],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
