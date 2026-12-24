/**
 * What the workbench must draw of the Tasks page and of the kit's parts it brought, which `sections.ts` finds:
 * written out here and not read from the app, so a state that is lost there is missed here.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

const touched = (of: string) =>
  ["rest", "hover", "focus-visible", "pressed"].map((how) => `${of}, ${how}`);

export const SECTIONS: DrawnSection[] = [
  // `tasks.test.ts` has what is drawn there.
  {
    id: "tasks",
    surfaces: ["window"],
    states: [
      "One task of each kind",
      "No task yet",
      "No task yet, runner not running",
      "The tab of failed tasks",
      "Two tasks that look finished",
      "The tab of complete tasks",
      "Tasks whose guarantees were checked",
      "The complete tasks a person finished",
      "A tab with no task",
      "A search that finds nothing",
      "The tasks a link chose",
      "Runner not running",
      "Five thousand tasks",
      "Long names",
      "A server that does not say everything",
      "Loading",
      "Unavailable",
    ],
  },
  // The parts of a page that is one long list.
  {
    id: "state-tabs",
    surfaces: PAPER,
    states: [
      ...touched("one shown"),
      "the one that waits is shown",
      "none shown",
      "flush with a title over them",
      "more than fit in a line",
    ],
  },
  {
    id: "list-bar",
    surfaces: PAPER,
    states: [
      ...touched("bar"),
      "bar, narrowed",
      "bar, with a note",
      "bar, long text",
      ...touched("buttons beside a title"),
      "tabs, bar and list of a page",
      "under a head of the page's own",
    ],
  },
  {
    id: "long-rows",
    surfaces: PAPER,
    states: [
      "Rest",
      "Hover",
      "Focus",
      "Pressed",
      "Long text",
      "Pointed at, waiting",
      "Pointed at, running",
      "Pointed at, complete",
      "Pointed at, failed",
      "Pointed at, its name cut",
      "Two thousand rows",
    ],
    once: "Two thousand rows",
  },
  {
    id: "first-use",
    surfaces: PAPER,
    states: [
      "With the ways on and what will do the work",
      "What will do the work is not ready",
      "Words alone",
      "Long text",
    ],
  },
];
