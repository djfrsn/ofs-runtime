/** The states of the tasks of every factory, each at `/workbench/shell?state=all-tasks/<id>`. */
import type { PageBench } from "../bench.ts";
import {
  CHOSEN,
  LONG_NAMES,
  MANY_FACTORIES,
  NO_TASK,
  NOTHING_WAITING,
  ONE_FACTORY,
  ONE_UNREADABLE,
} from "./seed.ts";

export const BENCH: PageBench = new Map([
  ["many-factories", { name: "Many factories", ...MANY_FACTORIES }],
  ["one-factory", { name: "One factory", ...ONE_FACTORY }],
  ["nothing-waiting", { name: "Nothing waiting", ...NOTHING_WAITING }],
  [
    "one-unreadable",
    { name: "A factory that cannot be read", ...ONE_UNREADABLE },
  ],
  [
    "one-chosen",
    {
      name: "The tasks of one of them",
      at: `all-tasks?factory=${CHOSEN}`,
      ...MANY_FACTORIES,
    },
  ],
  ["no-task", { name: "No task yet", ...NO_TASK }],
  ["long-names", { name: "Long names", ...LONG_NAMES }],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
