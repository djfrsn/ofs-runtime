/**
 * What the workbench must draw of the Self-improvement page and of the parts made for it, in a file
 * of its own, which `sections.ts` finds.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

const PARTS: DrawnSection[] = [
  {
    id: "page-head",
    surfaces: PAPER,
    states: [
      "A page: title, what it is about, actions, a line of facts",
      "A page, long text",
      "A page, what it is about as a lead",
      "One thing: the way back, its state and kind, its facts",
      "One thing, the way back under the pointer",
      "One thing, long text",
      "Cards with narrower cards beside them",
      "Button, row",
      "Button, row, off",
      "Tabs as segments",
      "Tabs as segments, hover",
      "Tabs as segments, focus",
    ],
  },
  {
    id: "case-list",
    surfaces: PAPER,
    states: [
      "Rest",
      "Hover",
      "Focus",
      "Pressed",
      "Empty",
      "Long text",
      "Done, closed",
      "Done, open",
      "Kind and states alone",
    ],
  },
  {
    id: "side-lists",
    surfaces: PAPER,
    states: [
      "Meters",
      "Meters, none",
      "Meters, long text",
      "Amounts, one of them not built",
      "Pairs",
      "Entries",
      "Entries, a name under the pointer",
      "Entries, none",
      "Entries, long text",
    ],
  },
];

const LOOP_PARTS: DrawnSection[] = [
  {
    id: "loop-list",
    surfaces: PAPER,
    states: [
      "On, off, waiting and failing",
      "Hover",
      "Focus",
      "A row without a page",
      "Empty",
      "Long text",
    ],
  },
];

const PROPOSAL_PARTS: DrawnSection[] = [
  {
    id: "change",
    surfaces: ["card"],
    states: [
      "one file",
      "a new file, a renamed one and one that is not text",
      "a script, a component, a worker and a factory's file, their words in colours",
      "long names and lines",
    ],
  },
  {
    id: "steps",
    surfaces: PAPER,
    states: ["a history", "checks, one of them not built yet", "long text"],
  },
];

/** `improvement.test.ts` has what is drawn there. */
const PAGE: DrawnSection = {
  id: "improvement",
  surfaces: ["window"],
  states: [
    "Proposals to review",
    "A proposal waiting for an answer",
    "A refused proposal open",
    "A dismissed proposal open",
    "A proposal whose record cannot be read",
    "A merged proposal open",
    "Nothing to review",
    "Nothing in the log yet",
    "Fifty proposals and many patterns",
    "A factory whose files cannot be read",
    "A factory whose state cannot be read",
    "Long names",
    "A server that does not say everything",
    "Loading",
    "Unavailable",
    "Proposals that are tasks, in every state",
    "A proposed request waiting for an answer",
    "Something to do on this machine",
    "A proposed request in a control room that only reads",
    "An approval the server takes",
    "An approval the server did not take",
    "A proposal its agent is at work on",
    "A proposal that was sent back",
    "A proposal whose task waits at another gate",
    "A rejected proposal",
    "A proposal whose task makes the change",
    "A proposal whose task waits at its gate",
    "A proposal whose change is merged",
    "Problems with nothing in common",
    "A proposal whose grades are hidden now",
    "A person at a proposal",
    "A delegate at a proposal",
    "A proposal in a control room that only reads",
    "A dismissal on its way",
    "A dismissal the server did not take",
    "A proposal somebody else dismissed first",
    "A dismissal the server takes",
    "A proposal whose change is longer than is shown",
    "A proposal whose change cannot be read",
    "A proposal on a server without its detail",
    "Signals that plugins gave",
    "A proposal made from a plugin's signals",
    "Signals of plugins that cannot be read",
    "The form of a new loop",
    "A new loop whose name is taken",
    "A new loop in a factory with errors",
    "A delegate at the form of a new loop",
    "The form of a new loop in a control room that only reads",
    "A new loop in a factory read from a branch",
    "The loops of a factory",
    "A delegate at the loops",
    "The loops without a runner",
    "A factory without a loop",
    "Loops of files that cannot be read",
  ],
};

export const SECTIONS: DrawnSection[] = [
  ...PARTS,
  ...LOOP_PARTS,
  ...PROPOSAL_PARTS,
  PAGE,
];
