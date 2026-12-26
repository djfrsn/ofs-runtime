/**
 * What the workbench must draw of the Automations page and of the kit parts made for it.
 * `sections.ts` finds this file. Written out here and not read from the app, so a state that is
 * lost there is missed. `automations.test.ts` has what is drawn of the page.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "automation-card",
    surfaces: ["window"],
    states: [
      "The five pictures, and a task the last poll started",
      "A poll that runs",
      "One that is off, asked for",
      "A failed poll, long words",
      "No end",
    ],
  },
  {
    id: "runner-line",
    surfaces: ["window", "card"],
    states: [
      "The runner runs",
      "No runner",
      "A switch that is off, on and off",
      "A text from outside",
    ],
  },
  {
    id: "automation-detail",
    surfaces: ["window", "card"],
    states: [
      "A number with a chip",
      "A number of some",
      "No number, and why",
      "A failed one, long words",
      "Rows of a file",
      "Limits, two of them not built",
      "The runner, running and not",
    ],
  },
  {
    id: "poll-table",
    surfaces: ["card"],
    states: [
      "Items of a poll",
      "No item",
      "Polls",
      "Starts of one task",
      "No poll",
    ],
  },
  {
    id: "automation-form",
    surfaces: ["window"],
    states: [
      "A choice of three, off",
      "Fields that cannot be set",
      "What it starts, as cards",
      "A switch at a row's end",
      "Cards to choose from, one not built",
      "A switch at a row's end that works",
      "The form beside its file",
      "Long text",
    ],
  },
  {
    id: "select",
    surfaces: ["window", "card"],
    states: [
      "select, rest",
      "select, hover",
      "select, focus-visible",
      "select, pressed",
      "select, one that cannot be chosen",
      "select, optional",
      "select, disabled",
      "select, error",
      "select, long text",
    ],
  },
  {
    id: "automations",
    surfaces: ["window"],
    states: [
      "Five automations",
      "No runner",
      "One is run now",
      "One is run now, no runner",
      "One is run now and refused",
      "One is switched on",
      "A delegate",
      "A server that only reads",
      "No automation",
      "Files that cannot be read",
      "Long names",
      "One poll",
      "One poll, more polls kept than shown",
      "One poll that never polled",
      "One poll that keeps failing",
      "One schedule",
      "One hook",
      "One that is off, asked for",
      "One that is off, asked for, no runner",
      "One poll, no runner",
      "One poll, long names",
      "An automation the factory does not have",
      "One that is switched on",
      "One whose switch is refused",
      "One automation, a delegate",
      "One automation, a server that only reads",
      "The form of a new automation",
      "An answer that cannot be read",
      "Loading",
      "Unavailable",
    ],
  },
];
