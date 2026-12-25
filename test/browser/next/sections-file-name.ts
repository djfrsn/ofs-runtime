/**
 * What the workbench must draw of the name of a file, the way to it in an editor or on its forge.
 * `sections.ts` finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "file-name",
    surfaces: ["window", "card"],
    states: [
      "opens in the editor",
      "opens in the editor, hover",
      "opens in the editor, focus",
      "opens in the editor, pressed",
      "on its forge",
      "leads nowhere",
      "not known yet",
      "long text",
    ],
  },
];
