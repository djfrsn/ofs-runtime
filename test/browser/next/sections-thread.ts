/**
 * What the workbench must draw of the kit parts for a task's thread with its worker: a queued
 * message, the box of a reply, a worker that needs a decision, and a task that is reopened.
 * `sections.ts` finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "thread",
    surfaces: PAPER,
    states: [
      "A message the worker has",
      "A message queued behind a turn",
      "The ways to send, open",
      "Asked before a turn is cancelled",
      "A turn cancelled, a message taken back",
      "Long text",
      "Not built yet: every control off",
    ],
  },
  {
    id: "thread-blocked",
    surfaces: PAPER,
    states: [
      "A worker that needs a decision",
      "An offered answer chosen",
      "Long text",
      "Not built yet: every control off",
    ],
  },
  {
    id: "thread-reopen",
    surfaces: PAPER,
    states: [
      "Asked before a task is reopened",
      "Reopened",
      "Not sent",
      "Long text",
      "Not built yet: every control off",
    ],
  },
];
