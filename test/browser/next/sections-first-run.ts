/**
 * What the workbench must draw of the first-run pages' parts (`app/src/kit/wizard.tsx` and
 * `wizard-parts.tsx`). `sections.ts` finds this file; `first-run.test.ts` has the pages themselves.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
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
