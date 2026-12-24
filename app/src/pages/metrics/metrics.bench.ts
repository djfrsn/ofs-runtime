/** The Metrics page's states, each at `/workbench/shell?state=metrics/<id>`. */
import type { PageBench, PageState } from "../bench.ts";
import {
  BETTER,
  DAYS_WITHOUT,
  FEW_ENDED,
  NOBODY_NEEDED,
  WORSE,
} from "./autonomy-seed.ts";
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
import {
  SPEND_LONG,
  SPEND_NO_MERGE,
  SPEND_NOTHING,
  SPEND_READY,
  SPEND_UNREADABLE,
  SPEND_WHOLE,
} from "./spend-seed.ts";

/** A state of a tab that reads the spend, opened on that tab. */
const spendState = (
  name: string,
  tab: string,
  answers: ReadonlyMap<string, object>,
): PageState => ({ name, at: `metrics?tab=${tab}`, answers });

export const BENCH: PageBench = new Map<string, PageState>([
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
  [
    "too-few",
    { name: "Too few tasks", at: "metrics?range=7d", answers: FEW_ENDED },
  ],
  [
    "days-without",
    {
      name: "Days on which no task ended",
      at: "metrics?range=7d",
      answers: DAYS_WITHOUT,
    },
  ],
  [
    "nobody-needed",
    {
      name: "Nobody was needed",
      at: "metrics?range=30d",
      answers: NOBODY_NEEDED,
    },
  ],
  [
    "better",
    {
      name: "Compared, and better",
      at: "metrics?range=30d&compare=previous",
      answers: BETTER,
    },
  ],
  [
    "worse",
    {
      name: "Compared, and worse",
      at: "metrics?range=30d&compare=previous",
      answers: WORSE,
    },
  ],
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
  ["spend", spendState("Spend", "spend", SPEND_READY)],
  [
    "spend-all-time",
    spendState("Spend: all time", "spend&range=all", SPEND_READY),
  ],
  [
    "spend-whole",
    spendState("Spend: every turn reported", "spend", SPEND_WHOLE),
  ],
  ["spend-nothing", spendState("Spend: no turn", "spend", SPEND_NOTHING)],
  ["spend-long-names", spendState("Spend: long names", "spend", SPEND_LONG)],
  [
    "spend-loading",
    { name: "Spend: loading", at: "metrics?tab=spend", server: "not yet" },
  ],
  ["efficiency", spendState("Efficiency", "efficiency", SPEND_READY)],
  [
    "efficiency-one-worker",
    spendState(
      "Efficiency: the tasks of one worker",
      "efficiency&worker=reviewer",
      SPEND_READY,
    ),
  ],
  [
    "efficiency-no-merge",
    spendState("Efficiency: no merge recorded", "efficiency", SPEND_NO_MERGE),
  ],
  [
    "efficiency-nothing",
    spendState("Efficiency: no task", "efficiency", SPEND_NOTHING),
  ],
  [
    "efficiency-long-names",
    spendState("Efficiency: long names", "efficiency", SPEND_LONG),
  ],
  [
    "efficiency-unreadable",
    spendState(
      "Efficiency: a factory that cannot be read",
      "efficiency",
      SPEND_UNREADABLE,
    ),
  ],
  [
    "efficiency-unavailable",
    {
      name: "Efficiency: unavailable",
      at: "metrics?tab=efficiency",
      server: "no",
    },
  ],
]);
