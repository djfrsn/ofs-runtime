/**
 * What the workbench must draw of the first-run pages' parts (`app/src/kit/wizard.tsx` and
 * `wizard-parts.tsx`). `sections.ts` finds this file; `first-run.test.ts` has the pages themselves.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "first-run",
    surfaces: ["window"],
    states: [
      "A machine with no factory",
      "No agent is installed",
      "Started by an agent",
      "Acting as a delegate",
      "A folder that is no factory",
      "A factory whose files do not validate",
      "A machine that has a factory",
      "No repository has a checkout",
      "One of two has a checkout",
      "Every repository has a checkout",
      "A folder that is no checkout",
      "Long names",
      "The blueprint",
      "Files that do not validate",
      "Not ready",
      "Much to fix",
      "Ready, no runner",
      "Ready, no runner, as a delegate",
      "Ready, and the runner's start is refused",
      "Ready, runner alive",
      "Loading",
      "Unavailable",
      "A factory that is not registered",
      "An address that is no step",
    ],
  },
  {
    id: "wizard",
    surfaces: ["window"],
    states: [
      "Options",
      "Options, long text",
      "A field with its hint",
      "A field that was refused",
      "A box with its head",
      "A fact",
      "Buttons, at rest, off and not built",
      "The foot",
      "A whole step, create",
      "A whole step, set-up",
      "A whole step, ready",
      "A whole step, canvas",
      "A whole step, narrow",
    ],
  },
  {
    id: "wizard-parts",
    surfaces: ["window"],
    states: [
      "Rows, with one that takes its fix",
      "Checks",
      "Legend",
      "What is not built: avatars, a switch, a note",
      "Picture: a file and a chip",
      "Picture: the sidebar and its repositories",
      "Picture: a summary and what is next",
      "Picture: a flow",
    ],
  },
];
