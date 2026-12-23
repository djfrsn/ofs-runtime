/**
 * What the Metrics page added to the workbench: the section of its two kit parts, and the page's
 * own states. Written out here and not read from the app, so a state that is lost there is missed.
 */
export const METRICS_SECTIONS = [
  {
    id: "metrics-parts",
    surfaces: ["window", "card"],
    states: [
      "Stat, up from the value before",
      "Stat, down from the value before",
      "Stat, as before",
      "Stat, nothing recorded before",
      "Stat, a value before and none now",
      "Stat, what it means, focus",
      "Tabs, one not built yet",
      "Pill tabs, one not built yet",
    ],
  },
  // The page's states as links: `metrics.test.ts` has what is drawn there.
  {
    id: "metrics",
    surfaces: ["window"],
    states: [
      "The last 90 days",
      "Split by model",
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
  },
];
