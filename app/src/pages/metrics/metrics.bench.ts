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
  PLUGIN_LONG,
  PLUGIN_NOTHING,
  PLUGIN_ONE,
  PLUGIN_PAUSED,
  PLUGIN_READY,
  PLUGIN_UNREAD,
} from "./plugin-seed.ts";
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
  SPEND_ALIAS,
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

/** A state of the tab a plugin has: `more` is what else the address chooses. */
const pluginState = (
  name: string,
  answers: ReadonlyMap<string, object>,
  more = "",
): PageState => ({
  name: `A plugin's tab: ${name}`,
  at: `metrics?tab=example.quality%2FProductivity${more}`,
  answers,
});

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
  [
    "one-automation",
    {
      name: "The tasks of one automation",
      at: "metrics?automation=Dependency+updates&split=none",
      answers: READY,
    },
  ],
  [
    "none-of-automation",
    {
      name: "No task of the automation has finished",
      at: "metrics?automation=Nightly+stock+check",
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
  [
    "spend-alias",
    spendState("Spend: models without a version", "spend", SPEND_ALIAS),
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
  ["plugin", pluginState("every kind of card", PLUGIN_READY)],
  [
    "plugin-by-worker",
    pluginState("split by worker", PLUGIN_READY, "&split=worker"),
  ],
  [
    "plugin-all-time",
    pluginState("all time, by week", PLUGIN_READY, "&range=all"),
  ],
  [
    "plugin-behind",
    pluginState(
      "the tasks behind a number",
      PLUGIN_READY,
      "&range=30d&measure=example.quality%2Fcycle",
    ),
  ],
  ["plugin-paused", pluginState("the plugin is paused", PLUGIN_PAUSED)],
  ["plugin-one", pluginState("one number of one task", PLUGIN_ONE)],
  ["plugin-nothing", pluginState("nothing counted", PLUGIN_NOTHING)],
  [
    "plugin-long-names",
    pluginState("long names", PLUGIN_LONG, "&split=worker"),
  ],
  ["plugin-unread", pluginState("cannot be read", PLUGIN_UNREAD)],
  ["plugin-gone", pluginState("the plugin is gone", READY)],
  [
    "plugin-loading",
    {
      name: "A plugin's tab: loading",
      at: "metrics?tab=example.quality%2FProductivity",
      server: "not yet",
    },
  ],
]);
