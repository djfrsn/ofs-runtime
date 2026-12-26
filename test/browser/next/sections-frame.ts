/**
 * What the workbench must draw of the views and of the frame. `sections.ts` finds this file, and
 * `sections-kit.ts` says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

const viewStates = (file: string) =>
  ["ready", "loading", "empty", "stale", "unavailable", "error"].map(
    (state) => `${file}.view.json, ${state}`,
  );

export const SECTIONS: DrawnSection[] = [
  {
    id: "views",
    live: true,
    surfaces: ["window"],
    // By file name, as the page lists them.
    states: [
      ...viewStates("every-component"),
      "over-components.view.json",
      "over-depth.view.json",
      "over-points.view.json",
      "over-rows.view.json",
      "over-size.view.json",
      "over-text.view.json",
      ...viewStates("productivity"),
      ...viewStates("task-quality"),
      ...viewStates("unknown-component"),
    ],
  },
  {
    id: "shell",
    surfaces: ["window"],
    // Each leads to a page of its own; what is drawn there is `shell-states.test.ts`'s.
    states: [
      "Runner online",
      "Runner offline",
      "Runner online: a task did something 3 minutes ago",
      "Runner online: it runs no task",
      "Handing over, 2 steps left",
      "Live",
      "Paused and retrying",
      "Never connected",
      "At the Dashboard",
      "No factory",
      "One factory",
      "Six factories",
      "Many factories",
      "A factory in each state",
      "Long names",
      "Nothing recent",
      "Counts of 0",
      "Counts of 1",
      "Counts over 99",
      "A gate opens",
      "Several gates open at once",
      "Collapsed to a rail",
      "With the name of the actor",
      "A server that does not say who is here",
      "An address with no page",
      "With the page of a plugin",
      "A factory with a plugin's view",
      "Experimental features switched on",
      "An experimental page, switched off",
      "Tasks that run and that wait",
      "Tasks that run, and none that waits",
      "A task that waits, and none that runs",
      "More than 99 tasks that run and that wait",
      "Nothing finished in 30 days",
      "Long numbers of 30 days",
      "The numbers of 30 days are not here yet",
      "The numbers of 30 days cannot be read",
      "Not answered yet",
      "The server does not answer",
    ],
  },
];
