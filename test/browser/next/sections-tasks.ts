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
      "The tab of blocked tasks",
      "The slowest first",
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
      "The board",
      "The board, a task that is blocked",
      "The board, every stage empty",
      "The board, remembered with the finished tasks",
      "The board, a stage the blueprint no longer has",
      "The board, no blueprint to read",
      "The board, 240 tasks at one stage",
      "The board, long names",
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
      ...touched("bar, a switch that is off"),
      "bar, a switch that is on",
      "bar, long text",
      ...touched("buttons beside a title"),
      "tabs, bar and list of a page",
      "under a head of the page's own",
    ],
  },
  {
    id: "long-rows",
    surfaces: PAPER,
    live: true,
    states: [
      "Rest",
      "Hover",
      "Focus",
      "Pressed",
      "Titles",
      "Long text",
      "Pointed at, waiting",
      "Pointed at, running",
      "Pointed at, complete",
      "Pointed at, failed",
      "Pointed at, its name cut",
      "Pointed at, no title yet",
      "Pull requests",
      "Two thousand rows",
    ],
    once: "Two thousand rows",
  },
  {
    id: "board",
    surfaces: PAPER,
    live: true,
    states: [
      ...touched("columns and strips"),
      "every column empty",
      "a link to the rest",
      "long text",
      "pull requests",
    ],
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
