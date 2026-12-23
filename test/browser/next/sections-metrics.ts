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
    "Table of a few numbers",
    "Rows that open",
    "Filters, one not built, and the range",
    "Segments",
    "One line under the cards",
    "Tabs, one not built yet",
    "Pill tabs, one not built yet",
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
    "All time",
    "One task, none before",
    "Nothing finished today",
    "Nothing finished in any range",
    "No task has finished yet",
    "A factory that cannot be read",
    "Long names",
    "A server that does not say everything",
    "Loading",
    "Unavailable",
  ],
};

export const SECTIONS: DrawnSection[] = [PARTS, PAGE];
