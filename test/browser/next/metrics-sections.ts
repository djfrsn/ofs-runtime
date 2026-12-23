/**
 * What the Metrics page added to the workbench: the section of its kit parts, and the page's
 * own states. Written out here and not read from the app, so a state that is lost there is missed.
 */
import type { DrawnSection } from "./sections.js";
import { withImprovement } from "./sections-improvement.js";

const PARTS = {
  id: "metrics-parts",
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

/**
 * The sections with those of the pages: the parts of Metrics after the chart, as the workbench
 * lists them, and the pages by their ids in order, as the workbench lists them: Metrics after Self-improvement.
 */
export function withPages(sections: DrawnSection[]): DrawnSection[] {
  const at = sections.findIndex(({ id }) => id === "chart") + 1;
  const parts = [...sections.slice(0, at), PARTS, ...sections.slice(at)];
  return [...withImprovement(parts), PAGE];
}
