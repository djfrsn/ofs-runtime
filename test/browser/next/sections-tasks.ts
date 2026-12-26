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
      "A task in each state its card tells",
      "The plans",
      "The queue, three lanes",
      "The queue, one lane",
      "The queue, four lanes",
      "The queue, an empty lane",
      "The queue, runner stopped",
      "The order cannot be read",
      "No plan yet",
      "A plan file that cannot be read",
      "The plans, long names",
      "The plans are not here yet",
      "The drafts",
      "No draft",
      "The drafts are not here yet",
      "A draft an agent is changing",
      "A draft without changes",
      "A draft with no task yet",
      "A draft of a queue without lanes",
      "A draft the reader may not change",
      "A draft, long names",
      "The queue, opened on new tasks",
      "Loading",
      "Unavailable",
    ],
  },
  // What a draft and the window of a task are made of.
  {
    id: "action-menu",
    surfaces: ["window"],
    states: ["few", "long text"],
  },
  {
    id: "copied",
    surfaces: ["window"],
    states: ["short text", "long text"],
  },
  {
    id: "big-window",
    surfaces: ["window"],
    states: ["open", "long text", "opens over the page"],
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
    id: "now",
    surfaces: PAPER,
    states: [
      "each state, as a card",
      "each state, on a line",
      "long text, as a card",
      "long text, on a line",
    ],
  },
  {
    id: "start-mark",
    surfaces: PAPER,
    states: [
      "chips",
      "in a line of text",
      "beside a state",
      "beside a state, long text",
      "long text",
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
