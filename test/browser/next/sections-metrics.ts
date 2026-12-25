/**
 * What the Metrics page added to the workbench: the section of its kit parts, and the page's
 * own states. `sections.ts` finds this file. Written out here and not read from the app, so a state that is lost there is missed.
 */
import type { DrawnSection } from "./sections.js";

const PARTS = {
  id: "metrics-parts",
  live: true,
  surfaces: ["window"],
  states: [
    "Kpi, a change for the better and for the worse",
    "Kpi, loading, not recorded and long",
    "Kpi, what it means, focus",
    "Card with the parts of a whole",
    "Card with numbers side by side and a link that is not built",
    "Counts by name as bars, and none",
    "Table with the trend of each row",
    "Table of a few numbers",
    "Rows that open",
    "Filters, one not built, and the range",
    "Segments",
    "One line under the cards",
    "Tabs, one not built yet",
    "Pill tabs, one not built yet",
    "The head of a page, with its tabs",
  ],
};

const NEEDED = {
  id: "autonomy-parts",
  live: true,
  surfaces: ["window"],
  states: [
    "Tiles: the first, moved, and one not counted",
    "Tiles: few, loading, not recorded and long",
    "Tile, what it means, open",
    "Counts by kind, and those not counted",
    "Counts by kind, nobody needed and loading",
    "Too few tasks, with and without a way to more",
    "Day chart, days without a task, and the numbers of one",
    "Day chart, compared, the numbers of the last day",
    "Day chart, faint",
    "Day chart, loading",
    "Comparison: off, on, and nothing to compare with",
  ],
};

// The page's states as links: `metrics.test.ts` has what is drawn there.
const PAGE = {
  id: "metrics",
  surfaces: ["window"],
  states: [
    "The last 90 days",
    "Split by model",
    "The tasks of one worker",
    "The tasks of one automation",
    "No task of the automation has finished",
    "All time",
    "Too few tasks",
    "Days on which no task ended",
    "Nobody was needed",
    "Compared, and better",
    "Compared, and worse",
    "One task, none before",
    "Nothing finished today",
    "Nothing finished in any range",
    "No task has finished yet",
    "A factory that cannot be read",
    "Long names",
    "A server that does not say everything",
    "Loading",
    "Unavailable",
    "Spend",
    "Spend: all time",
    "Spend: every turn reported",
    "Spend: models without a version",
    "Spend: no turn",
    "Spend: long names",
    "Spend: loading",
    "Efficiency",
    "Efficiency: the tasks of one worker",
    "Efficiency: no merge recorded",
    "Efficiency: no task",
    "Efficiency: long names",
    "Efficiency: a factory that cannot be read",
    "Efficiency: unavailable",
    "A plugin's tab: every kind of card",
    "A plugin's tab: split by worker",
    "A plugin's tab: all time, by week",
    "A plugin's tab: the tasks behind a number",
    "A plugin's tab: the plugin is paused",
    "A plugin's tab: one number of one task",
    "A plugin's tab: nothing counted",
    "A plugin's tab: long names",
    "A plugin's tab: cannot be read",
    "A plugin's tab: the plugin is gone",
    "A plugin's tab: loading",
  ],
};

const MONEY = {
  id: "metric-money",
  surfaces: ["window"],
  states: [
    "Kpi, a lower bound and what it leaves out",
    "A value for each week as a line, one week without",
    "A value for each week as columns, the last still running",
    "Weeks, one alone and none",
    "Amounts by name as bars: estimated, not reported, and a line under them",
    "Amounts by name, none",
    "Table of costs",
  ],
};

export const SECTIONS: DrawnSection[] = [PARTS, MONEY, NEEDED, PAGE];
